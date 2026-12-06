import { AGENT, CUSTOMER } from './invariants.js';

export const LIMITS = { maxTurns: 400, maxTextLen: 5000, maxIdLen: 128 };

/** Returns {ok:true, call} or {ok:false, error}. Never throws. */
export function validateCall(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'body must be an object' };
  const { callId, campaign, turns } = input;
  if (callId !== undefined && (typeof callId !== 'string' || callId.length === 0 || callId.length > LIMITS.maxIdLen || /[^\w.\-]/.test(callId)))
    return { ok: false, error: 'callId must be 1-128 chars of [A-Za-z0-9_.-]' };
  if (campaign !== undefined && typeof campaign !== 'string') return { ok: false, error: 'campaign must be a string' };
  if (!Array.isArray(turns) || turns.length === 0 || turns.length > LIMITS.maxTurns)
    return { ok: false, error: `turns must be an array of 1-${LIMITS.maxTurns} items` };
  const clean = [];
  for (const [i, t] of turns.entries()) {
    if (t === null || typeof t !== 'object') return { ok: false, error: `turns[${i}] must be an object` };
    if (t.speaker !== AGENT && t.speaker !== CUSTOMER) return { ok: false, error: `turns[${i}].speaker must be "agent" or "customer"` };
    if (typeof t.text !== 'string' || t.text.length > LIMITS.maxTextLen) return { ok: false, error: `turns[${i}].text must be a string up to ${LIMITS.maxTextLen} chars` };
    clean.push({ speaker: t.speaker, text: t.text });
  }
  return { ok: true, call: { callId, campaign: campaign ?? 'unknown', turns: clean } };
}
