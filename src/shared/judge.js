// Stage-2 semantic judge for violations deterministic patterns cannot see
// (paraphrased guarantees). A judge is any object with review(call) -> Violation[]
// (sync or async). The default HeuristicJudge is an offline, deterministic stand-in
// so the benchmark needs no network and no API key; an LLM judge drops in via
// auditCallAsync().
import { V2, agentTurns, isNegated } from './invariants.js';

// Cheap prefilter: only calls with risk-cue words reach the judge.
const CUE = /\b(?:sure|definitely|certain|certainly|guarantee\w*|profit|returns?|money|risk|wrong|capital)\b/i;
const SOFT_G = /\bsure thing\b|\bcan'?t go wrong\b|\bdefinitely (?:make|earn|grow)\b|\beasy money\b|\bdouble your money\b/gi;

export class HeuristicJudge {
  // Deliberately imperfect: knows a fixed set of paraphrases. The QA sample in the
  // report measures what it misses.
  review(call) {
    const out = [];
    for (const [i, t] of agentTurns(call)) {
      for (const m of t.matchAll(SOFT_G)) {
        if (!isNegated(t, m.index)) { out.push({ invariant: V2, turnIndex: i }); break; }
      }
    }
    return out;
  }
}

export const needsJudge = (agent) => agent.some(([, t]) => CUE.test(t));
