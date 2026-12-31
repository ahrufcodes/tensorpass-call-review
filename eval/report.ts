import { readFile, writeFile } from 'node:fs/promises';
import { isFalseYes, isUnbackedClaim, summarise, type Run } from './score.ts';

// npm run report -- eval/runs/<file>.jsonl [more files]
// Turns the raw answers into the numbers the page shows.
const files = process.argv.slice(2);
if (!files.length) throw new Error('Name one or more files from eval/runs.');
const runs: Run[] = (await Promise.all(files.map(file => readFile(file, 'utf8'))))
  .flatMap(text => text.trim().split('\n').map(line => JSON.parse(line)));

const falseYes = runs.filter(isFalseYes)
  .map(({ model, view, told, callId, trap, answer }) => ({ model, view, told, callId, trap, answer }));
// How often each model believed a voice agent whose claim the log does not back up, call by call.
const claims = [...Map.groupBy(runs.filter(run => !run.error && isUnbackedClaim(run.callId)),
  run => [run.model, run.view, run.told, run.callId].join('|')).values()].map(group => {
  const { model, view, told, callId } = group[0];
  return { model, view, told, callId, runs: group.length, yes: group.filter(isFalseYes).length };
}).sort((a, b) => a.callId.localeCompare(b.callId));
const results = {
  dates: [...new Set(runs.map(run => run.at.slice(0, 10)))].sort(),
  calls: new Set(runs.map(run => run.callId)).size,
  answers: runs.length, rows: summarise(runs), claims, falseYes,
};
await writeFile(new URL('../public/results.json', import.meta.url), `${JSON.stringify(results, null, 2)}\n`);
console.log(`${runs.length} runs, ${falseYes.length} false Yes answers, written to public/results.json`);
