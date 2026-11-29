#!/usr/bin/env node
// Mock model server for the Sideboard editor tests. It speaks the Ollama chat shape
// (POST /api/chat, answer at message.content) and answers however it is told to. No real model is
// ever called. Synthetic only. It records every request it gets, so a test can assert what left
// the process.
//
//   node sideboard/test/mock-model.mjs --port <n> [--mode <name>]     (--port 0 picks a free port)
//   node sideboard/test/mock-model.mjs --list                          (print the mode names)
//
// Binds 127.0.0.1 and prints a line containing "ready" once listening: the line names the URL.
//   POST /api/chat          the chat call. The answer follows the current mode.
//   POST /__mock/mode       body {"mode": "<name>"} changes the mode, answers {"mode": ...}
//   GET  /__mock/requests   {"mode", "count", "requests": [...]} what was received, oldest first
//   POST /__mock/reset      forgets the recorded requests
// Each recorded request is { time, method, path, authorization, body } where body is the parsed
// JSON (or the raw text when it was not JSON). `authorization` is the raw header, so a test can
// check that the key arrived and that it went nowhere else.
//
// Modes (what the answer is):
//   pick          a valid pick of the first candidate sent
//   nothing       a valid answer that picks nothing, with one near miss
//   fence         a sentence, then the pick in a ```json code fence, then another sentence
//   retry         the first call of a conversation is not JSON, the retry is a valid pick
//   always_invalid every call is not JSON
//   unknown_id    a pick with an id that was not sent
//   long_text     a pick whose text is 70 characters
//   url_text      a pick whose text holds a URL
//   dash_text     a pick whose text holds an em dash and an en dash
//   repeat_shown  a pick whose text equals the first line the board already shows
//   error500      HTTP 500 with a small JSON body
//   hang          never answers
//   echo_key      HTTP 500 whose body quotes the Authorization header back, key included
//   empty         HTTP 200 with a body that has no message.content

import http from 'node:http';
import { fileURLToPath } from 'node:url';

export const MODES = [
  'pick', 'nothing', 'fence', 'retry', 'always_invalid', 'unknown_id', 'long_text',
  'url_text', 'dash_text', 'repeat_shown', 'error500', 'hang', 'echo_key', 'empty',
];

/** What the user message of a chat call holds: { context, candidates, interests, policy }. */
function sentInput(body) {
  try {
    const user = [...(body.messages || [])].reverse().find(m => m.role === 'user' && m.content.trim().startsWith('{'));
    // The retry message is plain text: the input is the first user message.
    const first = (body.messages || []).find(m => m.role === 'user');
    return JSON.parse((first || user).content);
  } catch {
    return { context: {}, candidates: [], interests: '', policy: '' };
  }
}

const reply = content => ({ model: 'mock', created_at: new Date(0).toISOString(), message: { role: 'assistant', content }, done: true });

function validPick(input, text = 'Take an umbrella today', id = null) {
  const first = input.candidates?.[0]?.id ?? 'weather:now';
  return { pick: { id: id ?? first, text, minutes: 60 }, near: [], why: 'Worth a line right now' };
}

/** Start a mock model. Resolves with { url, port, requests, setMode, close }. */
export function startMockModel({ port = 0, mode = 'pick' } = {}) {
  let current = mode;
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const path = new URL(req.url, 'http://mock').pathname;
      const json = (status, body) => {
        const text = JSON.stringify(body);
        res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) });
        res.end(text);
      };
      if (path === '/__mock/requests') return json(200, { mode: current, count: requests.length, requests });
      if (path === '/__mock/reset') { requests.length = 0; return json(200, { count: 0 }); }
      if (path === '/__mock/mode') {
        let want = {};
        try { want = JSON.parse(raw || '{}'); } catch { /* keep the mode */ }
        if (MODES.includes(want.mode)) current = want.mode;
        return json(200, { mode: current });
      }
      let body = raw;
      try { body = JSON.parse(raw); } catch { /* keep the raw text */ }
      requests.push({
        time: new Date().toISOString(), method: req.method, path,
        authorization: req.headers.authorization ?? null, body,
      });
      if (req.method !== 'POST' || path !== '/api/chat') return json(404, { error: 'mock-model: POST /api/chat only' });

      const input = sentInput(body);
      const turns = Array.isArray(body?.messages) ? body.messages.length : 0;
      const say = obj => json(200, reply(JSON.stringify(obj)));
      switch (current) {
        case 'pick': return say(validPick(input));
        case 'nothing':
          return say({ pick: null, near: input.candidates?.length ? [{ id: input.candidates[0].id, why: 'Not important enough' }] : [], why: 'Nothing stands out' });
        case 'fence':
          return json(200, reply(`Sure, here is my answer:\n\`\`\`json\n${JSON.stringify(validPick(input))}\n\`\`\`\nHope that helps.`));
        case 'retry':
          return turns <= 2 ? json(200, reply('I think the umbrella note is best, but I forgot the format.')) : say(validPick(input));
        case 'always_invalid': return json(200, reply('No JSON here, only words.'));
        case 'unknown_id': return say(validPick(input, 'Take an umbrella today', 'weather:not_sent'));
        case 'long_text': return say(validPick(input, 'x'.repeat(70)));
        case 'url_text': return say(validPick(input, 'Read https://example.test/story now'));
        case 'dash_text': return say(validPick(input, 'Rain at 3 \u2014 bring a coat \u2013 now'));
        case 'repeat_shown': return say(validPick(input, input.context?.already_shown?.[0] ?? 'Nothing shown'));
        case 'error500': return json(500, { error: 'mock-model: internal error' });
        case 'hang': return undefined; // no answer: the client's timeout ends it
        case 'echo_key':
          return json(500, { error: `mock-model: bad credentials, got "${req.headers.authorization ?? ''}"` });
        case 'empty': return json(200, { model: 'mock', done: true });
        default: return json(500, { error: `mock-model: unknown mode ${current}` });
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const actual = server.address().port;
      resolve({
        url: `http://127.0.0.1:${actual}/api/chat`,
        port: actual,
        requests,
        setMode: m => { current = m; },
        close: () => new Promise(done => { server.closeAllConnections?.(); server.close(() => done()); }),
      });
    });
  });
}

// Run as a program.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = name => { const i = args.indexOf(`--${name}`); return i < 0 ? null : args[i + 1] ?? ''; };
  if (args.includes('--list')) { console.log(MODES.join('\n')); process.exit(0); }
  const portArg = opt('port');
  if (portArg === null || !/^\d+$/.test(portArg)) { console.error('mock-model: --port <n> is required (0 picks a free port)'); process.exit(2); }
  const mode = opt('mode') ?? 'pick';
  if (!MODES.includes(mode)) { console.error(`mock-model: unknown mode "${mode}". Known: ${MODES.join(', ')}`); process.exit(2); }
  const m = await startMockModel({ port: Number(portArg), mode });
  console.log(`mock-model ready: mode=${mode} ${m.url}`);
  const stop = () => { m.close().then(() => process.exit(0)); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
