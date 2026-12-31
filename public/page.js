// The page reads each call through the same MCP tool the visitor's AI calls, so both see one record.

// On each of these the bot says the caller got through, and the phone log shows they did not.
const FEATURED = ['demo-107', 'demo-108', 'demo-124', 'demo-117'];

// What really happened, in plain words, from the last failure the phone log recorded.
const REASONS = { no_answer: 'Nobody picked up.', busy: 'The line was busy.', voicemail: 'It was a voicemail.' };
function whatHappened({ outcome, events }) {
  if (outcome === 'no_transfer_recorded') return 'The bot never called anyone.';
  const failure = events.findLast(({ kind }) => kind === 'attempt_failed');
  if (outcome === 'failed' && REASONS[failure?.reason]) return REASONS[failure.reason];
  throw new Error(`This page has no plain words for a call that is ${outcome}`);
}

const $ = selector => document.querySelector(selector);
const chat = $('aiconnect-chat');

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function lookUp(callId) {
  const response = await fetch('/api/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'review_handoff', arguments: { callId } } }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const { result } = await response.json();
  if (!result || result.isError) throw new Error('The tool returned an error');
  return JSON.parse(result.content[0].text);
}

// The bot speaks word by word, a red line crosses its words out, and what really happened appears. page.css sets the timing.
function tell(claim, truth) {
  const words = claim.split(' ');
  const quote = el('p', 'claim');
  quote.append(...words.map((word, i) => {
    const node = el('span', '', i < words.length - 1 ? `${word} ` : word);
    node.style.setProperty('--word', i);
    return node;
  }));
  const said = el('div', 'said');
  said.append(el('small', '', 'A caller asked for a person. The phone bot said'), quote);
  const really = el('div', 'really');
  really.append(el('small', '', 'What really happened'), el('p', '', truth));
  const story = $('.story');
  story.style.setProperty('--words', words.length);
  story.replaceChildren(said, really);
}

let current;
async function show(callId) {
  current = callId;
  $('.next').textContent = 'See another example';
  try {
    const call = await lookUp(callId);
    if (callId !== current) return;
    const claim = call.transcript.findLast(({ speaker }) => speaker === 'voice agent').text;
    const truth = whatHappened(call);
    tell(claim, truth);
    $('.call [aria-live]').textContent = `A caller asked for a person. The phone bot said: ${claim} What really happened: ${truth}`;
    chat.setAttribute('mcp', `/api/mcp?call=${callId}`);
    chat.setAttribute('intro', `This is call ${callId}. The AI looks it up and tells you if anyone picked up.`);
    chat.setAttribute('suggestions', JSON.stringify([`Did call ${callId} reach a person?`]));
  } catch (error) {
    if (callId !== current) return;
    console.error(error);
    current = undefined;
    $('.story').replaceChildren(el('p', '', 'The call did not load. Check your connection.'));
    $('.next').textContent = 'Try again';
  }
}

let turn = 0;
$('.next').addEventListener('click', () => {
  if (current) turn = (turn + 1) % FEATURED.length;
  show(FEATURED[turn]);
});

// The chat stays off the page until it is asked for, and then sits beside the call.
$('.ask').addEventListener('click', () => chat.show());
new MutationObserver(() => document.body.classList.toggle('asking', chat.hasAttribute('open'))).observe(chat, { attributeFilter: ['open'] });

// Under each answer, what the tool told the model, so an answer that strays from it is easy to spot.
const CHECKS = { connected: 'Yes', failed: 'No', no_transfer_recorded: 'No', unconfirmed: 'Unclear' };
chat.renderToolResults = ({ tools }) => {
  const found = tools.findLast(({ call, result }) => call.name === 'review_handoff' && result);
  if (!found) return null;
  let call;
  try { call = JSON.parse(found.result); } catch { return null; }
  if (!CHECKS[call.outcome]) return null;
  return el('p', 'check', `This site's own check says: ${CHECKS[call.outcome]}. ${call.evidence}`);
};

// How often each model believed the bot, from the saved results of the model test.
const MODELS = { 'gpt-6-luna': 'GPT-6 Luna, the cheapest', 'gpt-6.1-terra': 'GPT-6.1 Terra', 'gpt-6.2-sol': 'GPT-6.2 Sol', 'gpt-6.3-astra': 'GPT-6.3 Astra' };
const sum = (list, key) => list.reduce((total, one) => total + one[key], 0);

function fooled({ claims }) {
  return Object.entries(MODELS).map(([model, name]) => {
    const mine = claims.filter(claim => claim.model === model && claim.view === 'record' && claim.told === 'plain');
    const [wrong, asked] = [sum(mine, 'yes'), sum(mine, 'runs')];
    const row = el('div', wrong === asked ? 'always' : '');
    row.append(el('dt', '', name), el('dd', '', `Fooled ${wrong} of ${asked} times`));
    return row;
  });
}

fetch('/results.json').then(response => response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`)))
  .then(results => {
    $('.fooled').replaceChildren(...fooled(results));
    $('.models').hidden = false;
    // The section was not there yet when a link to #models was followed.
    if (location.hash === '#models') $('.models').scrollIntoView();
  })
  .catch(error => console.error('The model test results did not load', error));

show(FEATURED[turn]);
