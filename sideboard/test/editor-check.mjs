#!/usr/bin/env node
// End to end check of the editor against the mock Home Assistant, the mock model and the BUILT app.
//
//   pnpm -C sideboard build && node sideboard/test/editor-check.mjs
//
// One script: it picks free 127.0.0.1 ports, starts its children (mock Home Assistant, mock model,
// the app) and ends every one of them in a `finally`. It never reaches a real Home Assistant or a real
// model, and it needs no secret: the key it uses is made up and only the mock model sees it.
// The config it gives the app is the fixture config.json plus the editor keys and the address of the
// mock model (a free port, so it cannot be written down in a file). Phases:
//   1 shadow, model picks   a run is logged, layout.notable is null, what was sent holds no entity id,
//                           token, coordinates or Act now candidate, /review shows the run, an unchanged
//                           input is logged as skipped without a second call
//   2 live, model picks     layout.notable is set
//   3 live, model fails     a 500 and an error body that quotes the key: the board still serves,
//                           notable is null, the key is nowhere
//   4 mode off              the mock model receives nothing across many intervals
//   5 shadow, no model      the same, with one log line that says why
// Exit 0 when every check passes, 1 otherwise.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '..');
const APP = path.join(PROJECT, 'build/index.js');
const MOCK_HA = path.join(HERE, 'mock-ha.mjs');
const MOCK_MODEL = path.join(HERE, 'mock-model.mjs');
const FIXTURE = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures/config.json'), 'utf8'));
const NOW = '2026-03-11T19:00:00Z';
const KEY = 'mock-key-7Q2xv9LmN4pR8sT1';
const HA_TOKEN = 'mock-ha-token-Zk3Vb8Xq1Wd5';
const BANNED_PORTS = new Set([8090, 8190, 8191]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? '  ok  ' : '  FAIL'}  ${name}${ok || !detail ? '' : `: ${detail}`}`);
};

async function freePort() {
  for (;;) {
    const port = await new Promise((resolve, reject) => {
      const s = createServer();
      s.on('error', reject);
      s.listen(0, '127.0.0.1', () => {
        const { port: p } = s.address();
        s.close(() => resolve(p));
      });
    });
    if (!BANNED_PORTS.has(port)) return port;
  }
}

const children = [];
function start(name, args, env = {}) {
  const child = spawn(process.execPath, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const proc = { name, child, log: '', exited: false };
  const eat = (d) => { proc.log += d.toString('utf8'); };
  child.stdout.on('data', eat);
  child.stderr.on('data', eat);
  child.on('exit', () => { proc.exited = true; });
  children.push(proc);
  return proc;
}
async function stop(proc) {
  if (proc.exited) return;
  proc.child.kill('SIGTERM');
  for (let i = 0; i < 40 && !proc.exited; i++) await sleep(100);
  if (!proc.exited) proc.child.kill('SIGKILL'); // this child only, by its own handle
  for (let i = 0; i < 20 && !proc.exited; i++) await sleep(100);
}
async function waitFor(what, fn, ms = 20000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch { /* keep waiting */ }
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}
const get = async (base, p) => {
  const res = await fetch(base + p);
  return { status: res.status, text: await res.text() };
};
const readLog = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trimEnd().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

async function main() {
  for (const f of [APP, MOCK_HA, MOCK_MODEL]) if (!fs.existsSync(f)) { console.error(`missing ${f} (run pnpm build)`); process.exit(2); }
  const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'editor-check-'));
  try {
    const haPort = await freePort();
    const modelPort = await freePort();
    const ha = start('mock-ha', [MOCK_HA, '--scenario', 'editor-feeds', '--port', String(haPort)], { SIDEBOARD_NOW: NOW });
    const model = start('mock-model', [MOCK_MODEL, '--port', String(modelPort), '--mode', 'pick']);
    await waitFor('mock Home Assistant', () => /ready/.test(ha.log));
    await waitFor('mock model', () => /ready/.test(model.log));
    const modelBase = `http://127.0.0.1:${modelPort}`;
    const setMode = (m) => fetch(`${modelBase}/__mock/mode`, { method: 'POST', body: JSON.stringify({ mode: m }) });
    const modelSaw = async () => (await (await fetch(`${modelBase}/__mock/requests`)).json());
    const resetModel = () => fetch(`${modelBase}/__mock/reset`, { method: 'POST' });

    /** Run the built app for one phase and hand it to `body`. */
    async function phase(label, editor, body, extraEnv = {}) {
      console.log(`\n== ${label}`);
      const dir = path.join(tmp, label.replace(/\W+/g, '-'));
      fs.mkdirSync(dir, { recursive: true });
      const cfg = {
        ...FIXTURE,
        haUrl: `http://127.0.0.1:${haPort}`,
        entities: { ...FIXTURE.entities, nwsAlertEntity: 'sensor.test_nws_alerts' },
        newsFeeds: ['event.test_headlines', 'sensor.test_news_titles'],
        editorUrl: `${modelBase}/api/chat`,
        editorApiKey: KEY,
        ...editor
      };
      const cfgFile = path.join(dir, 'config.json');
      fs.writeFileSync(cfgFile, JSON.stringify(cfg));
      const port = await freePort();
      const env = {
        PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', TZ: 'UTC',
        HA_URL: `http://127.0.0.1:${haPort}`, HA_LL_ACCESS_TOKEN: HA_TOKEN,
        SIDEBOARD_CONFIG: cfgFile, SIDEBOARD_NOW: NOW,
        SIDEBOARD_CONFIG_DIR: path.join(dir, 'config'), SIDEBOARD_DATA_DIR: path.join(dir, 'data'),
        SIDEBOARD_EDITOR_FIRST_MS: '600', SIDEBOARD_EDITOR_INTERVAL_MS: '1200', SIDEBOARD_EDITOR_TIMEOUT_MS: '4000',
        ...extraEnv
      };
      delete env.SUPERVISOR_TOKEN; delete env.HASSIO_TOKEN; delete env.APP_TOKEN;
      const app = start(`app:${label}`, [APP], env);
      const base = `http://127.0.0.1:${port}`;
      try {
        await waitFor('the app to see Home Assistant', async () => {
          const r = await get(base, '/api/viewmodel');
          return r.status === 200 && JSON.parse(r.text).haOk === true;
        });
        await body({ base, dir, app, editions: path.join(dir, 'data/editions.jsonl') });
      } finally {
        await stop(app);
      }
      const secrets = [KEY, HA_TOKEN].filter((s) => app.log.includes(s));
      check(`${label}: the app log holds neither the model key nor the token`, secrets.length === 0, `${secrets.length} hit(s)`);
      return app;
    }

    // ------------------------------------------------------------------ phase 1: shadow
    let appLog1 = '';
    const app1 = await phase('shadow', { editorMode: 'shadow', editorModel: 'mock-model:1b' }, async ({ base, editions }) => {
      const first = await waitFor('a run in editions.jsonl', () => readLog(editions).find((r) => !r.skipped));
      check('shadow: a run happened and was logged', first.valid === true && first.mode === 'shadow' && first.model === 'mock-model:1b');
      check('shadow: the run holds candidates of the four kinds, and a pick', new Set(first.candidates.map((c) => c.kind)).size === 4 && first.pick?.text === 'Take an umbrella today', JSON.stringify(first.candidates.map((c) => c.id)));
      const vm = JSON.parse((await get(base, '/api/viewmodel')).text);
      check('shadow: layout.notable is null although a pick was made', vm.layout.notable === null);
      check('shadow: the 1.x keys and layout keys are still there', ['morning', 'evening', 'night', 'ambient', 'tiers', 'screen', 'layout'].every((k) => k in vm) && 'offline' in vm.layout);

      const saw = await modelSaw();
      const req = saw.requests.find((r) => r.method === 'POST');
      check('shadow: the model got one POST /api/chat with the key as a bearer header', saw.count >= 1 && req.path === '/api/chat' && req.authorization === `Bearer ${KEY}`);
      const sent = JSON.stringify(req.body);
      check('shadow: the body is the Ollama chat shape, with no format', req.body.stream === false && req.body.options?.temperature === 0.2 && !('format' in req.body) && req.body.messages.map((m) => m.role).join() === 'system,user');
      const ids = [...new Set([...Object.values(FIXTURE.entities).flat(), 'event.test_headlines', 'sensor.test_news_titles', 'sensor.test_nws_alerts'])].filter((x) => typeof x === 'string' && x.includes('.'));
      const idHits = ids.filter((id) => sent.includes(id));
      check('shadow: what was sent holds no entity id', idHits.length === 0, idHits.join(', '));
      check('shadow: what was sent holds no domain.object pattern at all', !/\b(sensor|binary_sensor|weather|event|calendar|cover|person|sun|todo)\.[a-z0-9_]+/.test(sent));
      check('shadow: what was sent holds no token and no key', !sent.includes(HA_TOKEN) && !sent.includes(KEY));
      check('shadow: what was sent holds no coordinates and no URL', !/39\.5|105\.0|latitude|longitude/.test(sent) && !/https?:|www\./.test(sent));
      const user = JSON.parse(req.body.messages[1].content);
      const actNow = vm.tiers.actNow.map((i) => i.text);
      check('shadow: the Act now line exists on the board (a Wind Warning)', actNow.some((t) => /Wind Warning/.test(t)), JSON.stringify(actNow));
      check('shadow: no candidate holds an Act now line', !user.candidates.some((c) => actNow.some((t) => c.text.includes(t) || /Wind Warning/.test(c.text))));
      check('shadow: the Act now lines are in context.already_shown, as lines not to repeat', actNow.every((t) => user.context.already_shown.includes(t)));
      check('shadow: the advisory that is not an Act now line is a candidate', user.candidates.some((c) => /Frost Advisory/.test(c.text)));
      check('shadow: both feed shapes arrived as headlines, the long one cut and the link removed',
        user.candidates.some((c) => c.text === 'Headline: Test town council approves new library hours') &&
        user.candidates.some((c) => /Test road work closes Main Street/.test(c.text)) &&
        user.candidates.filter((c) => c.kind === 'headline').every((c) => c.text.length <= 'Headline: '.length + 140) &&
        user.candidates.some((c) => c.text === 'Headline: Test story at about the new bus route'));
      check('shadow: the user message holds context, candidates, interests and policy', ['context', 'candidates', 'interests', 'policy'].every((k) => k in user) && user.interests.length > 20 && user.policy.length > 20);

      const review = await get(base, '/review');
      check('shadow: /review answers 200 with the run in its HTML', review.status === 200 && review.text.includes('Take an umbrella today') && review.text.includes('mock-model:1b') && review.text.includes('Asked the model'));
      check('shadow: /review shows the candidates folded in <details>, and the host only', /<details/.test(review.text) && review.text.includes(`127.0.0.1:${modelPort}`) && !review.text.includes('/api/chat'));
      check('shadow: /review says the key is set and never shows it', review.text.includes('Key is set') && !review.text.includes(KEY));
      const es = await get(base, '/review?lang=es');
      check('shadow: /review?lang=es answers 200 in Spanish', es.status === 200 && es.text.includes('Revisión') && !es.text.includes('Last runs'));
      const setupPage = await get(base, '/setup');
      check('shadow: /setup answers 200, lists the feeds, and never shows the key', setupPage.status === 200 && setupPage.text.includes('event.test_headlines') && !setupPage.text.includes(KEY) && !setupPage.text.includes('editor_api_key:') && setupPage.text.includes('Configuration tab'));
      check('shadow: the key is in no page and no viewmodel', !JSON.stringify(vm).includes(KEY) && !(await get(base, '/')).text.includes(KEY));

      // The same input again: logged as skipped, with no second call.
      const skipped = await waitFor('a skipped run', () => readLog(editions).find((r) => r.skipped));
      check('shadow: an unchanged input is logged as skipped: true', skipped.skipReason === 'unchanged' && skipped.valid === true);
      const after = await modelSaw();
      check('shadow: the skipped run made no second call', after.count === 1, `count ${after.count}`);
      appLog1 = fs.readFileSync(editions, 'utf8');
      check('shadow: editions.jsonl does not hold the key', !appLog1.includes(KEY) && !appLog1.includes(HA_TOKEN));
      const files = ['interests.md', 'policy.md'].map((f) => path.join(path.dirname(editions), '..', 'config', f));
      check('shadow: interests.md and policy.md were made, from the templates', files.every((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8').length > 100));
    });
    void app1; void appLog1;

    // ------------------------------------------------------------------ phase 2: live
    await resetModel();
    await setMode('pick');
    await phase('live', { editorMode: 'live', editorModel: 'mock-model:1b' }, async ({ base, editions }) => {
      await waitFor('a run', () => readLog(editions).find((r) => !r.skipped && r.valid));
      const vm = await waitFor('layout.notable', async () => {
        const v = JSON.parse((await get(base, '/api/viewmodel')).text);
        return v.layout.notable ? v : null;
      });
      const n = vm.layout.notable;
      check('live: layout.notable is set from the pick', n.text === 'Take an umbrella today' && n.kind === 'weather' && n.label === 'Worth knowing');
      check('live: until is an ISO time an hour after the run', n.until === '2026-03-11T20:00:00.000Z', n.until);
      check('live: notable holds exactly label, text, kind, until', Object.keys(n).sort().join() === 'kind,label,text,until');
      const page = await get(base, '/');
      check('live: the board page still serves', page.status === 200 && page.text.length > 2000);
      const review = await get(base, '/review');
      check('live: /review shows the mode live and the line', review.status === 200 && /<dd[^>]*>live<\/dd>/.test(review.text) && review.text.includes('Take an umbrella today'), (review.text.match(/<dl[\s\S]{0,300}/) ?? [''])[0]);
    });

    // ------------------------------------------------------------------ phase 3: live, the model fails
    await resetModel();
    await setMode('error500');
    await phase('failing model', { editorMode: 'live', editorModel: 'mock-model:1b' }, async ({ base, editions }) => {
      const bad = await waitFor('an invalid run', () => readLog(editions).find((r) => r.valid === false));
      check('failing model: the 500 is logged as an invalid run', /Model answered 500/.test(bad.error) && bad.pick === null);
      const board = await get(base, '/');
      const vmRes = await get(base, '/api/viewmodel');
      check('failing model: the board still serves', board.status === 200 && board.text.length > 2000 && vmRes.status === 200);
      check('failing model: layout.notable is null', JSON.parse(vmRes.text).layout.notable === null);
      const review = await get(base, '/review');
      check('failing model: /review answers 200 and shows the error', review.status === 200 && review.text.includes('Model answered 500'));

      await setMode('echo_key');
      const echoed = await waitFor('a run with the echoed key', () => readLog(editions).find((r) => /bad credentials/.test(r.error ?? '')));
      const saw = await modelSaw();
      check('failing model: the mock really did quote the key back', saw.requests.some((r) => r.authorization === `Bearer ${KEY}`));
      check('failing model: the error in the log has the key scrubbed', echoed.error.includes('***') && !echoed.error.includes(KEY), echoed.error);
      const file = fs.readFileSync(editions, 'utf8');
      const reviewAfter = await get(base, '/review');
      check('failing model: the key is not in editions.jsonl nor in /review', !file.includes(KEY) && !reviewAfter.text.includes(KEY) && reviewAfter.text.includes('bad credentials'));
      check('failing model: the board is still serving and notable is still null', JSON.parse((await get(base, '/api/viewmodel')).text).layout.notable === null);
    });

    // ------------------------------------------------------------------ phase 4: mode off
    await resetModel();
    await setMode('pick');
    await phase('mode off', { editorMode: 'off', editorModel: 'mock-model:1b' }, async ({ base, dir }) => {
      // Six 1.2 s intervals stand in for the two minutes: with the mode off no timer starts at all.
      await sleep(8000);
      const saw = await modelSaw();
      check('mode off: the mock model received nothing across 8 s (a 600 ms first delay, then 1.2 s intervals: six intervals that would have run)', saw.count === 0, `count ${saw.count}`);
      const vm = JSON.parse((await get(base, '/api/viewmodel')).text);
      check('mode off: layout.notable is null and /review says off', vm.layout.notable === null && /<dd[^>]*>off<\/dd>/.test((await get(base, '/review')).text));
      check('mode off: nothing was written', !fs.existsSync(path.join(dir, 'data', 'editions.jsonl')) && !fs.existsSync(path.join(dir, 'config', 'interests.md')));
    });

    // ------------------------------------------------------------------ phase 5: on, but no model name
    await resetModel();
    const app5 = await phase('no model name', { editorMode: 'shadow', editorModel: '' }, async ({ base, dir }) => {
      await sleep(4000);
      check('no model name: the mock model received nothing', (await modelSaw()).count === 0);
      check('no model name: /review says why', (await get(base, '/review')).text.includes('no model name'));
      check('no model name: nothing was written', !fs.existsSync(path.join(dir, 'data', 'editions.jsonl')));
    });
    const whyLines = app5.log.split('\n').filter((l) => /editor_model is empty/.test(l));
    check('no model name: one log line says why', whyLines.length === 1, `${whyLines.length} line(s)`);
  } finally {
    for (const proc of children.reverse()) await stop(proc);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

let code = 0;
try {
  await main();
} catch (err) {
  console.error(`editor-check: ${err.message}`);
  code = 1;
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
if (failed.length) code = 1;
for (const f of failed) console.log(`  FAILED: ${f.name}${f.detail ? `: ${f.detail}` : ''}`);
process.exit(code);
