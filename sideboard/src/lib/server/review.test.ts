/**
 * R11, fix worker S: one test group per confirmed review finding (S1 to S14).
 * S2 also has tests in sse.test.ts and routes.test.ts, S8 in demo.test.ts and S15 in options.test.ts.
 * Synthetic data only. No test here can reach a network: `fetch` is always stubbed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildAmbient, nextEvent } from '#lib/server/ambient.ts';
import { logClockMode } from '#lib/server/clock.ts';
import { loadConfigFrom, normalizeConfig } from '#lib/server/config.ts';
import { ha, haBase, haConfigured, resetHa } from '#lib/server/ha.ts';
import { LANG, getHour12, getLang, getLocale, resolveLocale } from '#lib/server/i18n.ts';
import { iconPath } from '#lib/server/icons.ts';
import { actNowPaint, buildLayout } from '#lib/server/layout.ts';
import { optionsToConfig } from '#lib/server/options.ts';
import { PAINT_SENTENCES } from '#lib/server/paint-strings.ts';
import { fetchHaMeta, pollBins, pollStates, startBackend, stopPolling } from '#lib/server/pollers.ts';
import { S, applyStatesPoll, getHaLink, getTz, isMetaLoaded, setMetaForTest } from '#lib/server/state.ts';
import { ID, baselineStates, hours as hoursMs, setState, testConfig } from '#lib/server/tiers/fixtures.ts';
import { dayPartOf } from '#lib/server/tiers/helpers.ts';
import { computeTiers } from '#lib/server/tiers/index.ts';
import { TIER_STRINGS } from '#lib/server/tiers/strings.ts';
import { calEvent, haState, setup, teardown } from '#lib/server/test-helpers.ts';
import { buildLegacy, buildViewmodel, screen } from '#lib/server/viewmodel.ts';
import type { AddonOptions, Config, Tiers } from '#lib/types.ts';
import { emptyAmbient } from '#lib/server/ambient.ts';

const NOW = '2026-03-11T19:00:00Z'; // 13:00 in Denver
const TOKEN_WITH_NEWLINE = 'abcSECRETdef\nghiSECRETjkl';

let logs: string[] = [];
function captureLogs() {
	logs = [];
	for (const m of ['log', 'error', 'warn', 'info'] as const) {
		vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
			logs.push(args.map((a) => (a instanceof Error ? a.message : String(a))).join(' '));
		});
	}
}

beforeEach(() => {
	captureLogs();
});
afterEach(() => {
	stopPolling();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	teardown();
});

// ---------------------------------------------------------------- S1
describe('S1: the token never reaches a message or a log', () => {
	it('a token with a line break is rejected at resolve time: HA is not configured, nothing is fetched', async () => {
		setup({ now: NOW });
		const fetchSpy = vi.fn();
		vi.stubGlobal('fetch', fetchSpy);
		process.env.HA_LL_ACCESS_TOKEN = TOKEN_WITH_NEWLINE;
		resetHa();
		expect(haConfigured()).toBe(false);
		await expect(ha('/api/states')).rejects.toThrow('HA not configured');
		expect(fetchSpy).not.toHaveBeenCalled();
		const all = logs.join('\n') + JSON.stringify(buildViewmodel());
		expect(all).not.toContain('SECRET');
		expect(logs.filter((l) => /token/i.test(l))).toHaveLength(1);
	});

	it('the board reports Home Assistant as not answering for such a token', () => {
		setup({ now: NOW });
		process.env.HA_LL_ACCESS_TOKEN = TOKEN_WITH_NEWLINE;
		resetHa();
		expect(getHaLink().offline).toBe(true);
	});

	it('a fetch error that quotes the whole header is rethrown without the token', async () => {
		setup({ now: NOW });
		process.env.HA_LL_ACCESS_TOKEN = 'plain-secret-token';
		resetHa();
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init: RequestInit) => {
				const auth = (init.headers as Record<string, string>).Authorization;
				throw new TypeError(`Headers.append: "${auth}" is an invalid header value`);
			})
		);
		let message = '';
		try {
			await ha('/api/states');
		} catch (err) {
			message = (err as Error).message;
		}
		expect(message).not.toBe('');
		expect(message).not.toContain('plain-secret-token');
		expect(message).toContain('HA request failed');
	});

	it('a poll that fails this way stores no token in lastError or in any log line', async () => {
		setup({ now: NOW });
		process.env.HA_LL_ACCESS_TOKEN = 'plain-secret-token';
		resetHa();
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init: RequestInit) => {
				throw new TypeError(`bad ${(init.headers as Record<string, string>).Authorization}`);
			})
		);
		await startBackend();
		expect(S.lastError ?? '').not.toContain('plain-secret-token');
		expect(logs.join('\n')).not.toContain('plain-secret-token');
	});
});

// ---------------------------------------------------------------- S2 (hub tests are in sse.test.ts and routes.test.ts)

// ---------------------------------------------------------------- S3
describe('S3: a bad language tag never throws', () => {
	for (const tag of ['en-', '-', '1-2', 'e', 'es-', 'x--y', 'constructor', '__proto__']) {
		it(`resolveLocale(${JSON.stringify(tag)}) falls back to the table's own locale`, () => {
			setup();
			const auto = { language: tag, timeFormat: 'auto' };
			expect(() => resolveLocale(null, auto)).not.toThrow();
			expect(() => new Intl.DateTimeFormat(getLocale())).not.toThrow();
			expect(getLang()).toBe(LANG[getLang().locale.slice(0, 2)]);
			expect(typeof getHour12()).toBe('boolean');
		});
	}

	it('a bad tag from Home Assistant falls back too', () => {
		setup();
		expect(() => resolveLocale('es-', { language: null, timeFormat: 'auto' })).not.toThrow();
		expect(getLocale()).toBe('es-MX');
	});

	it('a good full tag is kept as before', () => {
		setup();
		resolveLocale('en-GB', { language: null, timeFormat: 'auto' });
		expect(getLocale()).toBe('en-gb');
	});
});

// ---------------------------------------------------------------- S4
describe('S4: day part times are validated', () => {
	const DEFAULTS = { morningStart: '05:30', morningEnd: '09:30', eveningStart: '16:30', eveningEnd: '22:30' };

	it('normalizeConfig keeps good times, including H:MM, and defaults the rest per key', () => {
		const bad: unknown[] = [5, '', '  ', null, true, '5', '5:3', '24:01', '24:30', '25:00', '12:60', '12:5', 'aa:bb', ' 5:30', '05:30 ', {}, []];
		for (const v of bad) {
			const c = normalizeConfig({ dayparts: { morningStart: v as never, eveningEnd: '23:15' } });
			expect(c.dayparts.morningStart, String(JSON.stringify(v))).toBe('05:30');
			expect(c.dayparts.eveningEnd).toBe('23:15');
		}
		const good = normalizeConfig({
			dayparts: { morningStart: '5:30', morningEnd: '00:00', eveningStart: '23:59', eveningEnd: '0:05' }
		});
		expect(normalizeConfig({ dayparts: { eveningEnd: '24:00' } }).dayparts.eveningEnd).toBe('24:00');
		expect(optionsToConfig({ evening_end: '24:00' } as unknown as AddonOptions).dayparts?.eveningEnd).toBe('24:00');
		expect(good.dayparts).toMatchObject({
			morningStart: '5:30',
			morningEnd: '00:00',
			eveningStart: '23:59',
			eveningEnd: '0:05'
		});
	});

	it('the options mapper does the same', () => {
		const c = optionsToConfig({
			morning_start: 5,
			morning_end: '',
			evening_start: '25:00',
			evening_end: '8:15'
		} as unknown as AddonOptions);
		expect(c.dayparts).toMatchObject({
			morningStart: '05:30',
			morningEnd: '09:30',
			eveningStart: '16:30',
			eveningEnd: '8:15'
		});
	});

	it('an evening that ends at 24:00 runs to midnight: evening at 23:59, night at 00:00', () => {
		const dayparts = { ...DEFAULTS, eveningEnd: '24:00' };
		setup({ tz: 'UTC', now: '2026-03-11T23:59:00Z', config: { dayparts } });
		expect(screen()).toBe('evening');
		setup({ tz: 'UTC', now: '2026-03-12T00:00:00Z', config: { dayparts } });
		expect(screen()).toBe('night');
		expect(dayPartOf(23 * 60 + 59, dayparts)).toBe('evening');
		expect(dayPartOf(0, dayparts)).toBe('night');
	});

	it('a numeric morningStart no longer stops frames: the viewmodel builds and the screen is a real one', () => {
		setup({ now: NOW, config: { dayparts: { morningStart: 5 as never, eveningStart: '' as never } } });
		expect(() => buildViewmodel()).not.toThrow();
		expect(screen()).toBe('ambient');
	});

	it('a blank time does not pin the board to the night screen', () => {
		setup({ now: NOW, config: { dayparts: { ...DEFAULTS, morningEnd: '' as never } } });
		expect(screen()).not.toBe('night');
	});
});

// ---------------------------------------------------------------- S5
describe('S5: screen() and the night rule share one wrap-aware day part', () => {
	const PARTS = [
		{ name: 'normal', dp: { morningStart: '05:30', morningEnd: '09:30', eveningStart: '16:30', eveningEnd: '22:30' } },
		{ name: 'evening wraps midnight', dp: { morningStart: '05:30', morningEnd: '09:30', eveningStart: '20:00', eveningEnd: '01:00' } },
		{ name: 'morning wraps midnight', dp: { morningStart: '22:00', morningEnd: '03:00', eveningStart: '16:30', eveningEnd: '21:00' } },
		{ name: 'morning wraps, short night before it', dp: { morningStart: '23:00', morningEnd: '02:00', eveningStart: '18:00', eveningEnd: '22:00' } }
	];

	it('overlapping morning and evening: night stays night, the overlap is morning', () => {
		const dp = { morningStart: '05:30', morningEnd: '12:00', eveningStart: '11:00', eveningEnd: '22:30' };
		const at = (h: number, mi: number) => dayPartOf(h * 60 + mi, dp);
		expect(at(23, 0)).toBe('night');
		expect(at(2, 0)).toBe('night');
		expect(at(11, 30)).toBe('morning');
		expect(at(12, 30)).toBe('evening');
		setup({ tz: 'UTC', now: '2026-03-11T23:00:00Z', config: { dayparts: dp } });
		expect(screen()).toBe('night');
		setup({ tz: 'UTC', now: '2026-03-12T02:00:00Z', config: { dayparts: dp } });
		expect(screen()).toBe('night');
		setup({ tz: 'UTC', now: '2026-03-11T11:30:00Z', config: { dayparts: dp } });
		expect(screen()).toBe('morning');
		setup({ tz: 'UTC', now: '2026-03-11T12:30:00Z', config: { dayparts: dp } });
		expect(screen()).toBe('evening');
	});

	it('an evening of 20:00 to 01:00 is the evening screen, not the night one', () => {
		setup({ now: '2026-03-12T04:00:00Z', config: { dayparts: PARTS[1].dp } }); // 22:00 local
		expect(screen()).toBe('evening');
		setup({ now: '2026-03-12T07:30:00Z', config: { dayparts: PARTS[1].dp } }); // 01:30 local
		expect(screen()).toBe('night');
	});

	for (const { name, dp } of PARTS) {
		it(`for every minute of the day, screen() is night exactly when the tiers night rule is true (${name})`, () => {
			const cfg: Config = { ...testConfig(), dayparts: { ...dp, dayShows: 'ambient' } };
			setup({ tz: 'UTC', config: { dayparts: { ...dp, dayShows: 'ambient' } } });
			const midnight = Date.parse('2026-03-11T00:00:00Z');
			let nights = 0;
			for (let minute = 0; minute < 1440; minute++) {
				const at = new Date(midnight + minute * 60_000);
				process.env.SIDEBOARD_NOW = at.toISOString();
				const states = baselineStates(at);
				setState(states, ID.frontDoor, 'on', at);
				const tiers = computeTiers(states, cfg, at, { tz: 'UTC' });
				const nightByTiers = tiers.actNow.some((i) => i.kind === 'door_open');
				const nightByScreen = screen() === 'night';
				if (nightByScreen !== nightByTiers) throw new Error(`disagree at minute ${minute}`);
				if (nightByScreen) nights++;
				// The one function both use.
				expect(dayPartOf(minute, dp) === 'night').toBe(nightByScreen);
			}
			expect(nights).toBeGreaterThan(0);
			expect(nights).toBeLessThan(1440);
		});
	}
});

// ---------------------------------------------------------------- S6
describe('S6: an answer that is not a list is a failed states poll', () => {
	function answer(body: unknown) {
		vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })));
	}

	for (const body of [{}, null, 'oops', 42, { message: 'no' }]) {
		it(`a 200 with ${JSON.stringify(body)} is counted, three in a row trip ha_offline`, async () => {
			setup({ now: NOW });
			answer(body);
			for (let i = 0; i < 3; i++) await expect(pollStates()).rejects.toThrow();
			expect(S.statesFailures).toBe(3);
			expect(S.haOk).toBe(false);
			expect(getHaLink().offline).toBe(true);
		});
	}

	it('a list with a null or malformed element still applies the good entries', () => {
		setup({ now: NOW });
		applyStatesPoll([
			null as never,
			{} as never,
			{ entity_id: 7 } as never,
			haState('binary_sensor.test_leak_garage', 'off')
		]);
		expect(Object.keys(S.entities)).toEqual(['binary_sensor.test_leak_garage']);
		expect(S.haOk).toBe(true);
	});

	it('one good poll after bad answers clears the count', async () => {
		setup({ now: NOW });
		answer({});
		await expect(pollStates()).rejects.toThrow();
		answer([haState('binary_sensor.test_leak_garage', 'off')]);
		await pollStates();
		expect(S.statesFailures).toBe(0);
		expect(S.haOk).toBe(true);
	});
});

// ---------------------------------------------------------------- S7
describe('S7: a mistyped SIDEBOARD_CONFIG does not fall through to local.config.json', () => {
	it('boots on defaults, logs one clear line and never reads local.config.json', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-s7-'));
		try {
			fs.writeFileSync(
				path.join(dir, 'local.config.json'),
				JSON.stringify({ haUrl: 'http://192.0.2.1:8123', entities: { weather: 'weather.test_local' } })
			);
			const c = loadConfigFrom({
				optionsPath: path.join(dir, 'no-options.json'),
				configPath: path.join(dir, 'nonexistent.json'),
				searchDirs: [dir]
			});
			expect(c).toEqual(normalizeConfig({}));
			expect(c.haUrl).toBeNull();
			expect(c.entities.weather).toBeNull();
			const lines = logs.filter((l) => l.includes('SIDEBOARD_CONFIG'));
			expect(lines).toHaveLength(1);
			expect(lines[0]).toContain('nonexistent.json');
			expect(logs.filter((l) => /^No \/data|local\.config\.json found/.test(l))).toEqual([]);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it('an invalid (unparseable) named file does the same', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-s7-'));
		try {
			fs.writeFileSync(path.join(dir, 'local.config.json'), JSON.stringify({ haUrl: 'http://192.0.2.1:8123' }));
			fs.writeFileSync(path.join(dir, 'bad.json'), '{ not json');
			const c = loadConfigFrom({
				optionsPath: path.join(dir, 'no-options.json'),
				configPath: path.join(dir, 'bad.json'),
				searchDirs: [dir]
			});
			expect(c.haUrl).toBeNull();
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it('with no SIDEBOARD_CONFIG the local file is still used', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-s7-'));
		try {
			fs.writeFileSync(path.join(dir, 'local.config.json'), JSON.stringify({ haUrl: 'http://192.0.2.1:8123' }));
			const c = loadConfigFrom({ optionsPath: path.join(dir, 'x.json'), configPath: null, searchDirs: [dir] });
			expect(c.haUrl).toBe('http://192.0.2.1:8123');
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});

// ---------------------------------------------------------------- S9
describe('S9: maxAlerts below 1 means 3', () => {
	it('normalizeConfig', () => {
		for (const v of [0, -2, 0.5, 'abc', null, undefined, NaN]) {
			expect(normalizeConfig({ maxAlerts: v as never }).maxAlerts, String(v)).toBe(3);
		}
		expect(normalizeConfig({ maxAlerts: 1 }).maxAlerts).toBe(1);
		expect(normalizeConfig({ maxAlerts: 5 }).maxAlerts).toBe(5);
	});

	it('actNowPaint shows lines for 0, negative and NaN', () => {
		const items = [1, 2, 3, 4, 5].map((n) => ({ id: `i${n}`, text: `Item ${n}` }));
		for (const max of [0, -1, 0.9, NaN, Infinity]) {
			const p = actNowPaint(items, max, '+{n} more');
			expect(p.lines, String(max)).toHaveLength(3);
			expect(p.more).toBe('+2 more');
		}
		expect(actNowPaint(items, 1, '+{n} more').lines).toHaveLength(1);
		expect(actNowPaint(items, 2.9, '+{n} more').lines).toHaveLength(2);
	});
});

// ---------------------------------------------------------------- S10
describe('S10: a freeze or heat warning highlights the temperature tile', () => {
	function paintFor(tiers: Tiers) {
		setup({ now: NOW });
		return buildLayout(buildLegacy(), emptyAmbient(), tiers).morning.tempAlerting;
	}
	const warning = (text: string): Tiers => ({
		emergency: [],
		actNow: [{ id: `nws:${text}`, kind: 'weather_warning', text }]
	});

	it('is true for freeze, frost, cold, winter and heat warnings, any case', () => {
		for (const t of [
			'Freeze Warning until 9:15 PM',
			'Frost Advisory',
			'Extreme Cold Warning',
			'Winter Storm Warning until 6:00 AM',
			'Excessive HEAT Warning'
		]) {
			expect(paintFor(warning(t)), t).toBe(true);
		}
	});

	it('is false for other warnings and for no items', () => {
		expect(paintFor(warning('Severe Thunderstorm Warning until 9:15 PM'))).toBe(false);
		expect(paintFor({ emergency: [], actNow: [] })).toBe(false);
	});

	it('is still true for temp_low, and a heat word on another kind does not count', () => {
		expect(paintFor({ emergency: [], actNow: [{ id: 'temp_low', kind: 'temp_low', text: 'House is cold: 49°F' }] })).toBe(true);
		expect(paintFor({ emergency: [], actNow: [{ id: 'x', kind: 'door_open', text: 'Door open: heat room' }] })).toBe(false);
	});
});

// ---------------------------------------------------------------- S11
describe('S11: no sensor_silent items while Home Assistant is offline', () => {
	const at = new Date('2026-03-11T19:00:00Z');
	function tiers(haOffline: boolean) {
		const states = baselineStates(at);
		// The CO sensor last reported ten hours ago: past the 6 hour limit.
		setState(states, ID.co, '0', at, { ageMs: hoursMs(10) });
		// And one safety sensor is unavailable, which must still show.
		setState(states, ID.leakMeter, 'unavailable', at);
		return computeTiers(states, testConfig(), at, { tz: 'America/Denver', haOffline });
	}

	it('while online the silent sensor is raised', () => {
		expect(tiers(false).actNow.map((i) => i.kind)).toEqual(['sensor_unavailable', 'sensor_silent']);
	});

	it('while offline only ha_offline and the other health items remain', () => {
		const kinds = tiers(true).actNow.map((i) => i.kind);
		expect(kinds).toEqual(['ha_offline', 'sensor_unavailable']);
	});
});

// ---------------------------------------------------------------- S12
describe('S12: HA meta is fetched again until it has worked once', () => {
	it('retries before each states poll and stops after a success', async () => {
		setup({ now: NOW });
		setMetaForTest({ loaded: false });
		const urls: string[] = [];
		let configOk = false;
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) => {
				urls.push(url.replace('http://127.0.0.1:9', ''));
				if (url.endsWith('/api/config')) {
					if (!configOk) throw new TypeError('fetch failed');
					return new Response(
						JSON.stringify({ time_zone: 'Europe/Paris', unit_system: { temperature: '°C', wind_speed: 'km/h' } }),
						{ status: 200 }
					);
				}
				return new Response('[]', { status: 200 });
			})
		);
		expect(isMetaLoaded()).toBe(false);
		await pollStates();
		expect(urls).toEqual(['/api/config', '/api/states']);
		expect(isMetaLoaded()).toBe(false);
		expect(getTz()).toBe('America/Denver');

		configOk = true;
		urls.length = 0;
		await pollStates();
		expect(urls).toEqual(['/api/config', '/api/states']);
		expect(isMetaLoaded()).toBe(true);
		expect(getTz()).toBe('Europe/Paris');

		urls.length = 0;
		await pollStates();
		expect(urls).toEqual(['/api/states']);
	});

	it('a dead Home Assistant logs the meta failure once, not once per poll', async () => {
		setup({ now: NOW });
		setMetaForTest({ loaded: false });
		vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
		for (let i = 0; i < 3; i++) await fetchHaMeta();
		expect(logs.filter((l) => l.includes('Could not reach HA'))).toHaveLength(1);
	});

	it('does not ask when Home Assistant is not configured', async () => {
		setup({ now: NOW, haConfigured: false });
		setMetaForTest({ loaded: false });
		const f = vi.fn(async () => new Response('[]'));
		vi.stubGlobal('fetch', f);
		await expect(pollStates()).rejects.toThrow('HA not configured');
		expect(f).not.toHaveBeenCalled();
	});
});

// ---------------------------------------------------------------- S13
describe('S13: one network blip does not wipe the bins line', () => {
	const bins = [{ when: '2026-03-12T06:00:00.000Z', kind: 'trash' }];

	it('a network error keeps the last list and still rethrows', async () => {
		setup({ now: NOW });
		S.binsEvents = [...bins];
		vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
		await expect(pollBins()).rejects.toThrow();
		expect(S.binsEvents).toEqual(bins);
	});

	it('an HTTP 404, 400 or 500 is the 1.x "no bins": the list is emptied', async () => {
		for (const status of [404, 400, 500]) {
			setup({ now: NOW });
			S.binsEvents = [...bins];
			vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status })));
			await expect(pollBins()).resolves.toBeUndefined();
			expect(S.binsEvents, String(status)).toEqual([]);
		}
	});

	it('a good answer replaces the list, and a malformed one keeps it', async () => {
		setup({ now: NOW });
		S.binsEvents = [{ when: '2020-01-01T00:00:00.000Z', kind: 'old' }];
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				new Response(JSON.stringify([{ summary: 'Trash day', start: { date: '2026-03-12' } }]), { status: 200 })
			)
		);
		await pollBins();
		expect(S.binsEvents).toEqual([{ when: '2026-03-12T06:00:00.000Z', kind: 'trash' }]);
		vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
		await expect(pollBins()).rejects.toThrow();
		expect(S.binsEvents).toEqual([{ when: '2026-03-12T06:00:00.000Z', kind: 'trash' }]);
	});

	it('with no bins source configured the list is empty', async () => {
		setup({ now: NOW, config: { entities: { binsSource: null } } });
		S.binsEvents = [...bins];
		await pollBins();
		expect(S.binsEvents).toEqual([]);
	});
});

// ---------------------------------------------------------------- S14
describe('S14: the small ones', () => {
	it('ha.ts strips trailing slashes from HA_URL and from haUrl', () => {
		setup({ now: NOW });
		process.env.HA_URL = 'http://127.0.0.1:9///';
		resetHa();
		expect(haBase()).toBe('http://127.0.0.1:9/api');
		process.env.HA_URL = '';
		setup({ now: NOW, config: { haUrl: 'http://127.0.0.1:8123//' } });
		process.env.HA_URL = '';
		resetHa();
		expect(haBase()).toBe('http://127.0.0.1:8123/api');
	});

	it('iconPath: a name that is an Object.prototype key gives the fallback pin', () => {
		const pin = iconPath('map-marker');
		for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'mdi:constructor']) {
			expect(iconPath(name), name).toBe(pin);
		}
		expect(iconPath('mdi:home')).not.toBe(pin);
	});

	it('nextEvent: an event with an empty name paints the clock alone', () => {
		setup({ now: NOW });
		S.calToday = [calEvent('', '2026-03-11T21:30:00Z'), calEvent('   ', '2026-03-11T22:30:00Z')];
		expect(nextEvent()?.text).toBe('3:30 PM');
		expect(buildAmbient().next?.text).toBe('3:30 PM');
		S.calToday = [calEvent('Dentist', '2026-03-11T21:30:00Z')];
		expect(nextEvent()?.text).toBe('3:30 PM · Dentist');
	});

	describe('clock', () => {
		it('logs one line when the clock is frozen, none per call', () => {
			setup({ now: NOW });
			logs = [];
			logClockMode();
			expect(logs).toEqual(['clock frozen at 2026-03-11T19:00:00.000Z']);
			buildViewmodel();
			buildViewmodel();
			expect(logs).toHaveLength(1);
		});

		it('logs one line when SIDEBOARD_NOW is set but is not a date', () => {
			setup();
			process.env.SIDEBOARD_NOW = 'next tuesday';
			logs = [];
			logClockMode();
			expect(logs).toHaveLength(1);
			expect(logs[0]).toContain('SIDEBOARD_NOW');
			expect(logs[0]).toContain('not a date');
		});

		it('is silent when SIDEBOARD_NOW is unset', () => {
			setup();
			logs = [];
			logClockMode();
			expect(logs).toEqual([]);
		});

		it('startBackend calls it once', async () => {
			setup({ now: NOW });
			vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })));
			logs = [];
			await startBackend();
			expect(logs.filter((l) => l.startsWith('clock frozen at'))).toHaveLength(1);
		});
	});

	describe('Spanish articles', () => {
		it('warningUntil: "la" for the one o\'clock hour, "las" otherwise', () => {
			const w = TIER_STRINGS.es.warningUntil;
			expect(w('Aviso', '9:15 PM')).toBe('Aviso hasta las 9:15 PM');
			expect(w('Aviso', '1:15 PM')).toBe('Aviso hasta la 1:15 PM');
			expect(w('Aviso', '12:15 PM')).toBe('Aviso hasta las 12:15 PM');
			expect(w('Aviso', '13:15')).toBe('Aviso hasta las 13:15');
			expect(w('Aviso', '1:05')).toBe('Aviso hasta la 1:05');
			expect(TIER_STRINGS.en.warningUntil('Warning', '1:15 PM')).toBe('Warning until 1:15 PM');
		});

		it('umbrellaFrom and nightUntil', () => {
			const s = PAINT_SENTENCES.es;
			expect(s.umbrellaFrom('1')).toBe('Paraguas también, lluvia desde la 1.');
			expect(s.umbrellaFrom('5')).toBe('Paraguas también, lluvia desde las 5.');
			expect(s.umbrellaFrom('11')).toBe('Paraguas también, lluvia desde las 11.');
			expect(s.nightUntil('Lluvia', '1')).toBe('Lluvia hasta la 1');
			expect(s.nightUntil('Lluvia', '2')).toBe('Lluvia hasta las 2');
			expect(PAINT_SENTENCES.en.nightUntil('Rain', '1')).toBe('Rain until 1');
		});

		it('the 1.x LANG tables are untouched', () => {
			expect(LANG.es.umbrellaFrom('1')).toBe('Paraguas también — lluvia desde las 1.');
			expect(LANG.es.nightUntil('Lluvia', '1')).toBe('Lluvia hasta las 1');
			expect(LANG.es.alertUntil('Aviso', '1:15 PM')).toBe('Aviso hasta 1:15 PM');
		});
	});
});
