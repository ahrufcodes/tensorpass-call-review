import { EventSourceParserStream } from 'eventsource-parser/stream';
import type { ChatMessage, ChatResponse, ProviderSession, ToolCall } from '@tensorpass/aiconnect';

// A ProviderSession over OpenAI's Responses API, streamed. AI Connect makes its own sessions in the browser from the
// visitor's account. The model test runs in Node with a developer key, so it brings this one.

type Item = Record<string, unknown> & { type: string };
type FunctionCall = Item & { type: 'function_call'; call_id: string; name: string; arguments: string };
type Finished = {
  model: string; output: Item[]; status: string;
  incomplete_details?: { reason?: string } | null; error?: { message?: string } | null;
  usage?: { input_tokens: number; output_tokens: number; input_tokens_details?: { cached_tokens?: number } };
};

export class ProviderError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}

const isCall = (item: Item): item is FunctionCall => item.type === 'function_call';

// The loop accepts an object, reads a JSON text once, and tells the model when it gets neither.
function argumentsOf(raw: string) {
  try { return JSON.parse(raw); } catch { return raw; }
}

export function responsesSession({ model, apiKey, endpoint = 'https://api.openai.com/v1/responses', effort }: {
  model: string; apiKey: string; endpoint?: string; effort?: string;
}): ProviderSession {
  // A reasoning model's tool call goes back with the reasoning that led to it, which the chat format has no place for.
  const outputs = new Map<string, Item[]>();

  const toInput = (message: ChatMessage): unknown[] => {
    if (message.role === 'tool') return [{ type: 'function_call_output', call_id: message.toolCallId, output: message.content }];
    if (message.role === 'assistant' && message.toolCalls?.length) {
      const kept = outputs.get(message.toolCalls[0].id);
      return kept ?? message.toolCalls.map(call =>
        ({ type: 'function_call', call_id: call.id, name: call.name, arguments: JSON.stringify(call.arguments) }));
    }
    return [{ role: message.role === 'system' ? 'developer' : message.role, content: message.content }];
  };

  return {
    providerId: 'openai', model,
    async chat({ messages, tools, signal, onStart, onText }): Promise<ChatResponse> {
      const response = await fetch(endpoint, {
        method: 'POST', signal,
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model, stream: true, store: false, include: ['reasoning.encrypted_content'],
          input: messages.flatMap(toInput),
          tools: tools?.map(({ name, description, inputSchema }) => ({ type: 'function', name, description, parameters: inputSchema, strict: false })),
          reasoning: effort ? { effort } : undefined,
        }),
      });
      if (!response.ok || !response.body) {
        const detail = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        throw new ProviderError(detail?.error?.message ?? `HTTP ${response.status}`, response.status);
      }
      onStart?.({ providerName: 'OpenAI', model });

      let text = '';
      let finished: Finished | undefined;
      const events = response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream());
      for await (const { data } of events) {
        if (data === '[DONE]') break;
        const event = JSON.parse(data);
        if (event.type === 'response.output_text.delta' || event.type === 'response.refusal.delta') {
          text += event.delta;
          onText?.(event.delta);
        } else if (event.type === 'response.completed' || event.type === 'response.incomplete') {
          finished = event.response;
        } else if (event.type === 'response.failed' || event.type === 'error') {
          throw new ProviderError(event.response?.error?.message ?? event.message ?? 'The provider failed the answer', 502);
        }
      }
      if (!finished) throw new ProviderError('The stream ended before the answer did', 502);

      // An answer cut short runs none of its tool calls, since the last one may be missing half its arguments.
      const cut = finished.status === 'incomplete';
      const toolCalls: ToolCall[] = cut ? [] : finished.output.filter(isCall)
        .map(call => ({ id: call.call_id, name: call.name, arguments: argumentsOf(call.arguments) }));
      if (toolCalls.length) outputs.set(toolCalls[0].id, finished.output);
      return {
        model: finished.model,
        message: { role: 'assistant', content: text, ...(toolCalls.length && { toolCalls }) },
        finishReason: cut ? (finished.incomplete_details?.reason === 'content_filter' ? 'contentFilter' : 'length')
          : toolCalls.length ? 'toolCalls' : 'stop',
        usage: finished.usage && {
          inputTokens: finished.usage.input_tokens, outputTokens: finished.usage.output_tokens,
          cachedInputTokens: finished.usage.input_tokens_details?.cached_tokens ?? 0,
        },
      };
    },
  };
}
