#!/usr/bin/env node
// Strict bounding-box layout QA for SignScreen across Fire tablet viewports
// (1280x657 and 1280x800). Asserts containment inside .stage, zero pairwise
// overlap between major regions and stats, visible non-clipped labels, and
// zero horizontal overflow on values. Saves PNGs to /tmp/sign-qa-*.png.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '..');
const MOCK = path.join(PROJECT, 'test', 'mock-ha.mjs');
const MODEL = path.join(PROJECT, 'test', 'mock-model.mjs');
const APP = path.join(PROJECT, 'build', 'index.js');
const CONFIG = path.join(PROJECT, 'test', 'fixtures', 'config.json');

const free = () =>
	new Promise((r) => {
		const s = createServer();
		s.listen(0, '127.0.0.1', () => {
			const p = s.address().port;
			s.close(() => r(p));
		});
	});
const ready = (proc) =>
	new Promise((res, rej) => {
		let buf = '';
		proc.stdout.on('data', (d) => {
			buf += d;
			const m = buf.match(/ready.*?(\d{4,5})/);
			if (m) res(Number(m[1]));
		});
		proc.on('exit', (c) => rej(new Error('exit ' + c)));
		setTimeout(() => rej(new Error('timeout: ' + buf)), 15000);
	});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CASES = [
	{
		name: 'split-sunday-light',
		light: true,
		answer: {
			hero: { label: 'Outside', value: '48°', sub: 'Sunny, high 48° today' },
			focus: { label: 'Next up', head: '4:00 PM Film screening', sub: "Johnathan's screening" },
			stats: [
				{ label: 'Kitchen', value: '63°', note: '17% dry air' },
				{ label: 'Copper Mtn', value: '67 min', note: 'Drive time' },
				{ label: 'Tomorrow', value: '57° / 30°', note: 'Partly cloudy' }
			],
			footer: 'Sunset 4:42 PM · Air quality 31 good'
		}
	},
	{
		name: 'split-max-stress',
		light: false,
		answer: {
			hero: {
				label: 'OUTSIDE CONDITIONS',
				value: '10:30 PM!!',
				sub: 'Heavy snow moving across the Front Range now'
			},
			focus: {
				label: 'UPCOMING CALENDAR!',
				head: '4:00 PM Johnathan film screening!!',
				sub: 'Leave the house by 3:45 PM with warm coats and boots now'
			},
			stats: [
				{ label: 'KITCHEN COMFORT OK', value: '63° / 17%RH!', note: 'Indoor air is quite dry!' },
				{ label: 'COPPER MOUNTAIN CO', value: '125 minutes!', note: 'I-70 westbound is slow!!' },
				{ label: 'TOMORROW FORECAST!', value: '57° / 30° F!', note: 'Partly cloudy, warmer pm' }
			],
			footer: 'Sunset 4:42 PM · Tomorrow partly cloudy, high 57, low 30 degrees'
		}
	},
	{
		name: 'solo-stats',
		light: false,
		answer: {
			hero: { label: 'Weather', value: 'SNOW', sub: 'Heavy snow tonight, 6 to 10 inches' },
			focus: null,
			stats: [
				{ label: 'Outside', value: '24°', note: 'Wind chill 14°' },
				{ label: 'Kitchen', value: '67°', note: '35% humidity' }
			],
			footer: 'Scraper by the door · Shovel in the garage'
		}
	},
	{
		name: 'solo-only',
		light: true,
		answer: {
			hero: { label: 'Outside', value: '72°', sub: 'Clear skies all afternoon' },
			focus: null,
			stats: [],
			footer: 'Sunset 7:45 PM'
		}
	}
];

