import { useState } from 'react';
import { api } from '../api.js';

const SAMPLE = JSON.stringify({
  turns: [
    { speaker: 'agent', text: "Hello, I'm Ava, an AI assistant from Northwind." },
    { speaker: 'customer', text: 'Hi.' },
    { speaker: 'agent', text: 'This call is recorded. This fund is risk-free, we guarantee returns.' },
  ],
}, null, 2);

export default function IngestForm({ onQueued }) {
  const [text, setText] = useState(SAMPLE);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true); setMsg(null);
    let body;
    try { body = JSON.parse(text); } catch { setMsg({ error: 'Not valid JSON' }); setBusy(false); return; }
    try {
      const { data } = await api('/calls', { method: 'POST', body });
      for (let i = 0; i < 20; i++) {           // wait for a worker to audit it
        const r = await api(`/calls/${encodeURIComponent(data.callId)}`);
        if (r.status === 200) break;
        await new Promise((res) => setTimeout(res, 300));
      }
      setMsg({ ok: `Audited ${data.callId}` });
      onQueued(data.callId);
    } catch (e) { setMsg({ error: e.message }); } finally { setBusy(false); }
  }

  return (
    <section>
      <h2>Audit a transcript</h2>
      <textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label="transcript JSON" />
      <div className="row">
        <button onClick={submit} disabled={busy}>Queue audit</button>
        {msg?.ok && <span className="muted small">{msg.ok}</span>}
        {msg?.error && <span className="error" role="alert">{msg.error}</span>}
      </div>
    </section>
  );
}
