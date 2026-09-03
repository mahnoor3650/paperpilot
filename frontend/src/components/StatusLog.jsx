export default function StatusLog({ messages }) {
  if (messages.length === 0) return null;

  return (
    <div className="status-log">
      {messages.map((m, i) => (
        <div key={i} className={`status-line ${m.type}`}>
          {m.text}
        </div>
      ))}
    </div>
  );
}
