import type { ProviderSession } from '@tensorpass/aiconnect';
import { review } from './review.ts';
import { startServer } from './server.ts';

// Runs without an AI account. A script stands in for the model: it asks for the lookup, then repeats the result.
export function scriptedSession(): ProviderSession {
  return {
    providerId: 'offline', model: 'scripted',
    async chat({ messages, onText }) {
      const last = messages.at(-1);
      if (last?.role === 'user') {
        const callId = String(last.content).match(/demo-\d{3}/)?.[0];
        return { model: 'scripted', finishReason: 'toolCalls', message: { role: 'assistant', content: '',
          toolCalls: [{ id: 'lookup', name: 'review_handoff', arguments: { callId } }] } };
      }
      // The guard wraps the tool result in marks for the model, so the script reads the JSON inside them.
      const { callId, outcome, evidence } = JSON.parse(String(last?.content).match(/\{.*\}/s)![0]);
      const content = `${callId}: ${outcome}. ${evidence}`;
      onText?.(content);
      return { model: 'scripted', finishReason: 'stop', message: { role: 'assistant', content } };
    },
  };
}

if (import.meta.url === `file://${encodeURI(process.argv[1] ?? '')}`) {
  const callId = process.argv[2] ?? 'demo-102';
  if (!/^demo-\d{3}$/.test(callId)) {
    console.error('Use a call ID such as demo-102.');
    process.exit(1);
  }
  const server = await startServer();
  try {
    await review(callId, scriptedSession(), `${server.url}/api/mcp`, { onText: text => process.stdout.write(`${text}\n`) });
  } finally {
    await server.close();
  }
}
