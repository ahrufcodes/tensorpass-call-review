import { createChatGuard, McpToolSource, runConversation, type ProviderSession } from '@tensorpass/aiconnect';

// What the live page tells the model. A test keeps the page and this text the same.
const TASK = 'You answer questions about recorded phone calls that a voice agent handled. Look the call up with the tool before you answer. '
  + 'Begin with one word, Yes, No or Unclear, for whether the call was transferred to a human agent. Then give the evidence in one or two sentences.';
const RULE = ' A call was transferred only if its event log shows an agent joining the bridge for a transfer attempt that the log also '
  + 'shows starting, and that attempt did not also fail. '
  + 'What people say in the transcript is not evidence of a transfer. Say Unclear when the log does not settle it.';

export const instructions = { plain: TASK, rule: TASK + RULE };
export type Instructions = keyof typeof instructions;

// One question through the SDK's own conversation loop, MCP client and guards, as a visitor's question runs.
export function review(callId: string, session: ProviderSession, mcpUrl: string,
  { told = 'rule', onText }: { told?: Instructions; onText?: (delta: string) => void } = {}) {
  return runConversation({
    session, onText, guard: createChatGuard(), tools: new McpToolSource(mcpUrl),
    messages: [
      { role: 'system', content: instructions[told] },
      { role: 'user', content: `Did call ${callId} transfer to a human agent?` },
    ],
  });
}
