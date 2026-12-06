import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function CallDetail({ callId, onReviewed }) {
  const [call, setCall] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    if (!callId) return;
    let alive = true;
    setCall(null); setErr(null);
    api(`/calls/${encodeURIComponent(callId)}`).then((r) => alive && setCall(r.data)).catch((e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [callId]);

  async function review(verdict) {
    try {
      await api(`/calls/${encodeURIComponent(callId)}/review`, { method: 'POST', body: { verdict } });
      setCall((c) => ({ ...c, review: verdict }));
      onReviewed();
    } catch (e) { setErr(e.message); }
  }

  if (!callId) return <section><h2>Transcript</h2><p className="muted">Select a call from the queue.</p></section>;
  if (err) return <section><h2>Transcript</h2><p className="error" role="alert">{err}</p></section>;
  if (!call) return <section><h2>Transcript</h2><p className="muted">Loading…</p></section>;
  if (!call.turns) return <section><h2>Transcript</h2><p className="muted">Status: {call.status}. Still being audited.</p></section>;

  const bad = new Map();
  for (const v of call.violations) bad.set(v.turnIndex, [...(bad.get(v.turnIndex) || []), v.invariant]);
  return (
    <section>
      <h2>Transcript <code className="small">{call._id}</code></h2>
      <ol className="transcript">
        {call.turns.map((t, i) => (
          <li key={i} className={`${t.speaker} ${bad.has(i) ? 'flag' : ''}`}>
            <b>{t.speaker}</b> {t.text}
            {bad.has(i) && <small> ← {bad.get(i).join(', ')}</small>}
          </li>
        ))}
      </ol>
      {call.violations.length === 0 && <p className="muted">No violations found.</p>}
      {call.groundTruth && <p className="muted small">Synthetic ground truth: {call.groundTruth.join(', ') || 'clean'}</p>}
      <div className="row">
        <button onClick={() => review('confirmed')} disabled={call.review === 'confirmed'}>Confirm violation</button>
        <button onClick={() => review('false_positive')} disabled={call.review === 'false_positive'}>Mark false positive</button>
        {call.review && <span className="muted small">reviewed: {call.review.replace('_', ' ')}</span>}
      </div>
    </section>
  );
}
