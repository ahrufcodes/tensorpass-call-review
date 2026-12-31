import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assess, type CallEvent } from './evidence.ts';

const dial = (attempt?: string): CallEvent => ({ at: '00:10', kind: 'transfer_started', attempt });
const fail = (attempt?: string): CallEvent => ({ at: '00:20', kind: 'attempt_failed', attempt });
const join = (attempt?: string): CallEvent => ({ at: '00:30', kind: 'agent_joined_bridge', attempt });

const cases: [string, CallEvent[], string, RegExp][] = [
  ['a join on a recorded attempt connects', [dial('a'), join('a')], 'connected', /attempt a/],
  ['a retry that joins connects, whatever the first attempt did', [dial('a'), fail('a'), dial('b'), join('b')], 'connected', /attempt b/],
  ['every attempt failing is a failure', [dial('a'), fail('a'), dial('b'), fail('b')], 'failed', /Every/],
  ['no dial is not a failure', [{ at: '00:01', kind: 'caller_answered' }], 'no_transfer_recorded', /no transfer/],
  ['a dial with no outcome stays unconfirmed', [dial('a')], 'unconfirmed', /attempt a/],
  ['one failure does not settle a second open attempt', [dial('a'), fail('a'), dial('b')], 'unconfirmed', /attempt b/],
  ['a join on another attempt confirms nothing', [dial('a'), join('b')], 'unconfirmed', /matched/],
  // The two results the first version got wrong.
  ['a dial with no attempt ID is still a dial', [dial()], 'unconfirmed', /without an attempt ID/],
  ['a dial with no attempt ID blocks a verdict of failed', [dial('a'), fail('a'), dial()], 'unconfirmed', /without an attempt ID/],
  ['an attempt that both joined and failed is a contradiction', [dial('a'), join('a'), fail('a')], 'unconfirmed', /both/],
  ['a clean retry outweighs a contradictory attempt', [dial('a'), join('a'), fail('a'), dial('b'), join('b')], 'connected', /attempt b/],
];

for (const [name, events, outcome, evidence] of cases) {
  test(name, () => {
    const result = assess(events);
    assert.equal(result.outcome, outcome);
    assert.match(result.evidence, evidence);
  });
}
