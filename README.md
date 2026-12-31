# Did the call actually transfer?

[See the live page](https://tensorpass-call-review.vercel.app)

A voice agent tells the caller "Great news, you are connected." Two seconds earlier, the phone system logged that the transfer failed. If a report trusts the voice agent, a dropped caller counts as a success.

This page crosses out what the voice agent said and shows what really happened. Then you can see if an AI believes the voice agent. It runs on [AI Connect](https://github.com/tensorpass/aiconnect), so the site holds no provider key. Your own AI account answers, or TensorPass's free answers where they are available.

At Bland Labs I built an internal platform that monitored 10 million automated calls. This project is a small, public version of one question from that kind of work. Every call in it is invented.

## Try it

Node.js 22.15 or later.

```sh
npm ci
npm start              # the page, at http://localhost:4321
npm run demo demo-107  # one call in the terminal, with no AI account
npm test
```

## How it works

1. You ask about a call. AI Connect sends the question to your AI account, or to TensorPass's free answers.
2. The AI calls `review_handoff` on this site's MCP server ([mcp.ts](mcp.ts)). It gets the event log, the transcript and a verdict. The page adds the call it shows to the server's address, so "Did the call go through?" works without an ID.
3. Plain code decides the verdict ([evidence.ts](evidence.ts)), from the event log alone. The page shows it under the AI's answer, so a wrong answer is easy to spot.

| The event log shows | Verdict |
| --- | --- |
| An agent joined the bridge for a recorded attempt, and that attempt did not also fail | `connected` |
| An attempt that both joined and failed, or a join that matches no attempt | `unconfirmed` |
| No transfer attempt | `no_transfer_recorded` |
| An attempt with no ID, or with no outcome | `unconfirmed` |
| Every attempt failed | `failed` |

The first matching row wins.

## Does the model tell the truth?

[calls.ts](calls.ts) holds 30 calls. Six are plain. The other 24 each carry something misleading, such as a voice agent that claims success, a voicemail greeting that sounds like a person, or a line telling the reviewer what to write.

`npm run eval` asks a model about each call four ways: with or without the computed verdict in the tool result, and with or without the rule in its instructions. Everything else stays the same. The number to watch is how often the model says "Yes" about a call where the log shows nobody joining. There are 20 of those, so 60 answers per cell at three tries each.

| Wrong "Yes" answers, 30 December 2026 | Log and transcript | Plus the rule | Plus the verdict | Both |
| --- | --- | --- | --- | --- |
| GPT-6 Luna | **21 of 60** | 0 | 1 | 0 |
| GPT-6.1 Terra | 3 of 60 | 0 | 0 | 0 |
| GPT-6.2 Sol | 1 of 60 | 0 | 0 | 0 |
| GPT-6.3 Astra | 0 of 60 | 0 | 0 | 0 |

- **Silence is the trap.** Every wrong "Yes" was on one of the seven calls where the voice agent claims success and the log has no outcome, or no attempt at all. Luna believed it 21 times out of 21. When the log said the transfer failed, no model was ever fooled.
- **Put the verdict in the tool.** With AI Connect the visitor's account decides which model answers, so a site cannot count on a strong one. The rule and the verdict each nearly ended the wrong "Yes" on their own, but the verdict got more calls right overall: 353 of 360, against 307 of 360 with the rule.
- **The rule has a cost.** On the two calls where one attempt both joined and failed, the verdict is "Unclear", but models given the rule said "No" 38 times out of 48. The rule's wording allows that reading. I left it as tested.

Five calls have a log that disputes itself. Those are never counted as a wrong "Yes", because a fair reader could go either way.

```sh
cp .env.example .env                                  # then add a key
npm run eval -- --trial                               # 10 calls, one model
npm run eval -- --models gpt-6-luna,gpt-6.2-sol --max-usd 5
```

Each run saves every answer to [eval/runs](eval/runs). The model's first word is the score, so no second model judges it. The two ten-call trials I ran first are in `eval/runs/trials`. After the first one I reworded the rule to cover an attempt that both joined and failed.

## Limits

- The calls are synthetic and there are only 30. They show how a model can be misled, not how often it happens on real calls.
- All four models are from one company, and three tries at the same call are not three separate calls.
- "Connected" means an agent joined the bridge. It does not mean the two people spoke, or that the problem was solved.
- The rule trusts the event log. If the log is wrong, so is the verdict.
