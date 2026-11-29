#!/usr/bin/env node
// /review and /setup through a real browser at 390x844 and 1280x800, against the BUILT app, the mock
// Home Assistant and the mock model (all on free 127.0.0.1 ports, all ended in a `finally`).
//
//   pnpm -C sideboard build && node sideboard/test/editor-pages.mjs [--out <dir>]
//
// For each page, width and language it checks: status 200, no horizontal overflow (the document and the
// page's own box), no console error and no page error. For Spanish it checks that no string of the
// English word tables that has its own Spanish version is left on the page. It saves a full page
// screenshot of /review at each width into <out> (default <repo>/notes/editor-shots).
// Before it starts the app it writes 46 synthetic runs into the log, some with long unbroken words,
// so /review has the worst case to lay out. Exit 0 when every check passes, 1 otherwise.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { WORDS as REVIEW_WORDS } from '../src/routes/review/words.ts';
import { WORDS as SETUP_WORDS } from '../src/routes/setup/words.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '..');
const ROOT = path.resolve(PROJECT, '..');
const APP = path.join(PROJECT, 'build/index.js');
const FIXTURE = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures/config.json'), 'utf8'));
const NOW = '2026-03-11T19:00:00Z';
const KEY = 'mock-key-pages-4Hk9Lm2Qr7';
const args = process.argv.slice(2);
const OUT = path.resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : path.join(ROOT, 'notes/editor-shots'));
const BANNED = new Set([8090, 8190, 8191]);
const SIZES = [{ name: '390', width: 390, height: 844 }, { name: '1280', width: 1280, height: 800 }];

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
      s.listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => resolve(p)); });
    });
    if (!BANNED.has(port)) return port;
  }
}
const children = [];
function start(name, argv, env = {}) {
  const child = spawn(process.execPath, argv, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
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
  if (!proc.exited) proc.child.kill('SIGKILL');
}
async function waitFor(what, fn, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch { /* keep waiting */ }
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** The strings of a word table that differ between the languages, flattened. */
function flat(o, p = '') {
  return typeof o === 'string' ? [[p, o]] : Object.entries(o).flatMap(([k, v]) => flat(v, `${p}.${k}`));
}
function englishOnly(tables) {
  const out = [];
  for (const { en, es } of tables) {
    const esMap = new Map(flat(es));
    for (const [k, v] of flat(en)) if (esMap.get(k) !== v && v.length >= 15) out.push(v); // shorter words also sit inside ids and data
  }
  return out;
}

function seedLog(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const long = 'Unbroken'.repeat(30);
  const lines = [];
  for (let i = 0; i < 46; i++) {
    const t = new Date(Date.UTC(2026, 2, 11, 10, 0, 0) + i * 900_000).toISOString();
    const cands = [
      { id: 'weather:now', kind: 'weather', text: `Right now outside: sunny, 57\u00b0F.` },
      { id: `headline:${i.toString(16).padStart(8, '0')}`, kind: 'headline', text: `Headline: ${long} ${i}` },
      { id: 'calendar:today:abcd1234', kind: 'calendar', text: 'Today at 3:30 PM: Dentist appointment with a very long name that keeps going and going' }
    ];
    const base = { time: t, mode: 'shadow', model: 'mock-model:1b', skipped: false, ms: 180 + i, candidates: cands, pick: null, near: [], why: '', valid: true };
    if (i % 5 === 0) lines.push({ ...base, skipped: true, skipReason: 'unchanged', ms: 2 });
    else if (i % 7 === 0) lines.push({ ...base, valid: false, error: `Invalid answer after one retry: "pick.text" is 70 characters: at most 60. ${long}` });
    else if (i % 3 === 0) {
      lines.push({
        ...base,
        pick: { id: 'weather:now', text: 'Take an umbrella today, rain from 4pm', minutes: 90, kind: 'weather', until: '2026-03-11T20:30:00.000Z' },
        near: [{ id: cands[1].id, why: `Not about us: ${long}` }, { id: cands[2].id, why: 'Already on the calendar' }],
        why: 'Rain changes the school run this afternoon'
      });
    } else lines.push({ ...base, near: [{ id: 'weather:now', why: 'Dull today' }], why: 'Nothing stands out' });
  }
  fs.writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
}

async function main() {
  if (!fs.existsSync(APP)) { console.error('missing build/index.js (run pnpm build)'); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'editor-pages-'));
  let browser;
  try {
    const haPort = await freePort();
    const modelPort = await freePort();
    const ha = start('mock-ha', [path.join(HERE, 'mock-ha.mjs'), '--scenario', 'editor-feeds', '--port', String(haPort)], { SIDEBOARD_NOW: NOW });
    const model = start('mock-model', [path.join(HERE, 'mock-model.mjs'), '--port', String(modelPort), '--mode', 'pick']);
    await waitFor('mock Home Assistant', () => /ready/.test(ha.log));
    await waitFor('mock model', () => /ready/.test(model.log));

    const cfgFile = path.join(tmp, 'config.json');
    fs.writeFileSync(cfgFile, JSON.stringify({
      ...FIXTURE,
      haUrl: `http://127.0.0.1:${haPort}`,
      entities: { ...FIXTURE.entities, nwsAlertEntity: 'sensor.test_nws_alerts' },
      newsFeeds: ['event.test_headlines', 'sensor.test_news_titles'],
      editorMode: 'shadow', editorModel: 'mock-model:1b', editorApiKey: KEY, editorUrl: `http://127.0.0.1:${modelPort}/api/chat`
    }));
    seedLog(path.join(tmp, 'data/editions.jsonl'));
    const port = await freePort();
    const app = start('app', [APP], {
      PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', TZ: 'UTC',
      HA_URL: `http://127.0.0.1:${haPort}`, HA_LL_ACCESS_TOKEN: 'mock-ha-token-pages-1234',
      SIDEBOARD_CONFIG: cfgFile, SIDEBOARD_NOW: NOW,
      SIDEBOARD_CONFIG_DIR: path.join(tmp, 'config'), SIDEBOARD_DATA_DIR: path.join(tmp, 'data'),
      SIDEBOARD_EDITOR_FIRST_MS: '500', SIDEBOARD_EDITOR_INTERVAL_MS: '60000'
    });
    const base = `http://127.0.0.1:${port}`;
    await waitFor('the app', async () => JSON.parse(await (await fetch(`${base}/api/viewmodel`)).text()).haOk === true);
    await waitFor('the first run', () => fs.readFileSync(path.join(tmp, 'data/editions.jsonl'), 'utf8').trimEnd().split('\n').length >= 47);

    browser = await chromium.launch();
    const english = englishOnly([REVIEW_WORDS, SETUP_WORDS]);
    for (const page of ['/review', '/setup']) {
      for (const lang of ['en', 'es']) {
        for (const size of SIZES) {
          const label = `${page}?lang=${lang} at ${size.width}x${size.height}`;
          const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1 });
          const tab = await ctx.newPage();
          const problems = [];
          tab.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
          tab.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
          const res = await tab.goto(`${base}${page}?lang=${lang}`, { waitUntil: 'networkidle' });
          await sleep(300);
          check(`${label}: status 200`, res?.status() === 200, String(res?.status()));
          const m = await tab.evaluate(() => {
            const root = document.querySelector('main');
            return {
              docW: document.documentElement.scrollWidth, winW: window.innerWidth,
              bodyW: document.body.scrollWidth,
              mainW: root ? root.scrollWidth : 0, mainC: root ? root.clientWidth : 0,
              text: root ? root.innerText : '', lang: root?.getAttribute('lang'),
              wide: [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.tagName + '.' + e.className).slice(0, 5)
            };
          });
          check(`${label}: no horizontal overflow`, m.docW <= m.winW && m.bodyW <= m.winW && m.mainW <= m.mainC && m.wide.length === 0, JSON.stringify(m));
          check(`${label}: no console error and no page error`, problems.length === 0, problems.join(' | '));
          check(`${label}: has text and the right lang`, m.text.length > 200 && m.lang === lang, `${m.text.length} ${m.lang}`);
          if (lang === 'es') {
            const left = english.filter((s) => m.text.includes(s));
            check(`${label}: no English left from its own word tables`, left.length === 0, left.slice(0, 3).join(' | '));
          }
          if (page === '/review' && lang === 'en') {
            const file = path.join(OUT, `review-${size.name}.png`);
            await tab.screenshot({ path: file, fullPage: true });
            check(`${label}: screenshot saved`, fs.statSync(file).size > 5000, file);
            const rows = await tab.evaluate(() => document.querySelectorAll('[data-review="runs"] > li').length);
            check(`${label}: shows 40 runs`, rows === 40, String(rows));
            const folded = await tab.evaluate(() => [...document.querySelectorAll('details')].every((d) => !d.open));
            check(`${label}: candidates are folded`, folded);
            // Open every fold: the candidates must fit too.
            await tab.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
            const openW = await tab.evaluate(() => document.documentElement.scrollWidth);
            check(`${label}: no overflow with every fold open`, openW <= size.width, String(openW));
          }
          if (page === '/setup' && lang === 'en') {
            const note = await tab.evaluate(() => document.querySelector('[data-setup="editor-key"]')?.textContent ?? '');
            check(`${label}: says the key is set in the Configuration tab`, /Configuration tab/.test(note));
            const hasKey = await tab.evaluate((k) => document.documentElement.outerHTML.includes(k) || [...document.querySelectorAll('input,textarea,pre')].some((e) => (e.value ?? e.textContent ?? '').includes(k)), KEY);
            check(`${label}: the key is nowhere on the page`, !hasKey);
            const feeds = await tab.evaluate(() => [...document.querySelectorAll('[data-option="news_feeds"] input[type=checkbox]')].map((i) => i.value));
            check(`${label}: news_feeds is a checkbox list of the feeds`, feeds.includes('event.test_headlines') && feeds.includes('sensor.test_news_titles'), feeds.join(','));
          }
          await ctx.close();
        }
      }
    }
    await browser.close();
    browser = null;
    check('the app log holds no key', !app.log.includes(KEY));
  } finally {
    if (browser) await browser.close();
    for (const proc of children.reverse()) await stop(proc);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

let code = 0;
try { await main(); } catch (err) { console.error(`editor-pages: ${err.message}`); code = 1; }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
if (failed.length) code = 1;
for (const f of failed) console.log(`  FAILED: ${f.name}${f.detail ? `: ${f.detail}` : ''}`);
process.exit(code);
