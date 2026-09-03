# PaperPilot

A tool-using AI agent that turns a research topic into a structured, human-reviewed literature comparison — built to demonstrate applied agent-systems engineering, not just an LLM chat wrapper.

## What it does

1. **You type a topic and hit Search.** `TopicForm` (`frontend/src/components/TopicForm.jsx`) collects the topic and max paper count; `App.jsx` calls `streamRun()` in `api.js`, which POSTs to `/api/run` on the FastAPI backend.
2. **The backend streams progress live.** The `/api/run` route in `main.py` wraps `pipeline.run_pipeline()` in a `StreamingResponse`, yielding one NDJSON object per line as each step completes — rather than blocking until the whole job finishes. The frontend reads this with a `ReadableStream` reader in `api.js`, splitting on newlines and firing `onEvent()` per line. That's what powers the live "Searching… Found 8 papers… Extracting 3/8…" log.
3. **Search is a real tool call, not a memorized answer.** `pipeline.py` calls `arxiv_client.search_arxiv(topic)`, which hits arXiv's actual Atom API over HTTPS, parses the XML, and normalizes each result into a `Paper` (title, authors, abstract, link, id).
4. **Extraction is schema-forced, with retry-then-flag on failure.** For each paper, `claude_client.ClaudeExtractor.extract()` calls Claude (`claude-opus-5`) with `output_config: {format: {type: "json_schema", schema: EXTRACTION_SCHEMA}}`, forcing the response to conform exactly to the 5-field schema (`problem` / `method` / `dataset` / `key_result` / `limitation`) — Claude can't return free text or drop a field. If a call fails (network error, malformed JSON), it retries once; if it still fails, the row is marked `needs_review` with the error attached, instead of being silently dropped or force-accepted.
5. **Each row streams to the table as it finishes.** As soon as one paper's extraction completes, `pipeline.py` yields a `{"type": "row", ...}` event, and the frontend upserts it into React state one at a time (`App.jsx`'s event handler) instead of waiting for the whole batch.
6. **You review.** `ResultsTable.jsx` renders each row with Approve / Reject / Edit controls. Review actions are pure client-side state — no server round-trip needed to approve or reject a row.
7. **Export.** Clicking "Export" sends the approved records to `POST /api/export`; the backend filters to `status === "approved"` rows, compiles them into a literature-review brief, and the frontend downloads it as a `.md` file via a `Blob`.

## Why it's built this way

| Design choice | Reason |
|---|---|
| Closed tool set (`search_arxiv`, `get_paper_details`, `extract_fields`) | Keeps agent behavior predictable and explainable — no open-ended capability. `get_paper_details` is scaffolded in `arxiv_client.py` for single-paper lookups but not yet wired into the live pipeline. |
| JSON-schema-forced extraction | Every paper produces directly comparable fields; removes the failure mode where the model quietly returns free text. |
| Retry-then-flag instead of retry-forever or silent-drop | Failures become visible work items for the human reviewer, not hidden data loss. |
| Streaming (NDJSON) instead of one blocking response | The user sees real progress on a job that touches an external API per paper, instead of staring at a spinner. |
| Human-in-the-loop before export | Nothing extracted is treated as final until a person approves it — the same principle behind not auto-publishing AI-drafted content in production systems. |

## Architecture

```
frontend/                        backend/
  src/
    components/
      TopicForm.jsx      ──POST /api/run──▶  main.py (FastAPI)
      ResultsTable.jsx                          │
    api.js  ◀──NDJSON stream──────────────  pipeline.run_pipeline()
                                                  │        │
                                          arxiv_client.py  claude_client.py
                                          (arXiv Atom API) (Claude, json_schema)
```

## Tech stack

- **Frontend:** React (`TopicForm.jsx`, `ResultsTable.jsx`, `App.jsx`, `api.js`)
- **Backend:** FastAPI (`main.py`, `pipeline.py`, `arxiv_client.py`, `claude_client.py`)
- **External services:** arXiv Atom API (search), Claude API with `json_schema` output (extraction)

## What this demonstrates

- Designing a constrained, auditable tool set for an LLM agent rather than giving it open-ended capability
- Enforcing structured output at the API level (schema-forced), not just prompting for it
- Building a streaming pipeline that surfaces partial progress instead of blocking
- Treating failure as a first-class state (`needs_review`) rather than something to hide or force through
- A human-approval gate as a design default, not an afterthought

## Running locally

```bash
# Backend
cd backend
python -m venv venv
venv\Scripts\activate        # macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env         # then edit .env and set ANTHROPIC_API_KEY
uvicorn app.main:app --reload --port 8000

# Frontend (separate terminal)
cd frontend
npm install
npm run dev
```


## Limitations & next steps

- Extraction currently works from abstracts only; parsing full PDF text would improve accuracy on method/dataset details for papers with sparse abstracts.
- Search is arXiv-only; adding Semantic Scholar or a citation-graph lookup would widen coverage.
- No persistence yet — results live only for the session; a future version could save runs for later reference.