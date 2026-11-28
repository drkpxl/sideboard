#!/usr/bin/env node
// Black-box contract check for Sideboard 2.
//
// For each scenario in scripts/expectations.json:
//   1. start the mock Home Assistant:  node sideboard/test/mock-ha.mjs --scenario <name> --port <p>
//      (it must print a line containing "ready" once it is listening)
//   2. start the built app:            node sideboard/build/index.js
//      with PORT, HOST, HA_URL, HA_LL_ACCESS_TOKEN, SIDEBOARD_CONFIG, SIDEBOARD_NOW
//   3. GET /api/viewmodel until it answers 200 with haOk true
//   4. apply the checks
//
// This file and expectations.json are the contract. Workers do not edit them.
// Usage: node scripts/scenario-check.mjs [scenario-name ...]

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOCK = path.join(ROOT, 'sideboard/test/mock-ha.mjs');
const APP = path.join(ROOT, 'sideboard/build/index.js');
const spec = JSON.parse(readFileSync(path.join(ROOT, 'scripts/expectations.json'), 'utf8'));
const only = process.argv.slice(2);

for (const [label, file] of [['mock Home Assistant', MOCK], ['built app (run pnpm build)', APP]]) {
  if (!existsSync(file)) {
    console.error(`MISSING ${label}: ${path.relative(ROOT, file)}`);
    process.exit(2);
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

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

function dig(obj, p) {
  if (!p) return obj;
  return p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

// A string that starts with "~" means "contains, ignoring case".
function matches(item, want) {
  return Object.entries(want).every(([k, v]) => {
    const got = item?.[k];
    if (typeof v === 'string' && v.startsWith('~')) {
      return typeof got === 'string' && got.toLowerCase().includes(v.slice(1).toLowerCase());
    }
    return got === v;
  });
}

function check(vm, a) {
  const got = dig(vm, a.path);
  const show = v => JSON.stringify(v)?.slice(0, 400);
  switch (a.op) {
    case 'eq':
      return got === a.value ? null : `expected ${show(a.value)}, got ${show(got)}`;
    case 'len':
      return Array.isArray(got) && got.length === a.value ? null : `expected an array of length ${a.value}, got ${show(got)}`;
    case 'hasKeys': {
      const missing = a.value.filter(k => !(got && typeof got === 'object' && k in got));
      return missing.length ? `missing keys: ${missing.join(', ')}` : null;
    }
    case 'some':
      return Array.isArray(got) && got.some(i => matches(i, a.value)) ? null : `no item matching ${show(a.value)} in ${show(got)}`;
    case 'noneKind':
      return Array.isArray(got) && !got.some(i => a.value.includes(i?.kind)) ? null : `expected none of kinds [${a.value.join(', ')}], got ${show(got)}`;
    default:
      return `unknown op ${a.op}`;
  }
}

// Children are killed if this script is interrupted or killed, not only in the finally block.
const children = new Set();
function killAllNow() {
  for (const c of children) {
    try { c.kill('SIGKILL'); } catch { /* already gone */ }
  }
}
process.on('exit', killAllNow);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => { killAllNow(); process.exit(130); });
}

function start(cmd, args, env) {
  // TZ is UTC on purpose: the fixture house is in America/Denver, so code that used the
  // machine's zone instead of the Home Assistant zone fails here, wherever this runs.
  const child = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, TZ: 'UTC', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  child.on('exit', () => children.delete(child));
  child.log = '';
  child.stdout.on('data', d => { child.log += d; });
  child.stderr.on('data', d => { child.log += d; });
  return child;
}

async function stop(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  for (let i = 0; i < 20 && child.exitCode === null; i++) await sleep(100);
  if (child.exitCode === null) child.kill('SIGKILL');
}

async function waitFor(fn, ms, what, child) {
  const end = Date.now() + ms;
  let last = '';
  while (Date.now() < end) {
    if (child && child.exitCode !== null) throw new Error(`${what}: process exited with code ${child.exitCode}\n${child.log.slice(-1500)}`);
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) { last = String(e.message || e); }
    await sleep(250);
  }
  throw new Error(`${what}: timed out after ${ms / 1000}s ${last}\n${child ? child.log.slice(-1500) : ''}`);
}

async function runScenario(sc) {
  const now = sc.now || spec.defaults.now;
  const haPort = await freePort();
  const appPort = await freePort();
  let mock, app;
  try {
    mock = start('node', [MOCK, '--scenario', sc.name, '--port', String(haPort)], { SIDEBOARD_NOW: now });
    await waitFor(() => /ready/i.test(mock.log), 10000, 'mock-ha did not print "ready"', mock);
    app = start('node', [APP], {
      PORT: String(appPort),
      HOST: '127.0.0.1',
      HA_URL: `http://127.0.0.1:${haPort}`,
      HA_LL_ACCESS_TOKEN: 'test-token',
      SIDEBOARD_CONFIG: path.join(ROOT, spec.defaults.config),
      SIDEBOARD_NOW: now,
      SUPERVISOR_TOKEN: '',
      HASSIO_TOKEN: '',
    });
    const vm = await waitFor(async () => {
      const r = await fetch(`http://127.0.0.1:${appPort}/api/viewmodel`);
      if (r.status !== 200) return null;
      const j = await r.json();
      return j && j.haOk ? j : null;
    }, 30000, 'app never served /api/viewmodel with haOk true', app);
    return sc.expect.map(a => ({ a, err: check(vm, a) }));
  } finally {
    await stop(app);
    await stop(mock);
  }
}

let failed = 0;
let ran = 0;
for (const sc of spec.scenarios) {
  if (only.length && !only.includes(sc.name)) continue;
  ran++;
  try {
    const results = await runScenario(sc);
    const bad = results.filter(r => r.err);
    if (bad.length === 0) {
      console.log(`PASS  ${sc.name}  (${results.length} checks)`);
    } else {
      failed++;
      console.log(`FAIL  ${sc.name}`);
      for (const { a, err } of bad) console.log(`        ${a.path || '(root)'} ${a.op}: ${err}`);
    }
  } catch (e) {
    failed++;
    console.log(`FAIL  ${sc.name}\n        ${String(e.message || e).split('\n').join('\n        ')}`);
  }
}

if (ran === 0) {
  console.error(`No scenario matched: ${only.join(', ')}`);
  process.exit(2);
}
console.log(`\n${ran - failed}/${ran} scenarios passed`);
process.exit(failed ? 1 : 0);
