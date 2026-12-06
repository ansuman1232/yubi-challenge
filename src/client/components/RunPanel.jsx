import { useState } from 'react';
import { api } from '../api.js';
import { usePolling } from '../usePolling.js';

const pct = (x) => `${(x * 100).toFixed(2)}%`;

function Bar({ value, label }) {
  return (
    <div className="bar" role="img" aria-label={`${label} ${pct(value)}`}>
      <div className="fill" style={{ width: `${Math.max(1, value * 100)}%` }} />
      <span>{value.toFixed(4)}</span>
    </div>
  );
}

export default function RunPanel({ onRunDone }) {
  const [calls, setCalls] = useState(100000);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const latest = usePolling(async () => {
    try { return (await api('/runs/latest')).data; } catch (e) { if (e.status === 404) return null; throw e; }
  }, 1500);
  const queue = usePolling(async () => (await api('/queue')).data, 2000);
  const r = latest.data;
  const report = r?.report;

  async function start() {
    setBusy(true); setErr(null);
    try { await api('/runs', { method: 'POST', body: { calls: Number(calls) } }); latest.reload(); setTimeout(onRunDone, 3000); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <section>
      <div className="row">
        <h2>Benchmark run</h2>
        <label className="inline">Calls
          <input type="number" min="1" max="1000000" value={calls} onChange={(e) => setCalls(e.target.value)} />
        </label>
        <button onClick={start} disabled={busy}>Start run</button>
        {queue.data && (
          <span className="muted small">queue: {queue.data.waiting} waiting, {queue.data.active} active, {queue.data.failed} failed</span>
        )}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {latest.error && <p className="error" role="alert">{latest.error.message}</p>}
      {!r && !latest.error && <p className="muted">No runs yet. Start one, or run <code>make run</code>.</p>}
      {r && !report && (
        <progress value={r.done} max={r.total} aria-label="run progress">{r.done}/{r.total}</progress>
      )}
      {report && (
        <>
          <div className="cards">
            <div className={`card ${report.gatePass ? 'ok' : 'bad'}`}><b>{report.gatePass ? 'PASS' : 'FAIL'}</b><span>gate</span></div>
            <div className="card"><b>{report.deterministic.calls.toLocaleString()}</b><span>calls audited</span></div>
            <div className="card"><b>{report.deterministic.flaggedCalls.toLocaleString()}</b><span>flagged for review</span></div>
            <div className="card"><b>{report.timing.callsPerSecond.toLocaleString()}/s</b><span>throughput ({report.timing.wallSeconds}s)</span></div>
            <div className="card"><b>{pct(report.deterministic.qaSample.missRateUpper95)}</b><span>residual miss upper bound</span></div>
            <div className="card"><b>{report.deterministic.exactlyOnce ? 'yes' : 'NO'}</b><span>exactly-once</span></div>
          </div>
          <table>
            <thead><tr><th>Invariant</th><th>TP</th><th>FP</th><th>FN</th><th>Precision</th><th>Recall</th></tr></thead>
            <tbody>
              {Object.entries(report.deterministic.perInvariant).map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td><td>{v.tp}</td><td>{v.fp}</td><td>{v.fn}</td>
                  <td><Bar value={v.precision} label={`${k} precision`} /></td>
                  <td><Bar value={v.recall} label={`${k} recall`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">Results hash <code>{report.resultsSha256.slice(0, 16)}</code>. Synthetic traffic: scores show the checks implement the spec, not recall on real transcripts.</p>
        </>
      )}
    </section>
  );
}
