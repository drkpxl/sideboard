#!/usr/bin/env node
// Mock Ollama chat endpoint for the v3 e2e. Answers a composition with one
// hero and stats, echoes nothing from the request. Logs each request body to
// stderr when MOCK_MODEL_LOG=1 so a test can assert what left the process.
//
//   node sideboard/test/mock-model.mjs --port 0     (prints "ready <port>")
//   ... --answer '{"cards": [...]}'                (default answer)
//   ... --status 500                               (answer with that status)
import http from 'node:http';

const args = process.argv.slice(2);
const opt = (name, fallback = null) => {
	const i = args.indexOf(`--${name}`);
	return i < 0 ? fallback : args[i + 1] ?? fallback;
};
const port = Number(opt('port', '0'));
const answer = opt('answer', JSON.stringify({
	cards: [
		{ role: 'hero', head: 'SNOW', sub: 'Tonight, highways slow at dawn', label: '' },
		{ role: 'stat', head: '34F', sub: '', label: 'Outside' },
		{ role: 'stat', head: '69F', sub: '', label: 'Kitchen' },
		{ role: 'stat', head: '10:30', sub: '', label: 'Yoga' },
		{ role: 'line', head: 'Dryer done at 12:05', sub: '', label: '' }
	],
	footer: 'Scraper by the door'
}));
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
