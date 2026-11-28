#!/usr/bin/env node
// Parity between Sideboard 1.1.0 (legacy/server.js) and the v2 build.
//
//   node sideboard/test/parity.mjs               legacy vs sideboard/build/index.js
//   node sideboard/test/parity.mjs --self-test   legacy vs a second legacy (proves the compare path)
//   options: --only <baseline|parity-rich>  --at <morning|evening|night>  --timeout <ms>
//
// For three frozen instants and two runs (baseline with fixtures/config.json,
// parity-rich with fixtures/config-rich.json) this starts the mock Home Assistant,
// then both servers against it with the same config and the same SIDEBOARD_NOW, and
// polls both /api/viewmodel until the 1.x keys are deep-equal. Exit 0 only when all
// six comparisons pass. Exit 2 when the build is missing. Every process it starts is
// stopped (SIGTERM, then SIGKILL), including on failure and Ctrl-C.
// A comparison also fails when a compared key is missing (undefined) on either side, and
// when the mock saw a bad request (a service call without return_response). Every child
// runs with TZ=UTC, so code that wrongly used the machine's zone would show as a difference.
// Only 127.0.0.1 is used: HA_URL always points at the mock.

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const MOCK = path.join(HERE, 'mock-ha.mjs');
const LEGACY = path.join(ROOT, 'legacy/server.js');
const APP = path.join(ROOT, 'sideboard/build/index.js');

// Everything 1.x emits except generatedAt. Extra v2 keys are ignored.
const KEYS = ['tz', 'haOk', 'locale', 'hour12', 'strings', 'dayparts', 'alerts', 'maxAlerts', 'rail', 'morning', 'evening', 'night'];
const INSTANTS = [
  ['morning', '2026-03-11T13:00:00Z'],
  ['evening', '2026-03-12T00:00:00Z'],
  ['night', '2026-03-12T06:30:00Z'],
];
const RUNS = [
  { name: 'baseline', scenario: 'baseline', config: path.join(HERE, 'fixtures/config.json') },
  { name: 'parity-rich', scenario: 'parity-rich', config: path.join(HERE, 'fixtures/config-rich.json') },
];
// Requests both servers must have made before an agreement counts. Without this,
// two servers that have both only finished their first poll would "agree".
const MUST_HAVE_SEEN = [
  'GET /api/config', 'GET /api/states', 'GET /api/calendars/calendar.test_family',
  'GET /api/calendars/calendar.test_bins', 'POST /api/services/weather/get_forecasts',
  'GET /api/history/period/',
];

const argv = process.argv.slice(2);
const flag = n => argv.includes(`--${n}`);
const value = n => { const i = argv.indexOf(`--${n}`); return i < 0 ? null : argv[i + 1]; };
const SELF_TEST = flag('self-test');
const TIMEOUT = Number(value('timeout')) || 20000;
const onlyRun = value('only');
const onlyAt = value('at');
const sleep = ms => new Promise(r => setTimeout(r, ms));

if (!SELF_TEST && !existsSync(APP)) {
  console.error(`MISSING built app: ${path.relative(ROOT, APP)} (run pnpm build in sideboard/, or use --self-test)`);
  process.exit(2);
}
for (const f of [MOCK, LEGACY]) {
  if (!existsSync(f)) { console.error(`MISSING ${path.relative(ROOT, f)}`); process.exit(2); }
}

// ---------------------------------------------------------------- processes

const children = new Set();

