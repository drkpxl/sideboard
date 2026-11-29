#!/usr/bin/env node
// Mock Ollama chat endpoint for the v3 e2e and QA harness.
import http from 'node:http';

const args = process.argv.slice(2);
const opt = (name, fallback = null) => {
	const i = args.indexOf(`--${name}`);
	return i < 0 ? fallback : args[i + 1] ?? fallback;
};
const port = Number(opt('port', '0'));
const answer = opt(
	'answer',
	JSON.stringify({
		hero: { label: 'Weather', value: 'SNOW', sub: 'Tonight, highways slow at dawn' },
		focus: { label: 'Next up', head: '10:30 AM Stacey yoga', sub: 'Leave by 10:15 AM' },
		stats: [
			{ label: 'Outside', value: '34°', note: 'Light snow' },
			{ label: 'Kitchen', value: '69°', note: '38% humidity' },
			{ label: 'Dryer', value: '12:05 PM', note: 'Cycle done' }
		],
		footer: 'Scraper by the door'
	})
);
const status = Number(opt('status', '200'));
const LOG = process.env.MOCK_MODEL_LOG === '1';

const server = http.createServer((req, res) => {
	if (req.method !== 'POST' || !req.url?.includes('/api/chat')) {
		res.writeHead(404).end('{}');
		return;
	}
	let body = '';
	req.on('data', (c) => (body += c));
	req.on('end', () => {
		if (LOG) console.error('mock-model request:', body);
		res.writeHead(status, { 'Content-Type': 'application/json' });
		res.end(JSON.stringify(status === 200 ? { message: { content: answer } } : { error: 'nope' }));
	});
});
server.listen(port, '127.0.0.1', () => {
	const p = server.address().port;
	console.log(`ready ${p}`);
});
