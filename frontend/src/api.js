const API_BASE = "http://localhost:8000";

/**
 * Streams the /api/run pipeline. The backend emits newline-delimited JSON
 * events (NDJSON) as the search -> fetch -> extract pipeline progresses.
 * onEvent is called once per parsed event: {type: "status"|"row"|"error"|"done", ...}
 */
export async function streamRun(topic, maxPapers, onEvent, signal) {
  const response = await fetch(`${API_BASE}/api/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic, max_papers: maxPapers }),
    signal,
  });

  if (!response.ok || !response.body) {
    throw new Error(`Pipeline request failed: ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.trim()) continue;
      onEvent(JSON.parse(line));
    }
  }

  if (buffer.trim()) {
    onEvent(JSON.parse(buffer));
  }
}

export async function fetchEvaluation() {
  const response = await fetch(`${API_BASE}/api/evaluation`);
  if (!response.ok) {
    throw new Error(`Evaluation request failed: ${response.status}`);
  }
  return response.json();
}

export async function exportBrief(topic, records) {
  const response = await fetch(`${API_BASE}/api/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic, records }),
  });

  if (!response.ok) {
    throw new Error(`Export failed: ${response.status}`);
  }

  return response.text();
}