function start(label, args, env) {
  const child = spawn(process.execPath, args, {
    cwd: ROOT, env: { ...process.env, TZ: 'UTC', ...env }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.label = label;
  child.log = '';
  child.stdout.on('data', d => { child.log += d; });
  child.stderr.on('data', d => { child.log += d; });
  children.add(child);
  child.on('exit', () => children.delete(child));
  return child;
}

async function stop(child) {
  if (!child) return;
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGTERM');
    for (let i = 0; i < 20 && child.exitCode === null && child.signalCode === null; i++) await sleep(100);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
  children.delete(child);
}

function killAllNow() {
  for (const c of children) { try { c.kill('SIGKILL'); } catch { /* already gone */ } }
}
process.on('exit', killAllNow);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => { killAllNow(); process.exit(sig === 'SIGINT' ? 130 : 143); });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

// --------------------------------------------------------------------- diff

const show = v => { const t = JSON.stringify(v); return t === undefined ? 'undefined' : t.length > 200 ? t.slice(0, 200) + '...' : t; };

/** Every differing leaf as { path, a, b }. */
function diffLeaves(a, b, at = '') {
  const isObj = v => v !== null && typeof v === 'object';
  if (isObj(a) && isObj(b) && Array.isArray(a) === Array.isArray(b)) {
    const keys = Array.isArray(a)
      ? [...Array(Math.max(a.length, b.length)).keys()]
      : [...new Set([...Object.keys(a), ...Object.keys(b)])];
    return keys.flatMap(k => diffLeaves(a?.[k], b?.[k], Array.isArray(a) ? `${at}[${k}]` : at ? `${at}.${k}` : k));
  }
  return Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b) ? [] : [{ path: at, a, b }];
}

/** The compared keys that are undefined in a viewmodel. A key missing on both sides would
 *  otherwise compare equal. */
const missingKeys = vm => KEYS.filter(k => vm?.[k] === undefined);

const pick = vm => Object.fromEntries(KEYS.map(k => [k, vm?.[k]]));

// --------------------------------------------------------------- comparison

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
  if (res.status !== 200) return { status: res.status, body: null };
  try { return { status: 200, body: await res.json() }; } catch { return { status: 200, body: null, notJson: true }; }
}

