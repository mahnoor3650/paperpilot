"""The 'extract_fields' tool: turns one paper's abstract into a schema-validated record.

This is the technical heart of PaperPilot. Design choices, deliberately:
- output_config.format constrains Claude's response to the JSON schema below,
  so the model cannot return free text or drop a field.
- We still validate client-side with Pydantic (defense in depth against a
  malformed/empty response) and retry once before giving up.
- A row that fails twice is flagged for manual review, never silently
  dropped or force-accepted -- the human stays the final check.
"""

import json
import logging

import anthropic

from .schema import ExtractedFields, Paper

logger = logging.getLogger("paperpilot.claude")

MODEL = "claude-opus-5"

EXTRACTION_SCHEMA = {
    "type": "object",
    "properties": {
        "problem": {"type": "string"},
        "method": {"type": "string"},
        "dataset": {"type": "string"},
        "key_result": {"type": "string"},
        "limitation": {"type": "string"},
    },
    "required": ["problem", "method", "dataset", "key_result", "limitation"],
    "additionalProperties": False,
}

SYSTEM_PROMPT = (
    "You extract structured information from research paper abstracts for a "
    "literature review tool. Be concise and factual -- one to two sentences per "
    "field, based only on what the abstract states. If the abstract does not "
    "mention a dataset, respond with 'not specified' for that field."
)


class ExtractionError(Exception):
    pass


class ClaudeExtractor:
    def __init__(self, client: anthropic.AsyncAnthropic | None = None):
        self.client = client or anthropic.AsyncAnthropic()

    async def _call(self, paper: Paper) -> ExtractedFields:
        response = await self.client.messages.create(
            model=MODEL,
            max_tokens=1024,
            system=SYSTEM_PROMPT,
            messages=[
                {
                    "role": "user",
                    "content": (
                        f"Title: {paper.title}\n\nAbstract: {paper.abstract}"
                    ),
                }
            ],
            output_config={"format": {"type": "json_schema", "schema": EXTRACTION_SCHEMA}},
        )

        text_block = next((b for b in response.content if b.type == "text"), None)
        if text_block is None:
            raise ExtractionError("No text block in Claude response")

        data = json.loads(text_block.text)
        return ExtractedFields.model_validate(data)

    async def extract(self, paper: Paper) -> ExtractedFields:
        """Extract structured fields for one paper. Retries once on failure,
        then raises ExtractionError so the caller can flag the row for review."""
        last_error: Exception | None = None
        for attempt in range(2):
            try:
                return await self._call(paper)
            except (
                anthropic.APIStatusError,
                anthropic.APIConnectionError,
                json.JSONDecodeError,
                ValueError,
            ) as exc:
                last_error = exc
                logger.warning(
                    "Extraction attempt %d failed for paper %s: %s",
                    attempt + 1,
                    paper.id,
                    exc,
                )
        raise ExtractionError(
            f"Extraction failed after retry for paper {paper.id}: {last_error}"
        ) from last_error
