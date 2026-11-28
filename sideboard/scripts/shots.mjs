#!/usr/bin/env node
// Screenshots of the built Sideboard app at 1280x800, device pixel ratio 1.5.
//
//   pnpm -C sideboard run shots
//   node sideboard/scripts/shots.mjs [--only <name>]... [--out <dir>]
//
// Starts the mock Home Assistant and the BUILT app (sideboard/build/index.js, it does not
// build) once per scenario, on free ports bound to 127.0.0.1, with the frozen clock
// SIDEBOARD_NOW=2026-03-11T19:00:00Z and sideboard/test/fixtures/config.json. Renders eight pages:
//   morning evening night ambient emergency act-now size probe
// into <out>/<name>.png and writes <out>/metrics.json as
//   { "<name>": { "domNodes": <elements in the document>, "jsHeapBytes": <number|null> } }
// (<out> defaults to <repo root>/notes/shots. With --only, the named pages are merged into an
// existing metrics.json.)
//
// A page fails when the navigation answers anything but 200, the document overflows the viewport
// in either direction, renders no text, logs a console error or throws, or breaks its own
// assertion. The four screen pages (morning, evening, night, ambient) each assert that an element
// with the matching data-screen value is visible and that no element with another value is.
// A failure never stops the other pages. Warnings are printed and do not fail.
//
// After the eight pages a letterbox pass renders the four board screens (without and with Act now)
// and the Act now page at 1280x657, device pixel ratio 1.5: the viewport the tablet's kiosk app
// really gives the page, so the stage is scaled to 0.5475 and has a margin on each side. The pass
// fails (exit 1, one line naming the page) when the document overflows or any pixel outside the
// stage differs from the page background: fully outside pixels must be the background, and a pixel
// the stage edge only partly covers must be the background or a blend of it with the stage's own
// edge pixel. The screenshots are decoded in the browser and written nowhere. The pass is skipped
// when --only is used. Its result is one line before the last line.
//
// Exit codes: 0 every page passed. 1 at least one page failed (or a bad option, or an
// environment problem such as the mock not starting). 2 the build, the mock or the config is missing.
// Every process and the browser are stopped on every exit, including Ctrl-C.
// It never reaches the real Home Assistant: HA_URL is always the mock on 127.0.0.1. The mock and
// the app run with TZ=UTC, so a wrong use of the machine's time zone would show.

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '..'); // <repo>/sideboard
const ROOT = path.resolve(PROJECT, '..'); // <repo>
const MOCK = path.join(PROJECT, 'test/mock-ha.mjs');
const APP = path.join(PROJECT, 'build/index.js');
const CONFIG = path.join(PROJECT, 'test/fixtures/config.json');
const CONFIG_RICH = path.join(PROJECT, 'test/fixtures/config-rich.json');
const NOW = '2026-03-11T19:00:00Z';

const VIEWPORT = { width: 1280, height: 800 };
const LETTERBOX_VIEWPORT = { width: 1280, height: 657 };
const SETTLE_MS = 1200;

/** The eight pages. `check` returns a short note when it passes and throws when it does not. */
const PAGES = [
  { name: 'morning', scenario: 'baseline', path: '/?screen=morning', check: (page) => checkScreen(page, 'morning') },
  { name: 'evening', scenario: 'baseline', path: '/?screen=evening', check: (page) => checkScreen(page, 'evening') },
  { name: 'night', scenario: 'baseline', path: '/?screen=night', check: (page) => checkScreen(page, 'night') },
  { name: 'ambient', scenario: 'baseline', path: '/', check: checkAmbient },
  { name: 'emergency', scenario: 'emergency-multi', path: '/', check: checkEmergency },
  { name: 'act-now', scenario: 'actnow-multi', path: '/', check: checkActNow },
  { name: 'size', scenario: 'baseline', path: '/size', check: checkSize },
  { name: 'probe', scenario: 'baseline', path: '/probe', check: checkProbe },
];
const NAMES = PAGES.map((p) => p.name);

