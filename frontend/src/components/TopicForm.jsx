import { useState } from "react";

export default function TopicForm({ onSubmit, running }) {
  const [topic, setTopic] = useState("");
  const [maxPapers, setMaxPapers] = useState(10);

  function handleSubmit(e) {
    e.preventDefault();
    if (!topic.trim() || running) return;
    onSubmit(topic.trim(), maxPapers);
  }

  return (
    <form className="topic-form" onSubmit={handleSubmit}>
      <div className="field field-topic">
        <label htmlFor="topic">Research topic</label>
        <input
          id="topic"
          type="text"
          placeholder="e.g. retrieval augmented generation"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          disabled={running}
        />
      </div>
      <div className="field field-count">
        <label htmlFor="maxPapers">Max papers</label>
        <input
          id="maxPapers"
          type="number"
          min={1}
          max={25}
          value={maxPapers}
          onChange={(e) => setMaxPapers(Number(e.target.value))}
          disabled={running}
        />
      </div>
      <button type="submit" disabled={running || !topic.trim()}>
        {running ? (
          <>
            <span className="spinner" /> Running
          </>
        ) : (
          "Search"
        )}
      </button>
    </form>
  );
}
