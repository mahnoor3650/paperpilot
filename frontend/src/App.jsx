import { useRef, useState } from "react";
import TopicForm from "./components/TopicForm";
import StatusLog from "./components/StatusLog";
import ResultsTable from "./components/ResultsTable";
import Evaluation from "./components/Evaluation";
import { streamRun, exportBrief } from "./api";
import "./App.css";

const STEPS = [
  {
    icon: "🔍",
    title: "Search",
    body: "Queries the arXiv API for papers relevant to your topic — a real tool call, not a memorized answer.",
  },
  {
    icon: "🧩",
    title: "Extract",
    body: "Each abstract is turned into a fixed, schema-validated record: problem, method, dataset, result, limitation.",
  },
  {
    icon: "✅",
    title: "Review",
    body: "You approve, edit, or reject every row. Nothing is exported without your sign-off.",
  },
];

export default function App() {
  // "review" | "eval"; http://localhost:5173/#eval opens the Evaluation tab directly.
  const [tab, setTab] = useState(() => (window.location.hash === "#eval" ? "eval" : "review"));
  const [topic, setTopic] = useState("");
  const [running, setRunning] = useState(false);
  const [messages, setMessages] = useState([]);
  const [records, setRecords] = useState([]);
  const [exporting, setExporting] = useState(false);
  const abortRef = useRef(null);

  function handleEvent(event) {
    if (event.type === "status") {
      setMessages((prev) => [...prev, { type: "status", text: event.message }]);
    } else if (event.type === "error") {
      setMessages((prev) => [...prev, { type: "error", text: event.message }]);
    } else if (event.type === "row") {
      setRecords((prev) => {
        const idx = prev.findIndex((r) => r.paper.id === event.data.paper.id);
        if (idx === -1) return [...prev, event.data];
        const next = [...prev];
        next[idx] = event.data;
        return next;
      });
    } else if (event.type === "done") {
      setMessages((prev) => [
        ...prev,
        { type: "status", text: `Done. ${event.found} paper(s) retrieved.` },
      ]);
    }
  }

  async function handleRun(newTopic, maxPapers) {
    setTopic(newTopic);
    setRecords([]);
    setMessages([]);
    setRunning(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamRun(newTopic, maxPapers, handleEvent, controller.signal);
    } catch (err) {
      if (err.name !== "AbortError") {
        setMessages((prev) => [...prev, { type: "error", text: err.message }]);
      }
    } finally {
      setRunning(false);
    }
  }

  function updateRecord(paperId, patch) {
    setRecords((prev) =>
      prev.map((r) => (r.paper.id === paperId ? { ...r, ...patch } : r))
    );
  }

  function handleApprove(paperId) {
    updateRecord(paperId, { status: "approved" });
  }

  function handleReject(paperId) {
    updateRecord(paperId, { status: "rejected" });
  }

  function handleSave(paperId, fields) {
    updateRecord(paperId, { fields, status: "extracted" });
  }

  const approvedCount = records.filter((r) => r.status === "approved").length;
  const hasResults = records.length > 0;

  async function handleExport() {
    setExporting(true);
    try {
      const markdown = await exportBrief(topic, records);
      const blob = new Blob([markdown], { type: "text/markdown" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${topic.replace(/\s+/g, "-").toLowerCase()}-literature-review.md`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setMessages((prev) => [...prev, { type: "error", text: err.message }]);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="app">
      <nav className="topbar">
        <div className="brand">
          <span className="brand-mark">PP</span>
          <span className="brand-name">PaperPilot</span>
        </div>
        <span className="pill">Human-in-the-loop</span>
      </nav>

      <div className="tabs">
        <button
          className={`tab ${tab === "review" ? "active" : ""}`}
          onClick={() => setTab("review")}
        >
          Literature Review
        </button>
        <button
          className={`tab ${tab === "eval" ? "active" : ""}`}
          onClick={() => setTab("eval")}
        >
          Evaluation (AgentLens)
        </button>
      </div>

      {tab === "eval" && <Evaluation />}

      {/* Hidden, not unmounted, so switching tabs keeps your search and review state. */}
      <div className="review-view" hidden={tab !== "review"}>
      <section className="hero-card">
        <h1>Turn a research topic into a literature review</h1>
        <p className="subtitle">
          A tool-using agent that searches arXiv, extracts a structured summary
          of each paper, and puts everything in front of you for review before
          anything is finalized.
        </p>
        <TopicForm onSubmit={handleRun} running={running} />
      </section>

      {!hasResults && !running && (
        <section className="steps-row">
          {STEPS.map((s) => (
            <div key={s.title} className="step-card">
              <div className="step-icon">{s.icon}</div>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </div>
          ))}
        </section>
      )}

      <StatusLog messages={messages} />

      {hasResults && (
        <section className="results-card">
          <div className="results-header">
            <h2>Results for &ldquo;{topic}&rdquo;</h2>
            <span className="results-count">
              {approvedCount} of {records.length} approved
            </span>
          </div>
          <ResultsTable
            records={records}
            onApprove={handleApprove}
            onReject={handleReject}
            onSave={handleSave}
          />
          <div className="export-bar">
            <span className="hint">
              Approve the rows you want included, then export.
            </span>
            <button onClick={handleExport} disabled={approvedCount === 0 || exporting}>
              {exporting ? "Exporting..." : "Export approved as Markdown"}
            </button>
          </div>
        </section>
      )}
      </div>
    </div>
  );
}
