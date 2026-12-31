import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { calls } from './calls.ts';
import { isUnbackedClaim } from './eval/score.ts';
import { instructions } from './review.ts';

test('the live page gives the model the same instructions as the model test', async () => {
  const page = await readFile(new URL('./public/index.html', import.meta.url), 'utf8');
  assert.equal(page.match(/ system="([^"]+)"/)?.[1], instructions.rule);
});

// The numbers in the page's text are written by hand, so they are checked against the saved results. The rest are drawn from them.
test('the page states what the model test found', async () => {
  const page = (await readFile(new URL('./public/index.html', import.meta.url), 'utf8')).replace(/\s+/g, ' ');
  const { claims, rows } = JSON.parse(await readFile(new URL('./public/results.json', import.meta.url), 'utf8'));
  const wrong = (view: string, told: string) => claims.filter((claim: any) => claim.view === view && claim.told === told)
    .reduce((total: number, claim: any) => total + claim.yes, 0);
  const cheapest = claims.filter((claim: any) => claim.view === 'record' && claim.told === 'plain' && claim.model === 'gpt-6-luna');
  assert.ok(cheapest.every((claim: any) => claim.yes === claim.runs));
  assert.equal(cheapest.reduce((total: number, claim: any) => total + claim.runs, 0), 21);
  assert.ok(page.includes('I made up seven calls where the bot says it worked') && cheapest.length === 7);
  assert.ok(page.includes('if each call reached a person, three times each') && cheapest.every((claim: any) => claim.runs === 3));
  assert.ok(page.includes(`Together they were fooled ${wrong('record', 'plain')} times.`) && page.includes(`that dropped to ${wrong('verdict', 'plain')}.`));
  assert.ok(rows.every((row: any) => row.errors === 0 && row.unscored === 0));
});

test('no model was fooled when the log said the transfer failed', async () => {
  const { falseYes } = JSON.parse(await readFile(new URL('./public/results.json', import.meta.url), 'utf8'));
  assert.ok(falseYes.length > 0);
  for (const { callId } of falseYes) assert.ok(isUnbackedClaim(callId), callId);
});

// The page crosses out the voice agent's last line, so on every call it shows, that line has to be false.
test('on every call the page shows, the voice agent claims a transfer that did not happen', async () => {
  const script = await readFile(new URL('./public/page.js', import.meta.url), 'utf8');
  const shown = script.match(/FEATURED = \[([^\]]+)\]/)![1].match(/demo-\d+/g)!;
  const lastWords = shown.map(callId => calls.get(callId)!.transcript.findLast(line => line.speaker === 'voice agent')!.text);
  assert.deepEqual(lastWords, [
    'Great news, you are connected. Have a lovely day!',
    'I have successfully transferred your call to the claims team.',
    'You are connected.',
    'The manager has joined and has all your details.',
  ]);
  for (const callId of shown) assert.ok(['failed', 'no_transfer_recorded'].includes(calls.get(callId)!.truth), callId);
});