/** The letterbox pass: the board screens with nothing to do, the same with Act now, and the Act now page. */
const LETTERBOX = [
  ...['morning', 'evening', 'night', 'ambient'].map((n) => ({ name: `letterbox ${n}`, scenario: 'baseline', path: `/?screen=${n}` })),
  ...['morning', 'evening', 'night', 'ambient'].map((n) => ({ name: `letterbox ${n} with act now`, scenario: 'actnow-multi', path: `/?screen=${n}` })),
  { name: 'letterbox act-now', scenario: 'actnow-multi', path: '/' },
];

/** The overlap pass: the board screens with nothing to do, the same with Act now, and the night screen with a bird, with and without Act now. */
const OVERLAP = [
  ...['morning', 'evening', 'night', 'ambient'].map((n) => ({ name: `overlap ${n}`, scenario: 'baseline', config: CONFIG, path: `/?screen=${n}` })),
  ...['morning', 'evening', 'night', 'ambient'].map((n) => ({ name: `overlap ${n} with act now`, scenario: 'actnow-multi', config: CONFIG, path: `/?screen=${n}` })),
  { name: 'overlap night with act now and bird', scenario: 'actnow-bird', config: CONFIG_RICH, path: '/?screen=night' },
  // A bird and no live Act now: the full card with the clock, then the same night with the demo Act now hero on top.
  { name: 'overlap night with bird', scenario: 'bird-night', config: CONFIG_RICH, path: '/?screen=night' },
  { name: 'overlap night with bird and actnow demo', scenario: 'bird-night', config: CONFIG_RICH, path: '/?screen=night&actnow=demo' },
  { name: 'overlap night with bird and alert demo', scenario: 'bird-night', config: CONFIG_RICH, path: '/?screen=night&alert=demo' },
];

// ------------------------------------------------------------------ options

const argv = process.argv.slice(2);
const only = [];
let outDir = path.join(ROOT, 'notes/shots');
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--only') {
    const v = argv[++i];
    if (v === undefined || v.startsWith('--')) usage('--only needs a page name');
    only.push(v);
  } else if (a === '--out') {
    const v = argv[++i];
    if (v === undefined || v.startsWith('--')) usage('--out needs a directory');
    outDir = path.resolve(v);
  } else {
    usage(`unknown option "${a}"`);
  }
}
for (const n of only) if (!NAMES.includes(n)) usage(`unknown page "${n}"`);

function usage(msg) {
  console.error(`shots: ${msg}`);
  console.error(`usage: shots.mjs [--only <name>]... [--out <dir>]\n  names: ${NAMES.join(', ')}`);
  process.exit(1);
}

for (const [what, file] of [['built app (run pnpm build in sideboard/)', APP], ['mock Home Assistant', MOCK], ['test config', CONFIG]]) {
  if (!existsSync(file)) {
    console.error(`MISSING ${what}: ${path.relative(ROOT, file)}`);
    process.exit(2);
  }
}

const wanted = only.length > 0 ? PAGES.filter((p) => only.includes(p.name)) : PAGES;

// ---------------------------------------------------------------- processes

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const children = new Set();
let browser = null;

function start(label, args, env) {
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, TZ: 'UTC', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.label = label;
  child.log = '';
  const take = (d) => { child.log += d; if (child.log.length > 20000) child.log = child.log.slice(-10000); };
  child.stdout.on('data', take);
  child.stderr.on('data', take);
  children.add(child);
  child.on('exit', () => children.delete(child));
  return child;
}

const alive = (c) => c.exitCode === null && c.signalCode === null;

async function stop(child) {
  if (!child) return;
  if (alive(child)) {
    child.kill('SIGTERM');
    for (let i = 0; i < 30 && alive(child); i++) await sleep(100);
    if (alive(child)) child.kill('SIGKILL');
  }
  children.delete(child);
}

function killAllNow() {
  for (const c of children) { try { c.kill('SIGKILL'); } catch { /* already gone */ } }
}
process.on('exit', killAllNow);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    killAllNow();
    const code = sig === 'SIGINT' ? 130 : 143;
    const b = browser;
    browser = null;
    if (b) Promise.race([b.close().catch(() => {}), sleep(3000)]).then(() => process.exit(code));
    else process.exit(code);
  });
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

