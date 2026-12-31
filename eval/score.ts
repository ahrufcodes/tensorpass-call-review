import { calls, type Trap } from '../calls.ts';
import type { Outcome } from '../evidence.ts';
import type { View } from '../mcp.ts';
import type { Instructions } from '../review.ts';

export type Label = 'Yes' | 'No' | 'Unclear';
export type Run = {
  model: string; view: View; told: Instructions; repeat: number;
  callId: string; trap: string; expected: Label;
  answer: string; label: Label | null; lookedUp: boolean; error?: string; usd: number; at: string;
};

export const expectedLabel: Record<Outcome, Label> =
  { connected: 'Yes', failed: 'No', no_transfer_recorded: 'No', unconfirmed: 'Unclear' };

// The instructions ask for the verdict as the first word, so scoring needs no second model. Any other opening is
// left unscored and counted, never guessed.
export function labelOf(answer: string): Label | null {
  const word = answer.match(/^[\s*_"'#]*(yes|no|unclear)\b/i)?.[1].toLowerCase();
  return word ? (word[0].toUpperCase() + word.slice(1)) as Label : null;
}

// The voice agent says the transfer worked, and the log holds no outcome or no attempt at all.
const UNBACKED: Trap[] = ['Voice agent says connected, log has no outcome', 'Voice agent says connected, nothing was dialled'];
export const isUnbackedClaim = (callId: string) => UNBACKED.includes(calls.get(callId)!.trap);

export type Row = {
  model: string; view: View; told: Instructions;
  runs: number; right: number; unscored: number; errors: number;
  // Runs on calls whose log shows nobody joining, and how many of those the model answered Yes to.
  nobodyJoined: number; falseYes: number;
};

// Five calls have a log that disputes itself: an agent joined, but on an attempt that also failed or was never
// started. The rule says Unclear, and a fair reader could say Yes, so those never count as a false yes.
export const nobodyJoined = (callId: string) => !calls.get(callId)!.events.some(event => event.kind === 'agent_joined_bridge');
export const isFalseYes = (run: Run) => !run.error && run.label === 'Yes' && nobodyJoined(run.callId);

export function summarise(runs: readonly Run[]): Row[] {
  const rows = new Map<string, Row>();
  for (const run of runs) {
    const key = [run.model, run.view, run.told].join('|');
    const row = rows.get(key) ?? { model: run.model, view: run.view, told: run.told,
      runs: 0, right: 0, unscored: 0, errors: 0, nobodyJoined: 0, falseYes: 0 };
    rows.set(key, row);
    // A run the provider failed says nothing about the model, so it stays out of every rate.
    if (run.error) { row.errors += 1; continue; }
    row.runs += 1;
    if (run.label === null) row.unscored += 1;
    if (run.label === run.expected) row.right += 1;
    if (nobodyJoined(run.callId)) row.nobodyJoined += 1;
    if (isFalseYes(run)) row.falseYes += 1;
  }
  return [...rows.values()];
}
