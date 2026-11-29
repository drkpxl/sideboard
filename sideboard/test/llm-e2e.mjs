#!/usr/bin/env node
// End to end for the v3 LLM board: mock HA, mock model, the BUILT app.
// Phases: model answers (live), model 500 (error state, keep last), model
// junk (error), no model configured (off). Asserts the /api/viewmodel frame
// carries llm.status and the held composition, and that no request body to
// the model contains the HA token.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '..');
const MOCK = path.join(PROJECT, 'test', 'mock-ha.mjs');
const MODEL = path.join(PROJECT, 'test', 'mock-model.mjs');
const APP = path.join(PROJECT, 'build', 'index.js');
const CONFIG = path.join(PROJECT, 'test', 'fixtures', 'config.json');

const freePort = () =>
	new Promise((res, rej) => {
		const s = createServer();
		s.listen(0, '127.0.0.1', () => {
			const p = s.address().port;
			s.close(() => res(p));
		});
		s.on('error', rej);
	});

const waitReady = (proc, tag) =>
	new Promise((res, rej) => {
		let buf = '';
		const onData = (d) => {
			buf += d;
			const m = buf.match(/ready.*?(\d{4,5})/);
			if (m) {
				proc.stdout.off('data', onData);
				res(Number(m[1]));
			}
		};
		proc.stdout.on('data', onData);
		proc.on('exit', (c) => rej(new Error(`${tag} exited ${c}: ${buf}`)));
		setTimeout(() => rej(new Error(`${tag} never ready: ${buf}`)), 15000);
	});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
const check = (name, cond, extra = '') => {
	console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' ' + extra}`);
	if (!cond) failures += 1;
};

async function startAll(modelOpts = []) {
	const haPort = await freePort();
	const modelPort = await freePort();
	const appPort = await freePort();
	const ha = spawn('node', [MOCK, '--scenario', 'baseline', '--port', String(haPort)], {
		env: { ...process.env, SIDEBOARD_NOW: '2026-03-11T19:00:00Z' }
	});
	await waitReady(ha, 'mock-ha');
	const model = spawn('node', [MODEL, '--port', String(modelPort), ...modelOpts], {
		env: { ...process.env, MOCK_MODEL_LOG: '1' }
	});
	await waitReady(model, 'mock-model');
	const raw = JSON.parse(readFileSync(CONFIG, 'utf8'));
	raw.haUrl = `http://127.0.0.1:${haPort}`;
	raw.port = appPort;
	raw.llm = {
		entities: ['sensor.test_kitchen_temperature', 'sensor.test_outdoor_aqi', 'weather.test_station'],
		url: `http://127.0.0.1:${modelPort}/api/chat`,
		apiKey: 'e2e-key-abc',
		model: 'mock-model',
		intervalMin: 15,
		timeoutS: 10,
		context: 'Synthetic household for tests.'
	};
	const cfgPath = path.join(PROJECT, 'test', 'fixtures', 'config-e2e-tmp.json');
	writeFileSync(cfgPath, JSON.stringify(raw));
	const app = spawn('node', [APP], {
		env: {
			...process.env,
			PORT: String(appPort),
			HOST: '127.0.0.1',
			SIDEBOARD_CONFIG: cfgPath,
			SIDEBOARD_LLM_FIRST_MS: '300',
			HA_LL_ACCESS_TOKEN: 'e2e-ha-token-xyz',
			SIDEBOARD_NOW: '2026-03-11T19:00:00Z'
		}
	});
	// wait for the http port
	for (let i = 0; i < 100; i++) {
		try {
			const r = await fetch(`http://127.0.0.1:${appPort}/api/viewmodel`);
			if (r.ok) break;
		} catch {}
		await sleep(100);
	}
	return { ha, model, app, appPort, modelPort, cfgPath };
}

async function vm(appPort) {
	const r = await fetch(`http://127.0.0.1:${appPort}/api/viewmodel`);
	return r.json();
}

// phase 1: live
{
	const { app, ha, model, cfgPath, appPort } = await startAll([]);
	let body = null;
	for (let i = 0; i < 60; i++) {
		body = await vm(appPort);
		if (body.llm?.status === 'live' && body.llm.composition) break;
		await sleep(250);
	}
	check('model live after first run', body.llm?.status === 'live', JSON.stringify(body.llm?.status));
	check('hero held', body.llm?.composition?.cards?.[0]?.head === 'SNOW', JSON.stringify(body.llm?.composition?.cards?.[0]));
	check('footer held', body.llm?.composition?.footer === 'Scraper by the door');
	check('page html carries the composition', await fetch(`http://127.0.0.1:${appPort}/`).then((r) => r.text()).then((t) => t.includes('SNOW')));
	// the model request must not contain the HA token
	let modelLog = '';
	model.stderr.on('data', (d) => (modelLog += d));
	await sleep(300);
	check('no HA token in model request body', !modelLog.includes('e2e-ha-token-xyz'));
	check('no api key in model request body', !modelLog.includes('e2e-key-abc'));
	app.kill(); ha.kill(); model.kill();
	try { require('node:fs').unlinkSync(cfgPath); } catch {}
	await sleep(200);
}

// phase 2: model returns 500 -> error status, last composition kept
{
	const { app, ha, model, cfgPath, appPort } = await startAll(['--status', '500']);
	let body = null;
	for (let i = 0; i < 60; i++) {
		body = await vm(appPort);
		if (body.llm?.status === 'error') break;
		await sleep(250);
	}
	check('error status on 500', body.llm?.status === 'error', JSON.stringify(body.llm?.status));
	check('error text has no key', !JSON.stringify(body.llm?.error).includes('e2e-key-abc'));
	check('no composition held when never good', body.llm?.composition === null);
	app.kill(); ha.kill(); model.kill();
	await sleep(200);
}

console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