async function compare(run, instantName, nowIso, secondIsLegacy) {
  const [haPort, aPort, bPort] = [await freePort(), await freePort(), await freePort()];
  const tag = `${instantName}/${run.name}`;
  const procs = [];
  const finish = async (res) => { for (const p of procs.reverse()) await stop(p); return { tag, ...res }; };
  try {
    const mock = start('mock-ha', [MOCK, '--scenario', run.scenario, '--port', String(haPort)], { SIDEBOARD_NOW: nowIso });
    procs.push(mock);
    for (let i = 0; i < 100 && !/ready/i.test(mock.log); i++) {
      if (mock.exitCode !== null) return finish({ ok: false, message: `mock-ha exited ${mock.exitCode}:\n${mock.log.slice(-800)}` });
      await sleep(100);
    }
    if (!/ready/i.test(mock.log)) return finish({ ok: false, message: `mock-ha never printed "ready":\n${mock.log.slice(-800)}` });

    const env = port => ({
      PORT: String(port),
      HOST: '127.0.0.1',
      HA_URL: `http://127.0.0.1:${haPort}`,
      HA_LL_ACCESS_TOKEN: 'test-token',
      SUPERVISOR_TOKEN: '',
      HASSIO_TOKEN: '',
      APP_TOKEN: '',
      SIDEBOARD_CONFIG: run.config,
      SIDEBOARD_NOW: nowIso,
    });
    const legacy = start('legacy', [LEGACY], env(aPort));
    const other = secondIsLegacy ? start('legacy-2', [LEGACY], env(bPort)) : start('v2', [APP], env(bPort));
    procs.push(legacy, other);
    const sides = [[legacy, aPort, 'legacy'], [other, bPort, secondIsLegacy ? 'legacy-2' : 'v2']];

    const deadline = Date.now() + TIMEOUT;
    let last = null;          // last [vmA, vmB] pair
    let stableSince = 0;
    let seen404Since = null;
    let note = '';
    while (Date.now() < deadline) {
      for (const [proc, , name] of sides) {
        if (proc.exitCode !== null) return finish({ ok: false, message: `${name} exited with code ${proc.exitCode}:\n${proc.log.slice(-1200)}` });
      }
      const got = await Promise.all(sides.map(([, port]) => getJson(`http://127.0.0.1:${port}/api/viewmodel`).catch(e => ({ status: 0, error: String(e.message || e) }))));
      const [a, b] = got;
      if (b.status === 404 && a.status === 200) {
        seen404Since ??= Date.now();
        if (Date.now() - seen404Since > 5000) {
          return finish({ ok: false, fatal: true, message: `${sides[1][2]} answers 404 for GET /api/viewmodel: the endpoint is not implemented in this build. Legacy is serving it fine.` });
        }
      } else seen404Since = null;
      note = got.map((g, i) => `${sides[i][2]}: ${g.status === 200 ? (g.body ? 'ok' : 'unreadable body') : g.error ? g.error : 'HTTP ' + g.status}`).join(', ');

      if (a.body && b.body) {
        last = [a.body, b.body];
        const absent = missingKeys(a.body).length > 0 || missingKeys(b.body).length > 0;
        const equal = !absent && diffLeaves(pick(a.body), pick(b.body)).length === 0 && a.body.haOk === true && b.body.haOk === true;
        if (equal) {
          const seen = await getJson(`http://127.0.0.1:${haPort}/__mock/requests`).then(r => r.body).catch(() => null);
          const counts = seen?.counts || {};
          const total = prefix => Object.entries(counts).filter(([k]) => k.startsWith(prefix)).reduce((n, [, v]) => n + v, 0);
          const missing = MUST_HAVE_SEEN.filter(p => total(p) < 2);
          if (!missing.length) {
            stableSince ||= Date.now();
            if (Date.now() - stableSince >= 1500) {
              if (seen.unknown.length || seen.unauthorized || seen.bad?.length) {
                return finish({ ok: false, message: `viewmodels agree but the mock saw unknown paths: ${JSON.stringify(seen.unknown)} (unauthorized: ${seen.unauthorized}), bad requests: ${JSON.stringify(seen.bad ?? [])}` });
              }
              return finish({ ok: true, message: `${Object.keys(counts).length} request paths, 0 unknown` });
            }
          } else { stableSince = 0; note = `waiting for both servers to request: ${missing.join(', ')}`; }
        } else stableSince = 0;
      }
      await sleep(400);
    }

    // Timed out: say why, with every differing leaf.
    let message = `no agreement within ${TIMEOUT / 1000}s (${note})`;
    if (last) {
      const leaves = diffLeaves(pick(last[0]), pick(last[1]));
      const absent = [0, 1].map(i => [sides[i][2], missingKeys(last[i])]).filter(([, ks]) => ks.length);
      if (absent.length) message += '\n  missing key(s), compared as failures: ' + absent.map(([n, ks]) => `${n} has no ${ks.join(', ')}`).join('; ');
      message += leaves.length
        ? `\n  ${leaves.length} differing leaf(s):\n` + leaves.map(l => `    ${l.path}\n      ${sides[0][2]}: ${show(l.a)}\n      ${sides[1][2]}: ${show(l.b)}`).join('\n')
        : absent.length ? '' : '\n  viewmodels equal at the end, but the request check did not settle (see note above)';
    } else {
      message += `\n  ${sides[1][2]} log tail:\n${sides[1][0].log.slice(-600)}`;
    }
    return finish({ ok: false, message });
  } catch (err) {
    return finish({ ok: false, message: `harness error: ${err.stack || err}` });
  }
}

// --------------------------------------------------------------------- main

const side = SELF_TEST ? 'legacy vs legacy (self-test)' : 'legacy vs v2';
console.log(`parity: ${side}`);
let passed = 0, ran = 0, aborted = null;
for (const [instantName, nowIso] of INSTANTS) {
  if (onlyAt && onlyAt !== instantName) continue;
  for (const run of RUNS) {
    if (onlyRun && onlyRun !== run.name) continue;
    if (aborted) break;
    ran++;
    const t0 = Date.now();
    const r = await compare(run, instantName, nowIso, SELF_TEST);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    if (r.ok) { passed++; console.log(`PASS  ${r.tag}  (${secs}s, ${r.message})`); }
    else {
      console.log(`FAIL  ${r.tag}  (${secs}s)\n  ${r.message.split('\n').join('\n  ')}`);
      if (r.fatal) aborted = r.message;
    }
  }
}
if (ran === 0) { console.error('parity: no comparison matched --only/--at'); process.exit(2); }
const skipped = aborted ? ` (stopped early: ${ran} of ${INSTANTS.length * RUNS.length} comparisons run, the rest would fail the same way)` : '';
console.log(`\nparity: ${passed}/${ran} comparisons passed${skipped}`);
process.exit(passed === ran ? 0 : 1);
