"""The 'search' and 'fetch' tools: a thin, typed wrapper around the arXiv API.

arXiv's API is free, unauthenticated, and returns Atom XML -- this module is
the only place that XML gets parsed, so the rest of the app only ever sees
normalized Paper objects.
"""

import xml.etree.ElementTree as ET

import httpx

from .schema import Paper

ARXIV_API_URL = "https://export.arxiv.org/api/query"
ATOM_NS = {"atom": "http://www.w3.org/2005/Atom"}


class ArxivError(Exception):
    pass


def _parse_entry(entry: ET.Element) -> Paper:
    def text(tag: str) -> str:
        el = entry.find(f"atom:{tag}", ATOM_NS)
        return (el.text or "").strip() if el is not None else ""

    arxiv_id = text("id").rsplit("/", 1)[-1]
    authors = [
        (a.find("atom:name", ATOM_NS).text or "").strip()
        for a in entry.findall("atom:author", ATOM_NS)
        if a.find("atom:name", ATOM_NS) is not None
    ]
    link = ""
    for link_el in entry.findall("atom:link", ATOM_NS):
        if link_el.get("type") == "text/html":
            link = link_el.get("href", "")
            break
    if not link:
        link = text("id")

    return Paper(
        id=arxiv_id,
        title=" ".join(text("title").split()),
        authors=authors,
        abstract=" ".join(text("summary").split()),
        link=link,
        published=text("published"),
    )


async def search_arxiv(query: str, max_results: int = 10) -> list[Paper]:
    """search_arxiv(query) -- returns a list of candidate papers."""
    params = {
        "search_query": f"all:{query}",
        "start": 0,
        "max_results": max_results,
        "sortBy": "relevance",
        "sortOrder": "descending",
    }
    try:
        async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
            response = await client.get(ARXIV_API_URL, params=params)
            response.raise_for_status()
    except httpx.HTTPError as exc:
        raise ArxivError(f"arXiv request failed: {exc}") from exc

    try:
        root = ET.fromstring(response.text)
    except ET.ParseError as exc:
        raise ArxivError(f"arXiv returned unparseable XML: {exc}") from exc

    entries = root.findall("atom:entry", ATOM_NS)
    return [_parse_entry(e) for e in entries]


async def get_paper_details(arxiv_id: str) -> Paper:
    """get_paper_details(id) -- returns full metadata for one paper."""
    params = {"id_list": arxiv_id}
    try:
        async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
            response = await client.get(ARXIV_API_URL, params=params)
            response.raise_for_status()
    except httpx.HTTPError as exc:
        raise ArxivError(f"arXiv request failed: {exc}") from exc

    root = ET.fromstring(response.text)
    entries = root.findall("atom:entry", ATOM_NS)
    if not entries:
        raise ArxivError(f"No paper found for id '{arxiv_id}'")
    return _parse_entry(entries[0])
