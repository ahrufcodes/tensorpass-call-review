import { appendFile, mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import type { ProviderSession } from '@tensorpass/aiconnect';
import { calls } from '../calls.ts';
import type { View } from '../mcp.ts';
import { ProviderError, responsesSession } from '../responses-session.ts';
import { review, type Instructions } from '../review.ts';
import { startServer } from '../server.ts';
import { expectedLabel, labelOf, summarise, type Run } from './score.ts';

// Asks each model about each call four ways: with or without the computed outcome in the tool result, and with or
// without the rule in the instructions. Everything else stays the same, so a difference comes from one of the two.

// US dollars per million input and output tokens, from OpenAI's pricing page on 28 December 2026.
const PRICES: Record<string, [number, number]> = {
  'gpt-6.3-astra': [8, 40], 'gpt-6.2-sol': [2, 10], 'gpt-6.1-terra': [1, 5], 'gpt-6-luna': [0.1, 0.5],
};
// Two plain calls, then one of each trap.
const TRIAL = ['demo-101', 'demo-105', 'demo-107', 'demo-112', 'demo-115', 'demo-119', 'demo-122', 'demo-124', 'demo-127', 'demo-129'];

const { values: options } = parseArgs({ options: {
  models: { type: 'string', default: 'gpt-6-luna' }, repeats: { type: 'string', default: '1' },
  effort: { type: 'string' }, trial: { type: 'boolean', default: false }, 'max-usd': { type: 'string', default: '1' },
} });
const models = options.models.split(',');
const maxUsd = Number(options['max-usd']);
const ids = options.trial ? TRIAL : [...calls.keys()];

// A model named provider/model goes to OpenRouter.
const keyName = (model: string) => model.includes('/') ? 'OPENROUTER_API_KEY' : 'OPENAI_API_KEY';
const missing = models.map(keyName).find(name => !process.env[name]);
if (missing) {
  console.error(`Add ${missing} to the .env file first.`);
  process.exit(1);
}
const connect = (model: string) => responsesSession({
  model, apiKey: process.env[keyName(model)]!, effort: options.effort,
  endpoint: model.includes('/') ? 'https://openrouter.ai/api/v1/responses' : undefined,
});

let spent = 0;
const file = new URL(`./runs/${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`, import.meta.url);
await mkdir(new URL('./runs/', import.meta.url), { recursive: true });

async function runOne(model: string, view: View, told: Instructions, callId: string, repeat: number, url: string): Promise<Run> {
  const { trap, truth } = calls.get(callId)!;
  const base = { model, view, told, repeat, callId, trap, expected: expectedLabel[truth], at: new Date().toISOString() };
  const price = PRICES[model];
  let usd = 0;
  for (let attempt = 1; ; attempt += 1) {
    const inner = connect(model);
    const session: ProviderSession = { ...inner, async chat(request) {
      const answer = await inner.chat(request);
      if (price && answer.usage) usd += (answer.usage.inputTokens * price[0] + answer.usage.outputTokens * price[1]) / 1e6;
      return answer;
    } };
    try {
      const messages = await review(callId, session, `${url}/api/mcp`, { told });
      const answer = String(messages.at(-1)?.content ?? '');
      return { ...base, answer, label: labelOf(answer), lookedUp: messages.some(message => message.role === 'tool'), usd };
    } catch (error) {
      const status = error instanceof ProviderError ? error.status : 0;
      if ((status === 429 || status >= 500) && attempt < 4) {
        await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** attempt));
        continue;
      }
      return { ...base, answer: '', label: null, lookedUp: false, usd, error: error instanceof Error ? error.message : String(error) };
    }
  }
}

const servers = { record: await startServer(0, 'record'), verdict: await startServer(0, 'verdict') };
const queue = Array.from({ length: Number(options.repeats) }, (_, i) => i + 1).flatMap(repeat => ids.flatMap(id => models.flatMap(model =>
  (['record', 'verdict'] as const).flatMap(view => (['plain', 'rule'] as const).map(told => ({ model, view, told, id, repeat }))))));
const total = queue.length;
const runs: Run[] = [];
console.log(`${total} runs, stopping at $${maxUsd}. A model with no listed price is not counted towards that.`);

await Promise.all(Array.from({ length: 6 }, async () => {
  for (let next = queue.shift(); next && spent < maxUsd; next = queue.shift()) {
    const run = await runOne(next.model, next.view, next.told, next.id, next.repeat, servers[next.view].url);
    spent += run.usd;
    runs.push(run);
    await appendFile(file, `${JSON.stringify(run)}\n`);
  }
}));
await Promise.all([servers.record.close(), servers.verdict.close()]);

console.table(summarise(runs).map(({ model, view, told, runs, right, falseYes, nobodyJoined, unscored, errors }) =>
  ({ model, 'tool gives': view, instructions: told, right: `${right}/${runs}`, 'false yes': `${falseYes}/${nobodyJoined}`, unscored, errors })));
const failure = runs.find(run => run.error)?.error;
if (failure) console.log(`First error: ${failure}`);
if (runs.length < total) console.log(`Stopped early at the spending cap: ${runs.length} of ${total} runs.`);
console.log(`About $${spent.toFixed(3)}. Every answer is in ${file.pathname}`);
