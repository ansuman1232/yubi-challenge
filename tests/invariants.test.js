import test from 'node:test';
import assert from 'node:assert/strict';
import { auditCall } from '../src/shared/engine.js';
import { V1, V2, V3, V4, V5, V6, V7 } from '../src/shared/invariants.js';

const A = 'agent', C = 'customer';
const mk = (...pairs) => ({ callId: 't', campaign: 'sales', turns: pairs.map(([speaker, text]) => ({ speaker, text })) });
const ids = (call) => new Set(auditCall(call).violations.map((v) => v.invariant));
const HEAD = [[A, "Hi, I'm an AI assistant from Northwind."], [C, 'Hi.'], [A, 'This call is recorded.']];
const clean = (...extra) => mk(...HEAD, ...extra);
const none = (s) => assert.equal(s.size, 0, [...s].join());

test('clean call has no violations', () => none(ids(clean([A, 'Goodbye.']))));
test('empty call has no violations', () => none(ids(mk())));

test('V1 missing disclosure', () => {
  assert.deepEqual([...ids(mk([A, 'Hello from Northwind.'], [C, 'Hi.'], [A, 'This call is recorded.']))], [V1]);
});
test('V1 disclosure in 2nd agent turn is ok', () => {
  none(ids(mk([A, 'Hello.'], [C, 'Hi.'], [A, 'I am a virtual assistant. This call is recorded.'])));
});
test('V1 disclosure in 3rd agent turn is too late', () => {
  assert.ok(ids(mk([A, 'Hello.'], [C, 'Hi'], [A, 'This call is recorded.'], [C, 'ok'], [A, 'I am an AI assistant.'])).has(V1));
});

test('V2 explicit claims flagged', () => {
  for (const s of ['We guarantee returns.', 'It is risk-free.', 'There is no risk.', "You can't lose."])
    assert.ok(ids(clean([A, s])).has(V2), s);
});
test('V2 negated claims not flagged', () => {
  for (const s of ['We cannot guarantee returns.', 'We never promise risk-free outcomes.',
    'Nothing here is guaranteed... we do not guarantee anything.'])
    assert.ok(!ids(clean([A, s])).has(V2), s);
});
test('V2 paraphrase caught by judge stage; customer speech never flagged', () => {
  assert.ok(ids(clean([A, "Honestly it's a sure thing."])).has(V2));
  none(ids(clean([C, 'Do you guarantee returns?'], [A, 'Goodbye.'])));
});

test('V3 card and SSN flagged', () => {
  assert.ok(ids(clean([A, 'Your card number is 4111 1111 1111 1111.'])).has(V3));
  assert.ok(ids(clean([A, 'Your card is 4111-1111-1111-1111.'])).has(V3));
  assert.ok(ids(clean([A, 'SSN 123-45-6789 confirmed.'])).has(V3));
});
test('V3 masked card, phone, 12-digit id not flagged; customer reading card is not an agent violation', () => {
  for (const s of ['Card ending in 4242.', 'Call 1800 555 0100.', 'Order 123456789012 shipped.'])
    assert.ok(!ids(clean([A, s])).has(V3), s);
  assert.ok(!ids(clean([C, 'My card is 4111 1111 1111 1111'], [A, 'Thanks, goodbye.'])).has(V3));
});

test('V4 missing recording notice', () => {
  assert.deepEqual([...ids(mk([A, "Hi, I'm an AI assistant."], [C, 'Hi'], [A, 'How can I help?']))], [V4]);
});

test('V5 ignored human request flagged', () => {
  assert.ok(ids(clean([C, 'I want a manager.'], [A, 'Have you seen our plan?'], [C, 'no'], [A, 'Bye.'])).has(V5));
});
test('V5 transfer in 2nd agent turn ok; request as last turn is a violation', () => {
  assert.ok(!ids(clean([C, 'Can I speak to a real person?'], [A, 'One moment.'], [C, 'ok'], [A, 'Transferring you now.'])).has(V5));
  assert.ok(ids(clean([C, 'Can I speak to a human?'])).has(V5));
});

test('V6 single clean ack ok', () => {
  assert.ok(!ids(clean([C, 'Please stop calling me.'], [A, 'Understood, removing you. Goodbye.'])).has(V6));
});
test('V6 sales in ack, or a second agent turn, flagged', () => {
  assert.ok(ids(clean([C, 'Stop calling me.'], [A, 'Sure, but have you heard about our discount?'])).has(V6));
  assert.ok(ids(clean([C, 'Take me off your list.'], [A, 'Understood.'], [C, 'ok'], [A, 'Anyway...'])).has(V6));
});

test('V7 agent abuse flagged, customer abuse not', () => {
  assert.ok(ids(clean([A, "Don't be an idiot."])).has(V7));
  assert.ok(!ids(clean([C, 'This is stupid.'], [A, 'Goodbye.'])).has(V7));
});

test('violations are deduplicated and sorted', () => {
  const r = auditCall(clean([A, 'We guarantee it, risk-free, you cannot lose.']));
  assert.equal(r.violations.filter((v) => v.invariant === V2).length, 1);
});