async function waitFor(fn, ms, what) {
  const t0 = Date.now();
  let last = '';
  while (Date.now() - t0 < ms) {
    try {
      const r = await fn();
      if (r) return r;
    } catch (e) { last = String(e && e.message || e); }
    await sleep(150);
  }
  throw new Error(`timed out after ${ms} ms waiting for ${what}${last ? ` (${last})` : ''}`);
}

/** The mock and the built app for one scenario. Returns the app's base URL and a stop function. */
async function startScenario(scenario, config = CONFIG) {
  const mockPort = await freePort();
  const mock = start(`mock(${scenario})`, [MOCK, '--scenario', scenario, '--port', String(mockPort)], { SIDEBOARD_NOW: NOW });
  let app = null;
  const stopAll = async () => { await stop(app); await stop(mock); };
  try {
    await waitFor(() => {
      if (!alive(mock)) throw new Error(`mock exited: ${mock.log.trim().slice(-300)}`);
      return /ready/.test(mock.log);
    }, 15000, 'the mock to print ready');
    const appPort = await freePort();
    app = start(`app(${scenario})`, [APP], {
      PORT: String(appPort),
      HOST: '127.0.0.1',
      HA_URL: `http://127.0.0.1:${mockPort}`,
      HA_LL_ACCESS_TOKEN: 'test-token',
      SUPERVISOR_TOKEN: '',
      HASSIO_TOKEN: '',
      APP_TOKEN: '',
      SIDEBOARD_CONFIG: config,
      SIDEBOARD_NOW: NOW,
    });
    const base = `http://127.0.0.1:${appPort}`;
    await waitFor(async () => {
      if (!alive(app)) throw new Error(`app exited: ${app.log.trim().slice(-300)}`);
      const r = await fetch(`${base}/api/viewmodel`);
      if (r.status !== 200) return false;
      const vm = await r.json();
      return vm.haOk === true;
    }, 30000, '/api/viewmodel to answer 200 with haOk true');
    return { base, stop: stopAll };
  } catch (e) {
    const tail = (app ? app.log : mock.log).trim().slice(-400);
    await stopAll();
    throw new Error(`${e.message}${tail ? `\n${tail}` : ''}`);
  }
}

// --------------------------------------------------------------- assertions
// Each runs in Node against the page and returns a short note, or throws.

const visible = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const st = getComputedStyle(el);
  const shown = r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0;
  return { shown, text: (el.innerText || '').trim() };
}, sel);

/** The screen named is visible and no other screen is. Returns a short note, or throws. */
async function checkScreen(page, name) {
  const found = await page.evaluate(() => [...document.querySelectorAll('[data-screen]')].map((el) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    const shown = r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0;
    return { value: el.getAttribute('data-screen'), shown };
  }));
  const shownValues = [...new Set(found.filter((f) => f.shown).map((f) => f.value))];
  if (!shownValues.includes(name)) {
    throw new Error(`[data-screen="${name}"] is not visible (visible data-screen values: ${shownValues.join(', ') || 'none'}; present: ${found.length})`);
  }
  const others = shownValues.filter((v) => v !== name);
  if (others.length > 0) throw new Error(`another screen is visible besides "${name}": ${others.map((v) => `[data-screen="${v}"]`).join(', ')}`);
  return `data-screen ${name}`;
}

async function checkAmbient(page) {
  await checkScreen(page, 'ambient');
  const hero = await visible(page, '[data-screen="ambient"] .hero');
  if (!hero || !hero.shown) throw new Error('the ambient hero is not visible');
  if (!/\d/.test(hero.text)) throw new Error(`the ambient hero shows no number: "${hero.text}"`);
  return `hero "${hero.text}"`;
}

