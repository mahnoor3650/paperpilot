import { useEffect, useState } from "react";
import { fetchEvaluation } from "../api";
import "./Evaluation.css";

// Ported from the AgentLens dashboard (separate project that produces results.json).

const FIELDS = ["problem", "method", "dataset", "key_result", "limitation"];
const FIELD_LABELS = {
  problem: "Problem",
  method: "Method",
  dataset: "Dataset",
  key_result: "Key Result",
  limitation: "Limitation",
};

const CATEGORY_LABELS = {
  correct: "Correct",
  malformed_json: "Malformed JSON",
  empty_field: "Empty field",
  hallucinated_result: "Hallucinated result",
  wrong_problem: "Wrong problem",
  wrong_method: "Wrong method",
  wrong_dataset: "Wrong dataset",
  wrong_key_result: "Wrong key result",
  missed_limitation: "Missed limitation",
  ambiguous_ground_truth: "Ambiguous ground truth",
};

const CATEGORY_HELP = {
  correct: "Matches the hand-written answer and is supported by the abstract.",
  hallucinated_result: "The model stated something the abstract does not support (invented or embellished).",
  wrong_problem: "The 'problem' field disagrees with the correct answer.",
  wrong_method: "The 'method' field disagrees with the correct answer.",
  wrong_dataset: "The 'dataset' field disagrees with the correct answer.",
  wrong_key_result: "The 'key result' field disagrees with the correct answer.",
  missed_limitation: "The 'limitation' field disagrees with the correct answer.",
  empty_field: "The model returned an empty field.",
  malformed_json: "The model call failed or returned unusable output.",
  ambiguous_ground_truth: "A human flagged this field as debatable, so it is not counted against the model.",
};

const pct = (x) => (x === null || x === undefined ? "—" : `${Math.round(x * 100)}%`);

function StatTiles({ aggregate }) {
  const tiles = [
    { label: "Papers evaluated", value: aggregate.paper_count, hint: "hand-labeled, each run 3 times" },
    { label: "Schema adherence", value: pct(aggregate.schema_adherence_rate), hint: "answers in the right format" },
    { label: "Field accuracy", value: pct(aggregate.accuracy_rate), hint: "fields judged correct" },
    { label: "Run-to-run consistency", value: pct(aggregate.avg_consistency), hint: "same paper, similar answer" },
  ];
  return (
    <div className="eval-stat-tiles">
      {tiles.map((t) => (
        <div key={t.label} className="eval-stat-tile">
          <div className="eval-stat-value">{t.value}</div>
          <div className="eval-stat-label">{t.label}</div>
          <div className="eval-stat-hint">{t.hint}</div>
        </div>
      ))}
    </div>
  );
}

function ErrorBreakdownChart({ errorBreakdown }) {
  const rows = Object.entries(errorBreakdown)
    .filter(([category]) => category !== "correct")
    .map(([category, count]) => ({ category, label: CATEGORY_LABELS[category] ?? category, count }))
    .sort((a, b) => b.count - a.count);

  if (rows.length === 0) {
    return <p className="eval-muted">No failed fields recorded — every field scored correct.</p>;
  }
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <div className="eval-bars">
      {rows.map((row) => (
        <div className="eval-bar-row" key={row.category} title={CATEGORY_HELP[row.category]}>
          <span className="eval-bar-label">{row.label}</span>
          <div className="eval-bar-track">
            <div className="eval-bar-fill" style={{ width: `${(row.count / max) * 100}%` }} />
          </div>
          <span className="eval-bar-value">{row.count}</span>
        </div>
      ))}
    </div>
  );
}

