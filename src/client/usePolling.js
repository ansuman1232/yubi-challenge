import { useEffect, useRef, useState } from 'react';

/** Calls fn() now and every `ms`; returns {data, error, reload}. Stops on unmount. */
export function usePolling(fn, ms, deps = []) {
  const [state, setState] = useState({ data: null, error: null });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const run = async () => {
      try { const data = await fnRef.current(); if (alive) setState({ data, error: null }); }
      catch (error) { if (alive) setState((s) => ({ data: s.data, error })); }
    };
    run();
    const id = setInterval(run, ms);
    return () => { alive = false; clearInterval(id); };
  }, [ms, tick, ...deps]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}
