import { useState } from "react";

const FIELD_KEYS = ["problem", "method", "dataset", "key_result", "limitation"];
const FIELD_LABELS = {
  problem: "Problem",
  method: "Method",
  dataset: "Dataset",
  key_result: "Key Result",
  limitation: "Limitation",
};

function emptyFields() {
  return { problem: "", method: "", dataset: "", key_result: "", limitation: "" };
}

function Row({ record, onApprove, onReject, onSave }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(record.fields ?? emptyFields());

  function startEdit() {
    setDraft(record.fields ?? emptyFields());
    setEditing(true);
  }

  function save() {
    onSave(record.paper.id, draft);
    setEditing(false);
  }

  return (
    <tr className={`row-${record.status}`}>
      <td className="paper-cell">
        <a href={record.paper.link} target="_blank" rel="noreferrer">
          {record.paper.title}
        </a>
        <div className="authors">{record.paper.authors.join(", ")}</div>
        {record.status === "needs_review" && (
          <div className="row-error">Extraction failed: {record.error}</div>
        )}
      </td>

      {FIELD_KEYS.map((key) => (
        <td key={key} className="field-cell">
          {editing ? (
            <textarea
              value={draft[key]}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              rows={3}
            />
          ) : (
            record.fields?.[key] ?? <span className="empty">-</span>
          )}
        </td>
      ))}

      <td className="status-cell">
        <span className={`badge badge-${record.status}`}>{record.status.replace("_", " ")}</span>
      </td>

      <td className="actions-cell">
        {editing ? (
          <>
            <button onClick={save}>Save</button>
            <button onClick={() => setEditing(false)}>Cancel</button>
          </>
        ) : (
          <>
            <button onClick={() => onApprove(record.paper.id)} disabled={record.status === "approved"}>
              Approve
            </button>
            <button onClick={() => onReject(record.paper.id)} disabled={record.status === "rejected"}>
              Reject
            </button>
            <button onClick={startEdit}>Edit</button>
          </>
        )}
      </td>
    </tr>
  );
}

export default function ResultsTable({ records, onApprove, onReject, onSave }) {
  if (records.length === 0) return null;

  return (
    <div className="table-wrap">
      <table className="results-table">
        <thead>
          <tr>
            <th>Paper</th>
            {FIELD_KEYS.map((key) => (
              <th key={key}>{FIELD_LABELS[key]}</th>
            ))}
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {records.map((r) => (
            <Row
              key={r.paper.id}
              record={r}
              onApprove={onApprove}
              onReject={onReject}
              onSave={onSave}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