function modalCategory(categories) {
  const counts = {};
  for (const c of categories) counts[c] = (counts[c] ?? 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function consistencyClass(score) {
  if (score >= 0.85) return "eval-good";
  if (score >= 0.6) return "eval-warn";
  return "eval-bad";
}

function PaperResultsTable({ papers }) {
  return (
    <div className="eval-table-wrap">
      <table className="eval-table">
        <thead>
          <tr>
            <th>Paper</th>
            {FIELDS.map((f) => (
              <th key={f}>{FIELD_LABELS[f]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {papers.map((paper) => (
            <tr key={paper.paper_id}>
              <td className="eval-paper">{paper.title}</td>
              {FIELDS.map((field) => {
                const modal = modalCategory(paper.runs.map((r) => r.fields[field]));
                const consistency = paper.consistency[field];
                return (
                  <td key={field}>
                    <span className={`eval-badge ${modal === "correct" ? "eval-badge-ok" : "eval-badge-err"}`}>
                      {CATEGORY_LABELS[modal] ?? modal}
                    </span>
                    {consistency !== undefined && (
                      <div className={`eval-consistency ${consistencyClass(consistency)}`}>
                        {Math.round(consistency * 100)}% consistent
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const STEPS = [
  { n: "1", title: "Label", body: "Fetch real arXiv papers and write the correct answer for each of the 5 fields by hand. This is the answer key." },
  { n: "2", title: "Run", body: "Run PaperPilot's extraction 3 times on every labeled paper and record every raw answer." },
  { n: "3", title: "Score", body: "A different, larger model judges each answer against the key and checks it for hallucination. Every failure gets a category." },
];

export default function Evaluation() {
  const [state, setState] = useState({ status: "loading" });

  useEffect(() => {
    fetchEvaluation()
      .then((data) => setState({ status: "ready", data }))
      .catch((err) => setState({ status: "error", message: err.message }));
  }, []);

  if (state.status === "loading") return <p className="eval-muted">Loading evaluation…</p>;
  if (state.status === "error") {
    return <p className="eval-muted">Could not reach the backend: {state.message}</p>;
  }

  const { data } = state;
  const results = data.results;

  return (
    <div className="eval-view">
      <section className="eval-card">
        <h2>How reliable is this extraction?</h2>
        <p className="eval-lead">
          PaperPilot looks convincing, but a confident answer is not a correct one. This tab
          is the <strong>AgentLens</strong> report card: PaperPilot's extraction step is tested
          against answers a human wrote, and every mistake is sorted into a category.
        </p>
        <div className="eval-chips">
          <span className="eval-chip">Model under test <code>{data.models.subject}</code></span>
          <span className="eval-chip">Judge <code>{data.models.judge}</code> (a different, larger model)</span>
          <span className="eval-chip">
            Labeled papers <strong>{data.labeling.labeled}</strong> of {data.labeling.candidates}
          </span>
        </div>
      </section>

      {!data.available && (
        <section className="eval-card">
          <h2>No results yet</h2>
          <p className="eval-muted">
            AgentLens has not produced a report. Run these from the AgentLens backend folder:
          </p>
          <div className="eval-steps">
            {STEPS.map((s) => (
              <div key={s.n} className="eval-step">
                <div className="eval-step-n">{s.n}</div>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </div>
            ))}
          </div>
          <pre className="eval-code">{`python -m app.runner\npython -m app.scorer`}</pre>
          <p className="eval-muted">Then reload this tab.</p>
        </section>
      )}

      {data.available && results && (
        <>
          <StatTiles aggregate={results.aggregate} />

          <section className="eval-card">
            <h2>Error type breakdown</h2>
            <p className="eval-muted">
              Every scored field, across all papers and all runs. Hover a bar for what the category means.
            </p>
            <ErrorBreakdownChart errorBreakdown={results.aggregate.error_breakdown} />
          </section>

          <section className="eval-card">
            <h2>Per-paper results</h2>
            <p className="eval-muted">
              The most common outcome across the 3 runs for each field, plus how similar the 3 runs
              were to each other.
            </p>
            <PaperResultsTable papers={results.per_paper} />
          </section>

          <section className="eval-card">
            <details className="eval-details">
            <summary>What do these numbers and categories mean?</summary>
            <ul className="eval-glossary">
              <li><strong>Schema adherence</strong> – fields came back present and non-empty.</li>
              <li><strong>Field accuracy</strong> – fields judged correct against the hand-written answer.</li>
              <li><strong>Consistency</strong> – how similar the 3 runs on the same paper were (text similarity).</li>
              {Object.entries(CATEGORY_HELP).map(([k, v]) => (
                <li key={k}><strong>{CATEGORY_LABELS[k]}</strong> – {v}</li>
              ))}
            </ul>
            </details>
            <p className="eval-muted">
              Limits: the AI judge can be wrong too, and a small paper set shows failure patterns,
              not a precise accuracy figure.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