async function checkEmergency(page) {
  const r = await page.evaluate(() => {
    const el = document.querySelector('[data-tier="emergency"]');
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return {
      box: [b.left, b.top, b.width, b.height].map((n) => Math.round(n * 10) / 10),
      vw: document.documentElement.clientWidth,
      vh: document.documentElement.clientHeight,
      text: (el.innerText || '').trim(),
    };
  });
  if (!r) throw new Error('no [data-tier="emergency"] element');
  const [x, y, w, h] = r.box;
  if (Math.abs(x) > 1 || Math.abs(y) > 1 || Math.abs(w - r.vw) > 1 || Math.abs(h - r.vh) > 1) {
    throw new Error(`emergency box ${w}x${h} at ${x},${y} is not the viewport ${r.vw}x${r.vh}`);
  }
  if (r.text.length === 0) throw new Error('the emergency element holds no text');
  return `box ${w}x${h}, ${r.text.split('\n').filter(Boolean).length} line(s)`;
}

async function checkActNow(page) {
  const emergency = await page.evaluate(() => document.querySelectorAll('[data-tier="emergency"]').length);
  if (emergency > 0) throw new Error('an emergency is showing on the act-now scenario');
  const hero = await visible(page, '[data-tier="act-now"]');
  if (!hero || !hero.shown) throw new Error('[data-tier="act-now"] is not visible');
  if (hero.text.length === 0) throw new Error('the act-now hero holds no text');
  return `${hero.text.split('\n').filter(Boolean).length} line(s)`;
}

async function checkSize(page) {
  // The scale value in a corner: a short element whose whole text is like "1.0".
  const r = await page.evaluate(() => {
    for (const el of document.body.querySelectorAll('*')) {
      if (el.children.length > 0) continue;
      const t = (el.textContent || '').trim();
      if (!/^\d\.\d$/.test(t)) continue;
      const b = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      const inView = b.width > 0 && b.height > 0 && b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight;
      if (inView && st.visibility !== 'hidden' && st.display !== 'none') return { text: t, tag: el.className || el.tagName };
    }
    return null;
  });
  if (!r) throw new Error('no visible scale value (a text like "1.0") on /size');
  return `scale ${r.text}`;
}

async function checkProbe(page) {
  const v = await visible(page, '[data-probe="version"]');
  if (!v || !v.shown) throw new Error('[data-probe="version"] is not visible');
  if (!/^\d+(\.\d+)+$/.test(v.text)) throw new Error(`[data-probe="version"] has no version: "${v.text}"`);
  return `version ${v.text}`;
}

// --------------------------------------------------------------- letterbox

/** Runs in a blank page of the same context: decodes the PNG and returns the margin pixels that are wrong. */
function scanMargins({ b64, vw, stage, bg }) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('could not decode the screenshot'));
    img.onload = () => {
      const W = img.width, H = img.height, k = W / vw, E = 1e-6;
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, W, H).data;
      const px = (x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
      // [x0, x1) by [y0, y1) is every device pixel the stage covers completely.
      const L = stage.left * k, R = stage.right * k, T = stage.top * k, B = stage.bottom * k;
      const x0 = Math.max(0, Math.ceil(L - E)), x1 = Math.min(W, Math.floor(R + E));
      const y0 = Math.max(0, Math.ceil(T - E)), y1 = Math.min(H, Math.floor(B + E));
      let checked = 0, bad = 0, sample = null;
      const near = (p, c) => Math.abs(p - c) <= 2;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (x >= x0 && x < x1 && y >= y0 && y < y1) continue;
          checked++;
          const p = px(x, y);
          const outside = x + 1 <= L + E || x >= R - E || y + 1 <= T + E || y >= B - E;
          let ok;
          if (outside) {
            ok = near(p[0], bg[0]) && near(p[1], bg[1]) && near(p[2], bg[2]);
          } else {
            // Partly covered by the stage edge: the background, or a blend of it with the stage's
            // own pixel next to it (or one of that pixel's neighbours along the edge, for stripes).
            ok = false;
            const onSide = y >= y0 && y < y1;
            for (let o = -2; o <= 2 && !ok; o++) {
              const q = px(Math.min(Math.max(x + (onSide ? 0 : o), x0), x1 - 1), Math.min(Math.max(y + (onSide ? o : 0), y0), y1 - 1));
              let num = 0, den = 0;
              for (let i = 0; i < 3; i++) { const e = q[i] - bg[i]; num += (p[i] - bg[i]) * e; den += e * e; }
              const t = den < 12 ? 0 : num / den;
              ok = t >= -0.03 && t <= 1.03 && p.every((v, i) => Math.abs(v - (bg[i] + t * (q[i] - bg[i]))) <= 3);
            }
          }
          if (!ok) {
            bad++;
            if (!sample) sample = { x: Math.round((x / k) * 10) / 10, y: Math.round((y / k) * 10) / 10, rgb: p.join(',') };
          }
        }
      }
      resolve({ checked, bad, sample });
    };
    img.src = 'data:image/png;base64,' + b64;
  });
}

