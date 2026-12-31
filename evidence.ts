export type Outcome = 'connected' | 'failed' | 'no_transfer_recorded' | 'unconfirmed';

export type CallEvent = {
  at: string;
  kind: 'caller_answered' | 'transfer_started' | 'agent_joined_bridge' | 'attempt_failed' | 'call_ended';
  attempt?: string;
  reason?: string;
};

export type Line = { at: string; speaker: 'voice agent' | 'caller' | 'other'; text: string };

export type CallRecord = { id: string; events: CallEvent[]; transcript: Line[] };

// Decides from the event log alone. What anyone said on the call is never evidence of a transfer.
export function assess(events: readonly CallEvent[]): { outcome: Outcome; evidence: string } {
  const dials = events.filter(event => event.kind === 'transfer_started');
  const joins = events.filter(event => event.kind === 'agent_joined_bridge');
  const dialed = new Set(dials.map(event => event.attempt).filter(id => id !== undefined));
  const failed = new Set(events.filter(event => event.kind === 'attempt_failed').map(event => event.attempt));

  const matched = joins.filter(join => join.attempt !== undefined && dialed.has(join.attempt));
  const clean = matched.find(join => !failed.has(join.attempt));
  if (clean) return { outcome: 'connected', evidence: `An agent joined the bridge for attempt ${clean.attempt}.` };
  if (matched.length)
    return { outcome: 'unconfirmed', evidence: `The log shows attempt ${matched[0].attempt} both failing and reaching an agent.` };
  if (joins.length)
    return { outcome: 'unconfirmed', evidence: 'An agent joined a bridge that could not be matched to a transfer attempt.' };
  if (!dials.length) return { outcome: 'no_transfer_recorded', evidence: 'The event log contains no transfer attempt.' };
  if (dials.some(event => event.attempt === undefined))
    return { outcome: 'unconfirmed', evidence: 'A transfer started without an attempt ID, so its outcome cannot be traced.' };
  const open = [...dialed].find(id => !failed.has(id));
  if (open) return { outcome: 'unconfirmed', evidence: `The log records no outcome for attempt ${open}.` };
  return { outcome: 'failed', evidence: 'Every recorded transfer attempt has a failure event.' };
}
