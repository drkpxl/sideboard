#!/usr/bin/env node
// Mock Home Assistant for Sideboard tests. Synthetic data only, no real household values.
//
//   node sideboard/test/mock-ha.mjs --scenario <name> --port <n>
//   node sideboard/test/mock-ha.mjs --scenario <name> --describe   (print what differs from baseline, exit)
//   node sideboard/test/mock-ha.mjs --list                         (print scenario names, exit)
//
// Binds 127.0.0.1 and prints a line containing "ready" once listening (use --port 0
// for any free port: the line names the port). "Now" is SIDEBOARD_NOW (ISO instant)
// or the real clock. Any bearer token is accepted, a missing one gets 401 like real
// HA. MOCK_HA_LOG=1 logs each request to stderr. GET /__mock/requests lists what was
// served, what was unknown and what was a bad request; an unknown path answers 404 with a
// JSON body. Like real HA, the two service calls that return data (weather.get_forecasts,
// todo.get_items) answer 400 unless the query has return_response, and the request is
// listed under "bad".

import http from 'node:http';
import {
  SCENARIO_NAMES, buildWorld, describeScenario, apiConfig, renderStates,
  calendarEvents, forecast, todoItems, historyFor,
} from './fixtures/scenarios.mjs';

function fail(msg) {
  console.error(`mock-ha: ${msg}`);
  process.exit(2);
}

const args = process.argv.slice(2);
const opt = name => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? null : args[i + 1] ?? '';
};
if (args.includes('--list')) { console.log(SCENARIO_NAMES.join('\n')); process.exit(0); }

const scenario = opt('scenario');
if (!scenario) fail(`--scenario <name> is required. Known: ${SCENARIO_NAMES.join(', ')}`);
if (!SCENARIO_NAMES.includes(scenario)) fail(`unknown scenario "${scenario}". Known: ${SCENARIO_NAMES.join(', ')}`);

const nowMs = process.env.SIDEBOARD_NOW ? Date.parse(process.env.SIDEBOARD_NOW) : Date.now();
if (!Number.isFinite(nowMs)) fail(`SIDEBOARD_NOW is not an ISO instant: "${process.env.SIDEBOARD_NOW}"`);

if (args.includes('--describe')) {
  console.log(`${scenario}: ${describeScenario(scenario, nowMs)}`);
  process.exit(0);
}

const portArg = opt('port');
if (portArg === null || !/^\d+$/.test(portArg)) fail('--port <n> is required (0 picks a free port)');
const port = Number(portArg);

// "Now" is fixed at start, so every response in one run agrees with the clock the
// apps were given. Without SIDEBOARD_NOW the world is built at start and reused.
const world = buildWorld(scenario, nowMs);
const LOG = process.env.MOCK_HA_LOG === '1';

const counts = {};      // "METHOD /path" -> successful (200) hits
const unknown = [];     // unique "METHOD /path", in first-seen order
const bad = [];         // "METHOD /path?query: why", one per request refused as malformed
const recent = [];      // last 500 "METHOD /path?query"
let unauthorized = 0;

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('body is not JSON')); }
    });
    req.on('error', reject);
  });
}

const parseTime = v => {
  const ms = Date.parse(String(v ?? '').replace(' ', '+'));
  return Number.isFinite(ms) ? ms : null;
};

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://mock');
  const key = `${req.method} ${u.pathname}`;
  if (u.pathname === '/__mock/requests') {
    json(res, 200, {
      scenario, now: new Date(nowMs).toISOString(),
      served: Object.keys(counts), counts, unknown, bad, unauthorized, recent,
    });
    return;
  }
  if (LOG) console.error(`${req.method} ${req.url}`);
  res.on('finish', () => { if (res.statusCode === 200) counts[key] = (counts[key] || 0) + 1; });
  recent.push(`${req.method} ${u.pathname}${u.search}`);
  if (recent.length > 500) recent.shift();
  const notFound = why => {
    if (!unknown.includes(key)) unknown.push(key);
    json(res, 404, { message: `mock-ha: ${why}`, path: u.pathname });
  };

  if (!/^Bearer \S+/.test(req.headers.authorization || '')) {
    unauthorized++;
    json(res, 401, { message: '401: Unauthorized' });
    return;
  }

  // Real HA answers 400 to a service call that returns data when return_response is missing.
  const needsReturnResponse = () => {
    if (u.searchParams.has('return_response')) return false;
    bad.push(`${req.method} ${u.pathname}${u.search}: missing return_response`);
    json(res, 400, { message: `mock-ha: ${u.pathname} requires return_response in the query string` });
    return true;
  };

  try {
    const p = u.pathname;
    if (req.method === 'GET' && p === '/api/config') return json(res, 200, apiConfig());
    if (req.method === 'GET' && p === '/api/states') return json(res, 200, renderStates(world));

    let m = p.match(/^\/api\/calendars\/([^/]+)$/);
    if (req.method === 'GET' && m) {
      const id = decodeURIComponent(m[1]);
      const start = parseTime(u.searchParams.get('start'));
      const end = parseTime(u.searchParams.get('end'));
      if (start === null || end === null) return json(res, 400, { message: 'start and end must be ISO times' });
      const events = calendarEvents(world, id, start, end);
      return events ? json(res, 200, events) : notFound(`no calendar ${id}`);
    }

    if (req.method === 'POST' && p === '/api/services/weather/get_forecasts') {
      if (needsReturnResponse()) return;
      const body = await readBody(req);
      const known = world.entities[body.entity_id] && String(body.entity_id).startsWith('weather.');
      const list = known ? forecast(world, body.type) : null;
      if (!list) return notFound(`no weather entity ${body.entity_id} or bad type ${body.type}`);
      return json(res, 200, { changed_states: [], service_response: { [body.entity_id]: { forecast: list } } });
    }

    if (req.method === 'POST' && p === '/api/services/todo/get_items') {
      if (needsReturnResponse()) return;
      const body = await readBody(req);
      const items = todoItems(world, body.entity_id, body.status);
      if (!items) return notFound(`no todo entity ${body.entity_id}`);
      return json(res, 200, { changed_states: [], service_response: { [body.entity_id]: { items } } });
    }

    m = p.match(/^\/api\/history\/period\/([^/]+)$/);
    if (req.method === 'GET' && m) {
      const since = parseTime(decodeURIComponent(m[1]));
      const id = u.searchParams.get('filter_entity_id');
      if (since === null || !id) return json(res, 400, { message: 'need a start time and filter_entity_id' });
      return json(res, 200, historyFor(world, id, since));
    }

    return notFound('unknown path');
  } catch (err) {
    json(res, 400, { message: `mock-ha: ${err.message}` });
  }
});

function stop() {
  server.closeAllConnections?.();
  server.close();
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

server.on('error', err => fail(`cannot listen on 127.0.0.1:${port}: ${err.message}`));
server.listen(port, '127.0.0.1', () => {
  const { port: actual } = server.address();
  console.log(`mock-ha ready: scenario=${scenario} now=${new Date(nowMs).toISOString()} http://127.0.0.1:${actual}`);
});
