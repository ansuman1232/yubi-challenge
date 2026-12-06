import { useState } from 'react';
import RunPanel from './components/RunPanel.jsx';
import CallList from './components/CallList.jsx';
import CallDetail from './components/CallDetail.jsx';
import IngestForm from './components/IngestForm.jsx';

export default function App() {
  const [selected, setSelected] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  return (
    <main>
      <header>
        <h1>Voice Agent Audit</h1>
        <p className="muted">Invariant verification for autonomous voice agents. BullMQ workers, MongoDB, React.</p>
      </header>
      <RunPanel onRunDone={() => setRefreshKey((k) => k + 1)} />
      <div className="cols">
        <CallList selected={selected} onSelect={setSelected} refreshKey={refreshKey} />
        <div>
          <CallDetail callId={selected} onReviewed={() => setRefreshKey((k) => k + 1)} />
          <IngestForm onQueued={(id) => { setSelected(id); setRefreshKey((k) => k + 1); }} />
        </div>
      </div>
    </main>
  );
}
