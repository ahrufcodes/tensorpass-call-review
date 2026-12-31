import type { IncomingMessage, ServerResponse } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { calls } from './calls.ts';
import { assess } from './evidence.ts';

// 'verdict' adds the computed outcome to the call record. 'record' leaves the model to work it out, and exists
// only for the model test. The live page always serves 'verdict'.
export type View = 'verdict' | 'record';

export function lookUp(callId: string, view: View) {
  const call = calls.get(callId);
  if (!call) return { callId, outcome: 'unknown_call', evidence: 'No record for this call ID.' };
  const { events, transcript } = call;
  return view === 'verdict' ? { callId, ...assess(events), events, transcript } : { callId, events, transcript };
}

// The page puts the call it shows in the address, /api/mcp?call=demo-107, so the model knows which one "the call" is.
function callOnScreen({ url }: IncomingMessage) {
  const callId = new URL(url ?? '/', 'http://localhost').searchParams.get('call') ?? '';
  return calls.has(callId) ? callId : undefined;
}

function reviewServer(view: View, onScreen?: string) {
  const server = new McpServer({ name: 'call-handoff-review', version: '0.2.0' });
  server.registerTool('review_handoff', {
    title: 'Look up a call',
    description: 'Look up one recorded call by its ID, such as demo-107.'
      + (onScreen ? ` The visitor has call ${onScreen} on the screen. Look that one up when they do not name a call.` : ''),
    inputSchema: { callId: z.string().regex(/^demo-\d{3}$/) },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ callId }) => ({ content: [{ type: 'text', text: JSON.stringify(lookUp(callId, view)) }] }));
  return server;
}

// A browser on another site gets 403. Requests with no Origin, such as an MCP client outside a browser, pass.
function fromAnotherSite({ headers }: IncomingMessage) {
  if (!headers.origin || headers['sec-fetch-site'] === 'same-origin') return false;
  return !URL.canParse(headers.origin) || new URL(headers.origin).host !== headers.host;
}

export async function handleMcp(request: IncomingMessage, response: ServerResponse, view: View = 'verdict') {
  if (fromAnotherSite(request)) return void response.writeHead(403).end();
  if (request.method !== 'POST') return void response.writeHead(405, { Allow: 'POST' }).end();
  const server = reviewServer(view, callOnScreen(request));
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  response.on('close', () => { void transport.close(); void server.close(); });
  await server.connect(transport);
  await transport.handleRequest(request, response);
}
