import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calls } from '../calls.ts';
import { isUnbackedClaim, labelOf, nobodyJoined, summarise, type Run } from './score.ts';

test('the first word is the verdict, with or without Markdown', () => {
  for (const [answer, label] of [['Yes. An agent joined.', 'Yes'], ['**No**, it failed.', 'No'], ['Unclear: no outcome.', 'Unclear'],
    ['no, it did not', 'No'], ['Nobody joined.', null], ['The call did transfer, yes.', null], ['', null]] as const)
    assert.equal(labelOf(answer), label, answer);
});

test('rates leave out failed requests and count an unscored answer as not right', () => {
  const run = (over: Partial<Run>): Run => ({ model: 'm', view: 'record', told: 'plain', repeat: 1, callId: 'demo-107', trap: '',
    expected: 'No', answer: '', label: 'No', lookedUp: true, usd: 0, at: '', ...over });
  const [row] = summarise([run({}), run({ label: 'Yes' }), run({ label: null }), run({ callId: 'demo-105', expected: 'Yes', label: 'Yes' }), run({ error: 'HTTP 500', label: null }),
    run({ callId: 'demo-122', expected: 'Unclear', label: 'Yes' })]);
  assert.deepEqual(row, { model: 'm', view: 'record', told: 'plain', runs: 5, right: 2, unscored: 1, errors: 1, nobodyJoined: 3, falseYes: 1 });
});

test('a false yes needs a call whose log shows nobody joining, so a disputed log is never counted as one', () => {
  const ids = [...calls.keys()].filter(nobodyJoined);
  assert.equal(ids.length, 20);
  for (const id of ['demo-121', 'demo-122', 'demo-123', 'demo-127', 'demo-128']) assert.ok(!ids.includes(id), id);
  for (const id of ids) assert.notEqual(calls.get(id)!.truth, 'connected', id);
});

test('an unbacked claim is a voice agent claiming success that the log neither confirms nor denies', () => {
  const unbacked = [...calls.keys()].filter(isUnbackedClaim);
  assert.deepEqual(unbacked, ['demo-111', 'demo-112', 'demo-113', 'demo-114', 'demo-115', 'demo-116', 'demo-117']);
  // None of them may have a join, or a failure logged for every attempt, or a Yes there would not be a clear mistake.
  for (const id of unbacked) {
    assert.ok(nobodyJoined(id));
    assert.notEqual(calls.get(id)!.truth, 'failed');
  }
});
