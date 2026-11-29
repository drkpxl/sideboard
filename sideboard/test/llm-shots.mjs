#!/usr/bin/env node
// Screenshots of the v3 LLM board at the tablet's real viewport (1280x657 and
// 1280x800): mock HA + mock model + the BUILT app. Four states:
//   live     model answered, hero + stats
//   waiting  model not answered yet (WAKING)
//   error    model answered 500 (MODEL, not answering)
//   emergency leak scenario, model live underneath (safety preempts)
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '..');
const ROOT = path.resolve(PROJECT, '..');
const MOCK = path.join(PROJECT, 'test', 'mock-ha.mjs');
const MODEL = path.join(PROJECT, 'test', 'mock-model.mjs');
const APP = path.join(PROJECT, 'build', 'index.js');
const CONFIG = path.join(PROJECT, 'test', 'fixtures', 'config.json');
const OUT = path.join(ROOT, 'notes', 'v3-design', 'png');
mkdirSync(OUT, { recursive: true });

const free = () => new Promise((r) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const ready = (proc) => new Promise((res, rej) => {
	let buf = '';
	proc.stdout.on('data', (d) => { buf += d; const m = buf.match(/ready.*?(\d{4,5})/); if (m) res(Number(m[1])); });
	proc.on('exit', (c) => rej(new Error('exit ' + c)));
	setTimeout(() => rej(new Error('timeout: ' + buf)), 15000);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function boot({ scenario = 'baseline', modelStatus = 200, firstMs = '300' } = {}) {
	const haPort = await free(), modelPort = await free(), appPort = await free();
	const ha = spawn('node', [MOCK, '--scenario', scenario, '--port', String(haPort)], { env: { ...process.env, SIDEBOARD_NOW: '2026-03-11T19:00:00Z' } });
	await ready(ha);
	const model = spawn('node', [MODEL, '--port', String(modelPort), '--status', String(modelStatus)], {});
	await ready(model);
	const raw = JSON.parse(readFileSync(CONFIG, 'utf8'));
	raw.haUrl = `http://127.0.0.1:${haPort}`;
	raw.port = appPort;
	raw.llm = {
		entities: ['weather.test_home', 'sensor.test_kitchen_temperature', 'sensor.test_outdoor_temperature', 'sensor.test_outdoor_aqi'],
		url: `http://127.0.0.1:${modelPort}/api/chat`,
		apiKey: 'shot-key',
		model: 'mock-model',
		intervalMin: 15,
		timeoutS: 10,
		context: 'Synthetic household.'
	};
	const cfg = path.join(PROJECT, 'test', 'fixtures', `config-shots-tmp.json`);
	writeFileSync(cfg, JSON.stringify(raw));
	const app = spawn('node', [APP], {
		env: { ...process.env, PORT: String(appPort), HOST: '127.0.0.1', SIDEBOARD_CONFIG: cfg, SIDEBOARD_LLM_FIRST_MS: firstMs, HA_LL_ACCESS_TOKEN: 'shot-token', SIDEBOARD_NOW: '2026-03-11T19:00:00Z' },
		cwd: '/tmp'
	});
	for (let i = 0; i < 60; i++) {
		try { const r = await fetch(`http://127.0.0.1:${appPort}/api/viewmodel`); if (r.ok) break; } catch {}
		await sleep(100);
	}
	return { ha, model, app, appPort, cfg };
}

async function shot(browser, appPort, name, waitMs) {
	const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
	await page.goto(`http://127.0.0.1:${appPort}/?screen=ambient`);
	await page.waitForTimeout(waitMs);
	await page.screenshot({ path: path.join(OUT, `v3-${name}-800.png`) });
	await page.setViewportSize({ width: 1280, height: 657 });
	await page.waitForTimeout(300);
	await page.screenshot({ path: path.join(OUT, `v3-${name}-657.png`) });
	const overflow = await page.evaluate(() => ({
		scrollW: document.documentElement.scrollWidth,
		scrollH: document.documentElement.scrollHeight,
		innerW: innerWidth,
		innerH: innerHeight
	}));
	await page.close();
	console.log(`shot v3-${name} overflow=`, JSON.stringify(overflow));
	return overflow;
}

const browser = await chromium.launch();
let fails = 0;
const checkOverflow = (name, o) => {
	const ok = o.scrollW <= o.innerW && o.scrollH <= o.innerH;
	if (!ok) fails++;
	console.log(`${ok ? 'PASS' : 'FAIL'} ${name} fits viewport`);
};

// live
{
	const b = await boot({});
	await sleep(1200);
	checkOverflow('live', await shot(browser, b.appPort, 'live', 800));
	b.app.kill(); b.ha.kill(); b.model.kill();
	await sleep(200);
}
// waiting (first run delayed)
{
	const b = await boot({ firstMs: '60000' });
	checkOverflow('waiting', await shot(browser, b.appPort, 'waiting', 1200));
	b.app.kill(); b.ha.kill(); b.model.kill();
	await sleep(200);
}
// error
{
	const b = await boot({ modelStatus: 500 });
	await sleep(1200);
	checkOverflow('error', await shot(browser, b.appPort, 'error', 800));
	b.app.kill(); b.ha.kill(); b.model.kill();
	await sleep(200);
}
// emergency preempts the model's screen
{
	const b = await boot({ scenario: 'leak-on' });
	await sleep(1200);
	checkOverflow('emergency', await shot(browser, b.appPort, 'emergency', 800));
	b.app.kill(); b.ha.kill(); b.model.kill();
	await sleep(200);
}
await browser.close();
console.log(fails === 0 ? 'ALL SHOTS PASS' : fails + ' OVERFLOW FAILURES');
process.exit(fails ? 1 : 0);
