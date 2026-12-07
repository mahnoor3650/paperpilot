"""The 'extract_fields' tool: turns one paper's abstract into a schema-validated record.

This is the technical heart of PaperPilot. Design choices, deliberately:
- output_config.format constrains Claude's response to the JSON schema below,
  so the model cannot return free text or drop a field.
- We still validate client-side with Pydantic (defense in depth against a
  malformed/empty response) and retry once before giving up.
- A row that fails twice is flagged for manual review, never silently
  dropped or force-accepted -- the human stays the final check.
"""

import asyncio
import json
import logging
import os
import re

import anthropic
import httpx

from .schema import ExtractedFields, Paper

logger = logging.getLogger("paperpilot.claude")

# Provider is switchable via PROVIDER in .env: "groq" (free tier, default) or "anthropic".
PROVIDER = os.getenv("PROVIDER", "groq").lower()
MODEL = "claude-opus-5"  # used when PROVIDER=anthropic
GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")
GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"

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
    """Name kept for compatibility; works with Groq (default) or Anthropic."""

    def __init__(self, client: anthropic.AsyncAnthropic | None = None):
        self.provider = PROVIDER
        self.client = None
        if self.provider == "anthropic":
            self.client = client or anthropic.AsyncAnthropic()

    async def _call_groq(self, paper: Paper) -> ExtractedFields:
        key = os.getenv("GROQ_TOKEN") or os.getenv("GROQ_API_KEY")
        if not key:
            raise ExtractionError("GROQ_TOKEN is not set in .env")
        payload = {
            "model": GROQ_MODEL,
            "temperature": 0,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": f"Title: {paper.title}\n\nAbstract: {paper.abstract}"},
            ],
            # Schema-forced output: Groq constrains decoding to this JSON schema.
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "paper_extraction", "strict": True, "schema": EXTRACTION_SCHEMA},
            },
        }
        # Free tier has a tokens-per-minute cap. On HTTP 429, wait for the time Groq
        # tells us ("try again in 7.2s") and retry, instead of failing the row.
        async with httpx.AsyncClient(timeout=60) as http:
            for wait_round in range(6):
                resp = await http.post(GROQ_URL, json=payload, headers={"Authorization": f"Bearer {key}"})
                if resp.status_code != 429:
                    break
                m = re.search(r"try again in ([\d.]+)s", resp.text)
                wait = float(m.group(1)) if m else float(resp.headers.get("retry-after", 8))
                wait = min(wait + 1, 30)
                logger.warning("Groq rate limit hit for paper %s; waiting %.1fs", paper.id, wait)
                await asyncio.sleep(wait)
        if resp.status_code != 200:
            raise ExtractionError(f"Groq error {resp.status_code}: {resp.text[:300]}")
        text = resp.json()["choices"][0]["message"]["content"]
        return ExtractedFields.model_validate(json.loads(text))

    async def _call(self, paper: Paper) -> ExtractedFields:
        if self.provider == "groq":
            return await self._call_groq(paper)
        return await self._call_anthropic(paper)

    async def _call_anthropic(self, paper: Paper) -> ExtractedFields:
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
                httpx.HTTPError,
                ExtractionError,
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