async function runCase(browser, c) {
	const haPort = await free();
	const modelPort = await free();
	const appPort = await free();
	const ha = spawn('node', [MOCK, '--scenario', 'baseline', '--port', String(haPort)], {
		env: { ...process.env, SIDEBOARD_NOW: '2026-03-11T19:00:00Z' }
	});
	await ready(ha);
	const model = spawn('node', [MODEL, '--port', String(modelPort), '--answer', JSON.stringify(c.answer)]);
	await ready(model);

	const raw = JSON.parse(readFileSync(CONFIG, 'utf8'));
	raw.haUrl = `http://127.0.0.1:${haPort}`;
	raw.port = appPort;
	raw.llm = {
		entities: ['sensor.test_kitchen_temperature'],
		url: `http://127.0.0.1:${modelPort}/api/chat`,
		apiKey: 'qa-key',
		model: 'mock-model',
		intervalMin: 15,
		timeoutS: 10,
		context: 'QA'
	};
	const cfg = path.join(PROJECT, 'test', 'fixtures', `config-qa-tmp.json`);
	writeFileSync(cfg, JSON.stringify(raw));

	const app = spawn('node', [APP], {
		env: {
			...process.env,
			PORT: String(appPort),
			HOST: '127.0.0.1',
			SIDEBOARD_CONFIG: cfg,
			SIDEBOARD_LLM_FIRST_MS: '200',
			HA_LL_ACCESS_TOKEN: 'qa-token',
			SIDEBOARD_NOW: '2026-03-11T19:00:00Z'
		}
	});

	for (let i = 0; i < 60; i++) {
		try {
			const r = await fetch(`http://127.0.0.1:${appPort}/api/viewmodel`);
			if (r.ok) {
				const j = await r.json();
				if (j.llm?.status === 'live') break;
			}
		} catch {}
		await sleep(100);
	}

	const errs = [];
	for (const vp of [
		{ width: 1280, height: 657 },
		{ width: 1280, height: 800 }
	]) {
		const page = await browser.newPage({ viewport: vp, deviceScaleFactor: 1 });
		await page.goto(`http://127.0.0.1:${appPort}/?screen=ambient`);
		await page.waitForTimeout(600);
		await page.evaluate((wantLight) => {
			const el = document.querySelector('[data-screen="sign"]');
			if (el) el.classList.toggle('light', wantLight);
		}, c.light);
		await page.waitForTimeout(100);
		if (vp.height === 657) {
			await page.screenshot({ path: `/tmp/sign-qa-${c.name}.png` });
		}

		const report = await page.evaluate(() => {
			const sign = document.querySelector('[data-screen="sign"]');
			const sr = sign.getBoundingClientRect();
			const issues = [];

			const boxOf = (el, tag) => {
				const r = el.getBoundingClientRect();
				return { tag, left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height };
			};

			// 1. Check viewport fit
			if (sr.left < -1 || sr.top < -1 || sr.right > innerWidth + 1 || sr.bottom > innerHeight + 1) {
				issues.push(`sign outside viewport: ${JSON.stringify(sr)} vs ${innerWidth}x${innerHeight}`);
			}

			// 2. Containment of every text element inside .sign
			const textEls = sign.querySelectorAll('.clock, .date, .stamp, .kicker, .hero-value, .hero-sub, .focus-head, .focus-sub, .stat-label, .stat-value, .stat-note, .foot-text, .brand');
			for (const el of textEls) {
				if (!el.textContent?.trim()) continue;
				const r = el.getBoundingClientRect();
				if (r.width <= 0 || r.height <= 0) issues.push(`invisible element: ${el.className}`);
				if (r.left < sr.left - 1 || r.right > sr.right + 1 || r.top < sr.top - 1 || r.bottom > sr.bottom + 1) {
					issues.push(`element outside sign (${el.className}): ${JSON.stringify(r)} vs sign ${JSON.stringify(sr)}`);
				}
				// Check horizontal clipping on single-line labels & values (allow 3px subpixel slack)
				if (el.classList.contains('hero-value') || el.classList.contains('stat-value') || el.classList.contains('stat-label') || el.classList.contains('kicker')) {
					if (el.scrollWidth > el.clientWidth + 4) {
						issues.push(`clipped horizontally (${el.className} "${el.textContent}"): scrollW=${el.scrollWidth} > clientW=${el.clientWidth}`);
					}
				}
			}

			// 3. Pairwise non-overlap across top-level zones and individual stats
			const zones = [];
			for (const sel of ['.top', '.hero-col', '.focus-col', '.foot']) {
				const el = sign.querySelector(sel);
				if (el) zones.push(boxOf(el, sel));
			}
			const solo = sign.querySelector('.stage-main.solo');
			if (solo) zones.push(boxOf(solo, '.stage-main.solo'));
			sign.querySelectorAll('.stat').forEach((el, i) => zones.push(boxOf(el, `.stat[${i}]`)));

			for (let i = 0; i < zones.length; i++) {
				for (let j = i + 1; j < zones.length; j++) {
					const a = zones[i], b = zones[j];
					const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
					const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
					if (ox > 1 && oy > 1) {
						issues.push(`overlap ${a.tag} vs ${b.tag} (${ox.toFixed(1)}x${oy.toFixed(1)}px)`);
					}
				}
			}

			// 4. Every stat row must stay single-row (all .stat tops equal within 2px)
			const statTops = [...sign.querySelectorAll('.stat')].map((el) => el.getBoundingClientRect().top);
			if (statTops.length > 1 && Math.max(...statTops) - Math.min(...statTops) > 2) {
				issues.push(`stats wrapped onto multiple rows: tops=${JSON.stringify(statTops)}`);
			}

			return issues;
		});

		if (report.length) errs.push(`${c.name}@${vp.width}x${vp.height}: ${report.join(' | ')}`);
		await page.close();
	}

	app.kill();
	ha.kill();
	model.kill();
	await sleep(150);
	return errs;
}

const browser = await chromium.launch();
let totalErrs = [];
for (const c of CASES) {
	const errs = await runCase(browser, c);
	console.log(`${errs.length === 0 ? 'PASS' : 'FAIL'} ${c.name}${errs.length ? ' -> ' + errs.join('; ') : ''}`);
	totalErrs.push(...errs);
}
await browser.close();
process.exit(totalErrs.length ? 1 : 0);
