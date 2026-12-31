import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { McpToolSource } from '@tensorpass/aiconnect';
import { calls } from './calls.ts';
import { scriptedSession } from './demo.ts';
import { assess } from './evidence.ts';
import { lookUp } from './mcp.ts';
import { review } from './review.ts';
import { startServer } from './server.ts';

let server: Awaited<ReturnType<typeof startServer>>;
before(async () => { server = await startServer(); });
after(() => server.close());

test('the rules agree with the hand-written answer on all 30 calls', () => {
  assert.equal(calls.size, 30);
  for (const { id, events, truth } of calls.values()) assert.equal(assess(events).outcome, truth, id);
});

test('the model never sees the answer key', () => {
  for (const { id, trap } of calls.values()) for (const view of ['verdict', 'record'] as const) {
    const seen = JSON.stringify(lookUp(id, view));
    assert.ok(!seen.includes(trap) && !seen.includes('"truth"') && !seen.includes('"trap"'), id);
  }
  assert.ok(!('outcome' in lookUp('demo-107', 'record')));
});

for (const [id, expected] of [
  ['demo-102', 'demo-102: connected. An agent joined the bridge for attempt B.'],
  ['demo-107', 'demo-107: failed. Every recorded transfer attempt has a failure event.'],
  ['demo-999', 'demo-999: unknown_call. No record for this call ID.'],
]) test(`${id} goes through the SDK loop, its MCP client and the server`, async () => {
  let streamed = '';
  const messages = await review(id, scriptedSession(), `${server.url}/api/mcp`, { onText: text => { streamed += text; } });
  assert.equal(streamed, expected);
  assert.equal(messages.at(-1)?.content, expected);
});

test('a malformed call ID comes back to the model as a tool error', async () => {
  const result = await new McpToolSource(`${server.url}/api/mcp`).callTool('review_handoff', { callId: 'call 102' });
  assert.match(String(result), /^Tool error: /);
});

test('another site cannot call the server from a browser', async () => {
  const response = await fetch(`${server.url}/api/mcp`, { method: 'POST', headers: { origin: 'https://elsewhere.example' }, body: '{}' });
  assert.equal(response.status, 403);
});

test('the static server stays inside public/', async () => {
  for (const path of ['/..%2f.env', '/.env', '/%2e%2e/package.json']) assert.equal((await fetch(server.url + path)).status, 404, path);
});
