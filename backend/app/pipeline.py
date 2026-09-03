"""Orchestrates search -> fetch -> extract -> aggregate for one topic query.

Yields NDJSON-serializable event dicts as it goes, so the API layer can stream
live status ('searching...', 'extracting 3/12...') straight to the frontend
instead of the client waiting on one big blocking response.
"""

from collections.abc import AsyncIterator
from typing import Any

from .arxiv_client import ArxivError, search_arxiv
from .claude_client import ClaudeExtractor, ExtractionError
from .schema import PaperRecord, RowStatus


async def run_pipeline(
    topic: str, max_papers: int, extractor: ClaudeExtractor
) -> AsyncIterator[dict[str, Any]]:
    yield {"type": "status", "message": f"Searching arXiv for '{topic}'..."}

    try:
        papers = await search_arxiv(topic, max_results=max_papers)
    except ArxivError as exc:
        yield {"type": "error", "message": str(exc)}
        return

    if not papers:
        yield {"type": "status", "message": "No papers found for this topic."}
        yield {"type": "done", "found": 0}
        return

    yield {"type": "status", "message": f"Found {len(papers)} papers. Extracting..."}

    for i, paper in enumerate(papers, start=1):
        yield {
            "type": "status",
            "message": f"Extracting {i}/{len(papers)}: {paper.title[:70]}",
        }
        try:
            fields = await extractor.extract(paper)
            record = PaperRecord(paper=paper, status=RowStatus.extracted, fields=fields)
        except ExtractionError as exc:
            record = PaperRecord(paper=paper, status=RowStatus.needs_review, error=str(exc))

        yield {"type": "row", "data": record.model_dump(mode="json")}

    yield {"type": "done", "found": len(papers)}
