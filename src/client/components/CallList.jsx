import { useState } from 'react';
import { api } from '../api.js';
import { usePolling } from '../usePolling.js';

const INVARIANTS = ['V1_AI_DISCLOSURE', 'V2_PROHIBITED_CLAIM', 'V3_PII_LEAK', 'V4_RECORDING_NOTICE', 'V5_ESCALATION', 'V6_OPT_OUT', 'V7_ABUSIVE_LANGUAGE'];
const PAGE = 25;

export default function CallList({ selected, onSelect, refreshKey }) {
  const [invariant, setInvariant] = useState('');
  const [review, setReview] = useState('pending');
  const [page, setPage] = useState(0);
  const qs = new URLSearchParams({ limit: PAGE, skip: page * PAGE, ...(invariant && { invariant }), ...(review && { review }) });
  const { data, error } = usePolling(async () => (await api(`/calls?${qs}`)).data, 5000, [invariant, review, page, refreshKey]);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  return (
    <section>
      <h2>Review queue</h2>
      <div className="row">
        <select value={invariant} onChange={(e) => { setInvariant(e.target.value); setPage(0); }} aria-label="invariant filter">
          <option value="">all invariants</option>
          {INVARIANTS.map((i) => <option key={i}>{i}</option>)}
        </select>
        <select value={review} onChange={(e) => { setReview(e.target.value); setPage(0); }} aria-label="review filter">
          <option value="pending">pending</option><option value="confirmed">confirmed</option>
          <option value="false_positive">false positive</option><option value="">any</option>
        </select>
        <span className="muted small">{data ? `${data.total.toLocaleString()} calls` : ''}</span>
      </div>
      {error && <p className="error" role="alert">{error.message}</p>}
      <ul className="list">
        {data?.items.map((c) => (
          <li key={c._id}>
            <button className={`link ${selected === c._id ? 'sel' : ''}`} onClick={() => onSelect(c._id)}>
              <code>{c._id}</code>
              <span className="chips">{[...new Set(c.violations.map((v) => v.invariant))].map((i) => <i key={i}>{i.split('_')[0]}</i>)}</span>
              {c.review && <em>{c.review.replace('_', ' ')}</em>}
            </button>
          </li>
        ))}
        {data && data.items.length === 0 && <li className="muted">Nothing here.</li>}
      </ul>
      <div className="row">
        <button onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0}>Prev</button>
        <span className="muted small">page {page + 1} / {pages}</span>
        <button onClick={() => setPage((p) => Math.min(pages - 1, p + 1))} disabled={page + 1 >= pages}>Next</button>
      </div>
    </section>
  );
}
