import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import type { ToolDefinition } from '@tensorpass/aiconnect';
import { responsesSession } from './responses-session.ts';

const tools: ToolDefinition[] = [{ name: 'review_handoff', description: 'Look up a call.', inputSchema: { type: 'object' } }];
const usage = { input_tokens: 9, output_tokens: 4, input_tokens_details: { cached_tokens: 2 } };

// A stand-in for the API. It answers each request with the next stream, cut into 7-byte pieces so an event or an
// accented letter often straddles two of them.
async function withApi(streams: (object[] | { status: number; error: string })[],
  run: (session: ReturnType<typeof responsesSession>, requests: any[]) => Promise<void>) {
  const requests: any[] = [];
  const api = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    requests.push(JSON.parse(body));
    const next = streams[requests.length - 1];
    if (!Array.isArray(next)) return void response.writeHead(next.status).end(JSON.stringify({ error: { message: next.error } }));
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    const bytes = Buffer.from(next.map(event => `event: ${(event as any).type}\ndata: ${JSON.stringify(event)}\n\n`).join(''));
    for (let i = 0; i < bytes.length; i += 7) response.write(bytes.subarray(i, i + 7));
    response.end();
  });
  await new Promise<void>(resolve => api.listen(0, '127.0.0.1', resolve));
  const endpoint = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  try { await run(responsesSession({ model: 'test-model', apiKey: 'test', endpoint }), requests); } finally { api.close(); }
}

const lookup = { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'review_handoff', arguments: '{"callId":"demo-107"}' };
const thought = { type: 'reasoning', id: 'rs_1', encrypted_content: 'opaque', summary: [] };
const completed = (output: object[]) => ({ type: 'response.completed', response: { model: 'test-model-1', status: 'completed', output, usage } });

test('text arrives in pieces, in order, with accents intact', () => withApi(
  [[{ type: 'response.output_text.delta', delta: 'No. Inés ' }, { type: 'response.output_text.delta', delta: 'never joined.' }, completed([])]],
  async session => {
    const pieces: string[] = [];
    const answer = await session.chat({ messages: [{ role: 'user', content: 'Hi' }], onText: piece => pieces.push(piece) });
    assert.deepEqual(pieces, ['No. Inés ', 'never joined.']);
    assert.equal(answer.message.content, 'No. Inés never joined.');
    assert.equal(answer.finishReason, 'stop');
    assert.deepEqual(answer.usage, { inputTokens: 9, outputTokens: 4, cachedInputTokens: 2 });
  }));

test('a tool call goes out, and its result goes back with the reasoning behind it', () => withApi(
  [[completed([thought, lookup])], [{ type: 'response.output_text.delta', delta: 'No.' }, completed([])]],
  async (session, requests) => {
    const user = { role: 'user', content: 'Did demo-107 transfer?' } as const;
    const first = await session.chat({ messages: [{ role: 'system', content: 'Rules.' }, user], tools });
    assert.equal(first.finishReason, 'toolCalls');
    assert.deepEqual(first.message.toolCalls, [{ id: 'call_1', name: 'review_handoff', arguments: { callId: 'demo-107' } }]);
    assert.equal(requests[0].tools[0].name, 'review_handoff');
    assert.equal(requests[0].input[0].role, 'developer');

    await session.chat({ messages: [user, first.message, { role: 'tool', toolCallId: 'call_1', name: 'review_handoff', content: '{}' }], tools });
    assert.deepEqual(requests[1].input.slice(1), [thought, lookup, { type: 'function_call_output', call_id: 'call_1', output: '{}' }]);
  }));

test('an answer cut by its length limit runs no tool', () => withApi(
  [[{ type: 'response.incomplete', response: { model: 'm', status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [lookup] } }]],
  async session => {
    const answer = await session.chat({ messages: [{ role: 'user', content: 'Hi' }], tools });
    assert.equal(answer.finishReason, 'length');
    assert.equal(answer.message.toolCalls, undefined);
  }));

test('a stream that stops early is an error, not a short answer', () => withApi(
  [[{ type: 'response.output_text.delta', delta: 'Yes' }]],
  session => assert.rejects(session.chat({ messages: [{ role: 'user', content: 'Hi' }] }), /ended before/)));

test('a refusal from the API keeps its status and message', () => withApi(
  [{ status: 429, error: 'Rate limit reached' }],
  session => assert.rejects(session.chat({ messages: [{ role: 'user', content: 'Hi' }] }), { message: 'Rate limit reached', status: 429 })));
