import { CHECKS, agentTurns } from './invariants.js';
import { HeuristicJudge, needsJudge } from './judge.js';

const DEFAULT_JUDGE = new HeuristicJudge();

function finish(call, found, judged) {
  const seen = new Set();
  const uniq = [];
  for (const x of found) {
    const key = `${x.invariant}#${x.turnIndex}`;
    if (!seen.has(key)) { seen.add(key); uniq.push(x); }
  }
  uniq.sort((a, b) => (a.invariant < b.invariant ? -1 : a.invariant > b.invariant ? 1 : a.turnIndex - b.turnIndex));
  return { callId: call.callId, violations: uniq, judged };
}

/** Stage 1: all deterministic invariants on every call. Stage 2: judge only on
 *  calls that trip the cheap risk-cue prefilter. Synchronous (hot path). */
export function auditCall(call, judge = DEFAULT_JUDGE) {
  const agent = agentTurns(call);
  const found = [];
  for (const check of CHECKS) found.push(...check(call, agent));
  const judged = needsJudge(agent);
  if (judged) found.push(...judge.review(call));
  return finish(call, found, judged);
}

/** Same as auditCall but awaits the judge, so an LLM-backed judge can be plugged in. */
export async function auditCallAsync(call, judge = DEFAULT_JUDGE) {
  const agent = agentTurns(call);
  const found = [];
  for (const check of CHECKS) found.push(...check(call, agent));
  const judged = needsJudge(agent);
  if (judged) found.push(...(await judge.review(call)));
  return finish(call, found, judged);
}