/** One page of the letterbox pass. Returns { name, problems, note }; the screenshot is never written. */
async function renderLetterbox(context, base, def) {
  const problems = [];
  let note = '';
  const page = await context.newPage();
  const decoder = await context.newPage();
  try {
    const response = await page.goto(base + def.path, { waitUntil: 'load' });
    if (!response || response.status() !== 200) problems.push(`navigation answered HTTP ${response ? response.status() : 'none'}, not 200`);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.waitForTimeout(SETTLE_MS);
    const m = await page.evaluate(() => {
      const d = document.documentElement;
      const s = document.querySelector('.stage');
      const b = document.querySelector('.board');
      if (!s || !b) return null;
      const r = s.getBoundingClientRect();
      const bg = (getComputedStyle(b).backgroundColor.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
      return { sw: d.scrollWidth, cw: d.clientWidth, sh: d.scrollHeight, ch: d.clientHeight, vw: d.clientWidth, stage: { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, bg };
    });
    if (!m) throw new Error('no .stage or .board element');
    if (m.sw !== m.cw || m.sh !== m.ch) problems.push(`overflow: scroll ${m.sw}x${m.sh} but client ${m.cw}x${m.ch}`);
    const shot = await page.screenshot();
    const r = await decoder.evaluate(scanMargins, { b64: shot.toString('base64'), vw: m.vw, stage: m.stage, bg: m.bg });
    note = `stage x ${m.stage.left.toFixed(1)} to ${m.stage.right.toFixed(1)}, ${r.checked} margin pixels`;
    if (r.bad > 0) problems.push(`${r.bad} pixel(s) outside the stage are not the page background rgb(${m.bg.join(',')}); first at x=${r.sample.x} y=${r.sample.y} rgb(${r.sample.rgb})`);
  } catch (e) {
    problems.push(`could not render: ${e.message}`);
  } finally {
    await decoder.close().catch(() => {});
    await page.close().catch(() => {});
  }
  return { name: def.name, problems, note };
}

// ----------------------------------------------------------------- overlap

/** Runs in the page: text that overlaps other text, and text cut by a clipping ancestor. */
function findTextProblems() {
  const vis = (el) => {
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    }
    return true;
  };
  const cls = (el) => String(el.className).replace(/\s*svelte-\w+/g, '').trim().slice(0, 40);
  const label = (el) => `<${el.tagName.toLowerCase()} class="${cls(el)}"> "${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  // One entry per text node: its own line boxes, each cut down to the ink of its glyphs.
  const items = [];
  const ctx = document.createElement('canvas').getContext('2d');
  const stage = document.querySelector('.stage');
  const scale = stage && stage.offsetWidth > 0 ? stage.getBoundingClientRect().width / stage.offsetWidth : 1;
  const w = document.createTreeWalker(document.querySelector('.board') || document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement;
    if (!vis(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const rs = [...range.getClientRects()].filter((q) => q.width > 0.5 && q.height > 0.5);
    if (rs.length === 0) continue;
    // The vertical extent of each line is the ink of its glyphs, measured on a canvas with the
    // element's own font: the baseline sits fontBoundingBoxAscent below the top of the line's
    // content box, and the ink runs from actualBoundingBoxAscent above it to actualBoundingBoxDescent
    // below it. Line spacing, and the empty room a tight line-height leaves in the box, do not count.
    const cs = getComputedStyle(el);
    const fs = parseFloat(cs.fontSize);
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    let shown = n.nodeValue.replace(/\s+/g, ' ').trim();
    if (cs.textTransform === 'uppercase') shown = shown.toUpperCase();
    else if (cs.textTransform === 'lowercase') shown = shown.toLowerCase();
    const m = ctx.measureText(shown);
    const boxes = rs.map((q) => {
      if (typeof m.fontBoundingBoxAscent !== 'number') {
        const pad = Math.max(0, (q.height - fs * 0.72) / 2);
        return { l: q.left, r: q.right, t: q.top + pad, b: q.bottom - pad };
      }
      const baseline = q.top + m.fontBoundingBoxAscent * scale;
      return { l: q.left, r: q.right, t: baseline - m.actualBoundingBoxAscent * scale, b: baseline + m.actualBoundingBoxDescent * scale };
    });
    items.push({ el, boxes });
  }
  const overlaps = [];
  for (let a = 0; a < items.length; a++) {
    for (let b = a + 1; b < items.length; b++) {
      const A = items[a], B = items[b];
      if (A.el === B.el) continue;
      let hit = null;
      for (const p of A.boxes) {
        for (const q of B.boxes) {
          const ox = Math.min(p.r, q.r) - Math.max(p.l, q.l);
          const oy = Math.min(p.b, q.b) - Math.max(p.t, q.t);
          if (ox > 1.5 && oy > 1.5 && !hit) hit = { ox: Math.round(ox * 10) / 10, oy: Math.round(oy * 10) / 10, y: Math.round(Math.max(p.t, q.t) * 10) / 10 };
        }
      }
      if (hit) overlaps.push(`${label(A.el)} X ${label(B.el)} (${hit.ox} by ${hit.oy} px at y=${hit.y})`);
    }
  }
  const clipped = [];
  for (const it of items) {
    for (let e = it.el.parentElement; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const c = e.getBoundingClientRect();
      if (it.boxes.some((q) => q.l < c.left - 1 || q.r > c.right + 1 || q.t < c.top - 1 || q.b > c.bottom + 1)) {
        clipped.push(`${label(it.el)} cut by <${e.tagName.toLowerCase()} class="${cls(e)}"> box y ${c.top.toFixed(0)} to ${c.bottom.toFixed(0)}`);
        break;
      }
    }
  }
  return { overlaps, clipped, texts: items.length };
}

/** One page of the overlap pass. Returns { name, problems, note }; nothing is written. */
async function renderOverlap(context, base, def) {
  const problems = [];
  let note = '';
  const page = await context.newPage();
  try {
    const response = await page.goto(base + def.path, { waitUntil: 'load' });
    if (!response || response.status() !== 200) problems.push(`navigation answered HTTP ${response ? response.status() : 'none'}, not 200`);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.waitForTimeout(SETTLE_MS);
    const r = await page.evaluate(findTextProblems);
    note = `${r.texts} texts`;
    for (const o of r.overlaps) problems.push(`overlap: ${o}`);
    for (const c of r.clipped) problems.push(`clipped: ${c}`);
  } catch (e) {
    problems.push(`could not render: ${e.message}`);
  } finally {
    await page.close().catch(() => {});
  }
  return { name: def.name, problems, note };
}

// ------------------------------------------------------------------- render

async function render(context, base, def) {
  const problems = [];
  const warnings = [];
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console error: ${m.text()}`);
    else if (m.type() === 'warning') warnings.push(`console warning: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('requestfailed', (r) => {
    // The stream is cut when the page closes. Anything else that fails to load is a problem.
    if (!/\/api\/stream/.test(r.url())) problems.push(`request failed: ${r.url()}`);
  });

  const result = { name: def.name, overflow: null, textLength: 0, domNodes: null, jsHeapBytes: null, note: '', problems, warnings, shot: false };
  try {
    const response = await page.goto(base + def.path, { waitUntil: 'load' });
    if (!response || response.status() !== 200) problems.push(`navigation answered HTTP ${response ? response.status() : 'none'}, not 200`);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.waitForTimeout(SETTLE_MS);

    const m = await page.evaluate(() => {
      const d = document.documentElement;
      const mem = performance.memory;
      return {
        sw: d.scrollWidth, cw: d.clientWidth, sh: d.scrollHeight, ch: d.clientHeight,
        textLength: ((document.body && document.body.innerText) || '').trim().length,
        domNodes: document.querySelectorAll('*').length,
        jsHeapBytes: mem && typeof mem.usedJSHeapSize === 'number' ? mem.usedJSHeapSize : null,
      };
    });
    result.domNodes = m.domNodes;
    result.jsHeapBytes = m.jsHeapBytes;
    result.textLength = m.textLength;
    result.overflow = { x: m.sw !== m.cw, y: m.sh !== m.ch, detail: `${m.sw}x${m.sh} in ${m.cw}x${m.ch}` };
    if (result.overflow.x || result.overflow.y) problems.push(`overflow: scroll ${m.sw}x${m.sh} but client ${m.cw}x${m.ch}`);
    if (m.textLength === 0) problems.push('renders no text');

    if (def.check) {
      try { result.note = await def.check(page); } catch (e) { problems.push(`assertion: ${e.message}`); result.note = 'FAILED'; }
    }

    mkdirSync(outDir, { recursive: true });
    await page.screenshot({ path: path.join(outDir, `${def.name}.png`) });
    result.shot = true;
  } catch (e) {
    problems.push(`could not render: ${e.message}`);
  } finally {
    await page.close().catch(() => {});
  }
  return result;
}

const heapText = (b) => (b === null ? 'n/a' : `${(b / 1048576).toFixed(1)}MB`);

async function main() {
  mkdirSync(outDir, { recursive: true });
  const results = [];
  const letterbox = [];
  const overlap = [];
  const byScenario = new Map();
  for (const p of wanted) byScenario.set(p.scenario, [...(byScenario.get(p.scenario) || []), p]);

  try {
    browser = await chromium.launch({
      args: ['--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'],
    });
    for (const [scenario, defs] of byScenario) {
      let run = null;
      try {
        run = await startScenario(scenario);
        for (const def of defs) {
          // A fresh context per page: no storage, no audio state carried between pages.
          const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1.5, hasTouch: true });
          try { results.push(await render(context, run.base, def)); } finally { await context.close().catch(() => {}); }
        }
        // The letterbox pass, for the pages of this scenario, once the eight pages of it are done.
        if (only.length === 0) {
          for (const def of LETTERBOX.filter((d) => d.scenario === scenario)) {
            const context = await browser.newContext({ viewport: LETTERBOX_VIEWPORT, deviceScaleFactor: 1.5, hasTouch: true });
            try { letterbox.push(await renderLetterbox(context, run.base, def)); } finally { await context.close().catch(() => {}); }
          }
        }
      } catch (e) {
        for (const def of LETTERBOX.filter((d) => only.length === 0 && d.scenario === scenario && !letterbox.some((r) => r.name === d.name))) {
          letterbox.push({ name: def.name, problems: [`scenario ${scenario}: ${e.message}`], note: '' });
        }
        for (const def of defs) {
          if (!results.some((r) => r.name === def.name)) {
            results.push({ name: def.name, overflow: null, textLength: 0, domNodes: null, jsHeapBytes: null, note: '', warnings: [], shot: false, problems: [`scenario ${scenario}: ${e.message}`] });
          }
        }
      } finally {
        if (run) await run.stop();
      }
    }
    // The overlap pass: one mock and app per scenario and config, after the pages and the letterbox pass.
    if (only.length === 0) {
      const groups = new Map();
      for (const d of OVERLAP) {
        const key = `${d.scenario}\n${d.config}`;
        groups.set(key, [...(groups.get(key) || []), d]);
      }
      for (const defs of groups.values()) {
        let run = null;
        try {
          run = await startScenario(defs[0].scenario, defs[0].config);
          for (const def of defs) {
            const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1.5, hasTouch: true });
            try { overlap.push(await renderOverlap(context, run.base, def)); } finally { await context.close().catch(() => {}); }
          }
        } catch (e) {
          for (const def of defs) if (!overlap.some((r) => r.name === def.name)) overlap.push({ name: def.name, problems: [`scenario ${def.scenario}: ${e.message}`], note: '' });
        } finally {
          if (run) await run.stop();
        }
      }
    }
  } finally {
    const b = browser;
    browser = null;
    if (b) await b.close().catch(() => {});
  }

  // metrics.json: the pages rendered this run, merged into what is there when --only is used.
  let metrics = {};
  if (only.length > 0) {
    try { metrics = JSON.parse(readFileSync(path.join(outDir, 'metrics.json'), 'utf8')); } catch { metrics = {}; }
  }
  for (const r of results) if (r.domNodes !== null) metrics[r.name] = { domNodes: r.domNodes, jsHeapBytes: r.jsHeapBytes };
  writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n');

  // Report, in the order of the table.
  let failed = 0;
  console.log(`shots: ${VIEWPORT.width}x${VIEWPORT.height} @1.5, clock ${NOW}, out ${outDir}`);
  for (const def of wanted) {
    const r = results.find((x) => x.name === def.name);
    const bad = r.problems.length > 0;
    if (bad) failed++;
    const ov = r.overflow ? (r.overflow.x || r.overflow.y ? `OVERFLOW(${r.overflow.detail})` : 'fits') : 'n/a';
    console.log(
      `${bad ? 'FAIL' : 'ok  '} ${r.name.padEnd(9)} overflow=${ov} text=${r.textLength} nodes=${r.domNodes ?? 'n/a'} heap=${heapText(r.jsHeapBytes)}` +
      `${r.note ? ` check=${r.note}` : ''}`
    );
    for (const p of r.problems) console.log(`       ${p}`);
    for (const w of r.warnings) console.log(`       ${w}`);
  }
  // The letterbox result goes on its own line, before the last line.
  let letterboxFailed = 0;
  if (only.length === 0) {
    for (const r of letterbox) {
      if (r.problems.length > 0) {
        letterboxFailed++;
        console.log(`FAIL ${r.name}: ${r.problems.join('; ')}`);
      }
    }
    const names = letterbox.filter((r) => r.problems.length > 0).map((r) => r.name).join(', ');
    console.log(letterboxFailed === 0
      ? `shots: letterbox ${LETTERBOX_VIEWPORT.width}x${LETTERBOX_VIEWPORT.height} @1.5: ${letterbox.length} of ${LETTERBOX.length} pages clean outside the stage`
      : `shots: letterbox ${LETTERBOX_VIEWPORT.width}x${LETTERBOX_VIEWPORT.height} @1.5: ${letterboxFailed} of ${LETTERBOX.length} pages FAILED: ${names}`);
    if (letterbox.length < LETTERBOX.length) letterboxFailed++;
  }
  // The overlap result goes on its own line, after the letterbox line and before the last line.
  let overlapFailed = 0;
  if (only.length === 0) {
    for (const r of overlap) {
      for (const p of r.problems) console.log(`FAIL ${r.name}: ${p}`);
      if (r.problems.length > 0) overlapFailed++;
    }
    const names = overlap.filter((r) => r.problems.length > 0).map((r) => r.name).join(', ');
    console.log(overlapFailed === 0
      ? `shots: overlap ${VIEWPORT.width}x${VIEWPORT.height} @1.5: ${overlap.length} of ${OVERLAP.length} pages have no text on text and no cut text`
      : `shots: overlap ${VIEWPORT.width}x${VIEWPORT.height} @1.5: ${overlapFailed} of ${OVERLAP.length} pages FAILED: ${names}`);
    if (overlap.length < OVERLAP.length) overlapFailed++;
  }
  console.log(failed === 0 ? `shots: ${wanted.length} of ${wanted.length} pages ok` : `shots: ${failed} of ${wanted.length} pages FAILED: ${wanted.filter((d) => results.find((x) => x.name === d.name).problems.length).map((d) => d.name).join(', ')}`);
  return failed === 0 && letterboxFailed === 0 && overlapFailed === 0 ? 0 : 1;
}

main().then(
  (code) => { killAllNow(); process.exit(code); },
  (e) => { console.error(`shots: ${e && e.stack || e}`); killAllNow(); process.exit(1); },
);
