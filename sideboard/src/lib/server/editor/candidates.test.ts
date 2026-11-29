import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildCandidates, buildContext, cleanText, inputHash, plainCondition } from '#lib/server/editor/candidates.ts';
import { resetMemory } from '#lib/server/editor/memory.ts';
import { S, trackedIds } from '#lib/server/state.ts';
import { calEvent, forecast, haState, putStates, setup, teardown } from '#lib/server/test-helpers.ts';
import type { Tiers } from '#lib/types.ts';

// Wednesday 2026-03-11, 13:00 in Denver (MDT, UTC-6).
const NOW = '2026-03-11T19:00:00Z';
const NO_TIERS: Tiers = { emergency: [], actNow: [] };

const WIND_WARNING = 'Wind Warning until 7:00 PM';
const WIND_ID = 'nws:Wind Warning:2026-03-12T01:00:00+00:00';

function populate(config: Record<string, unknown> = {}) {
	setup({
		now: NOW,
		config: {
			newsFeeds: ['event.test_headlines', 'sensor.test_news_titles'],
			entities: { nwsAlertEntity: 'sensor.test_nws_alerts' },
			...config
		}
	});
	resetMemory();
	putStates(
		haState('weather.test_home', 'partlycloudy', { temperature: 61, temperature_unit: '\u00b0F' }),
		haState('sensor.test_outdoor_temperature', '57', { unit_of_measurement: '\u00b0F' }),
		haState('sensor.test_kitchen_temperature', '68', { unit_of_measurement: '\u00b0F' }),
		haState('sensor.test_kitchen_humidity', '35', { unit_of_measurement: '%' }),
		haState('sensor.test_outdoor_aqi', '40'),
		haState('sensor.test_kitchen_aqi', '12'),
		haState('sensor.test_energy_today', '8.4', { unit_of_measurement: 'kWh' }),
		haState('sensor.test_water_today', '120.2', { unit_of_measurement: 'gal' }),
		haState('event.test_headlines', '2026-03-11T18:40:00+00:00', {
			title: 'Test town council approves new library hours',
			link: 'https://example.test/news/1',
			event_type: 'feedreader'
		}),
		haState('sensor.test_news_titles', '2', { titles: ['Test road work closes Main Street', 'Test bus route changes'] }),
		haState('sensor.test_nws_alerts', '2', {
			Alerts: [
				{ Event: 'Wind Warning', Severity: 'Severe', Status: 'Actual', Ends: '2026-03-12T01:00:00+00:00' },
				{ Event: 'Frost Advisory', Severity: 'Minor', Status: 'Actual', Ends: '2026-03-12T14:00:00+00:00' },
				{ Event: 'Old Statement', Severity: 'Minor', Status: 'Test', Ends: '2026-03-12T14:00:00+00:00' }
			]
		})
	);
	S.hourly = [
		forecast('2026-03-11T19:00:00Z', { precipitation_probability: 20, condition: 'cloudy' }),
		forecast('2026-03-11T22:00:00Z', { precipitation_probability: 70, condition: 'rainy' })
	];
	S.daily = [
		forecast('2026-03-11T18:00:00Z', { temperature: 62, templow: 40, precipitation_probability: 70 }),
		forecast('2026-03-12T18:00:00Z', { temperature: 55, templow: 38, condition: 'rainy', precipitation_probability: 60 })
	];
	S.calToday = [
		calEvent('Earlier meeting', '2026-03-11T16:00:00Z'),
		calEvent('Dentist appointment', '2026-03-11T21:30:00Z'),
		calEvent('Team practice', '2026-03-11T23:30:00Z'),
		calEvent('Piano', '2026-03-12T01:00:00Z'),
		calEvent('Late call', '2026-03-12T02:00:00Z')
	];
	S.calTomorrow = [calEvent('Library visit', '2026-03-12T14:30:00Z')];
	S.gasToday = { value: 1.26, unit: 'therm' };
}

beforeEach(() => populate());
afterEach(teardown);

const byKind = (kind: string) => buildCandidates(NO_TIERS).filter((c) => c.kind === kind);
const ids = (list: { id: string }[]) => list.map((c) => c.id);

describe('the four kinds', () => {
	it('builds weather: now, rain, tonight, tomorrow and the alert that is not an Act now line', () => {
		const w = byKind('weather');
		expect(ids(w).slice(0, 4)).toEqual(['weather:now', 'weather:rain', 'weather:overnight', 'weather:tomorrow']);
		const text = Object.fromEntries(w.map((c) => [c.id, c.text]));
		expect(text['weather:now']).toBe('Right now outside: partly cloudy, 57\u00b0F.');
		expect(text['weather:rain']).toBe('Chance of rain today: 70%, highest around 4pm.');
		expect(text['weather:tomorrow']).toBe('Tomorrow: rain, 38\u00b0F to 55\u00b0F, 60% chance of rain.');
		expect(text['weather:overnight']).toMatch(/^Tonight: .*low 38/);
		const alert = w.find((c) => c.id.startsWith('weather:alert:'));
		expect(alert?.text).toMatch(/^Weather alert: .*(Frost Advisory|Wind Warning).* until \d+:\d\d (AM|PM)\.$/);
	});

	it('builds calendar: the next events today after now, at most three, and the first of tomorrow, with times', () => {
		const c = byKind('calendar');
		expect(c.map((x) => x.text)).toEqual([
			'Today at 3:30 PM: Dentist appointment',
			'Today at 5:30 PM: Team practice',
			'Today at 7:00 PM: Piano',
			'Tomorrow at 8:30 AM: Library visit'
		]);
		expect(c.every((x) => /^calendar:(today|tomorrow):[0-9a-f]{8}$/.test(x.id))).toBe(true);
	});

	it('writes an all day event as all day, and a 24 hour clock when the board uses one', () => {
		S.calToday = [calEvent('School holiday', '2026-03-11', true)];
		S.calTomorrow = [];
		expect(byKind('calendar').map((x) => x.text)).toEqual(['Today, all day: School holiday']);
		populate({ timeFormat: '24' });
		expect(byKind('calendar')[0].text).toBe('Today at 15:30: Dentist appointment');
	});

	it('builds one headline candidate per title, newest first, from both shapes', () => {
		const h = byKind('headline');
		expect(h.map((x) => x.text)).toEqual([
			'Headline: Test town council approves new library hours',
			'Headline: Test road work closes Main Street',
			'Headline: Test bus route changes'
		]);
		expect(h.every((x) => /^headline:[0-9a-f]{8}$/.test(x.id))).toBe(true);
	});

	it('builds house: inside, air and usage', () => {
		const h = byKind('house');
		expect(h.map((x) => [x.id, x.text])).toEqual([
			['house:inside', 'Inside the house: 68\u00b0F, 35% humidity.'],
			['house:air', 'Air quality index: outside 40, inside 12.'],
			['house:usage', 'Used so far today: power 8 kWh, water 120 gal, gas 1 therm.']
		]);
	});

	it('leaves out what it does not know', () => {
		setup({ now: NOW });
		resetMemory();
		expect(buildCandidates(NO_TIERS)).toEqual([]);
	});

	it('has the same ids and texts on a second build of the same state', () => {
		expect(buildCandidates(NO_TIERS)).toEqual(buildCandidates(NO_TIERS));
	});

	it('changes the id of a calendar candidate only when the event changes', () => {
		const before = byKind('calendar')[0].id;
		S.calToday = [...S.calToday, calEvent('Another thing', '2026-03-11T23:45:00Z')];
		expect(byKind('calendar')[0].id).toBe(before);
		S.calToday = [calEvent('Dentist appointment', '2026-03-11T21:45:00Z'), ...S.calToday.slice(2)];
		expect(byKind('calendar')[0].id).not.toBe(before);
	});

	it('gives each candidate a short plain text with no dash and no line break', () => {
		for (const c of buildCandidates(NO_TIERS)) {
			expect(c.text.length, c.id).toBeLessThanOrEqual(200);
			expect(c.text, c.id).not.toMatch(/[\u2013\u2014\n\r]/);
		}
	});
});

describe('what is never a candidate', () => {
	const tiers: Tiers = {
		emergency: [{ id: 'leak:binary_sensor.test_leak_garage', kind: 'leak', text: 'Leak detected: garage' }],
		actNow: [
			{ id: WIND_ID, kind: 'weather_warning', text: WIND_WARNING },
			{ id: 'radon:6', kind: 'radon', text: 'Radon 6.1 pCi/L' }
		]
	} as unknown as Tiers;

	it('leaves out a weather alert that is already an Act now line, and keeps the one that is not', () => {
		const text = JSON.stringify(buildCandidates(tiers));
		expect(text).not.toContain('Wind Warning');
		expect(text).toContain('Frost Advisory');
		// Without the Act now line the same warning is offered again.
		expect(JSON.stringify(buildCandidates(NO_TIERS))).toContain('Wind Warning');
	});

	it('has no candidate equal to an Act now or Emergency line', () => {
		const shown = [...tiers.emergency, ...tiers.actNow].map((i) => i.text.toLowerCase());
		for (const c of buildCandidates(tiers)) {
			for (const line of shown) expect(c.text.toLowerCase(), c.id).not.toBe(line);
		}
	});

	it('has no entity id, token, URL or coordinates anywhere', () => {
		putStates(haState('event.test_headlines', '2026-03-11T18:40:00+00:00', {
			title: 'Story about sensor.test_kitchen_temperature at https://example.test/x and 39.7392, -104.9903 and test-token'
		}));
		S.calToday = [calEvent('Meet at 39.739201, -104.990301 see www.example.test sensor.test_outdoor_aqi', '2026-03-11T21:30:00Z')];
		const text = JSON.stringify(buildCandidates(tiers));
		for (const id of trackedIds()) expect(text, id).not.toContain(id);
		expect(text).not.toMatch(/\b(sensor|binary_sensor|weather|event|calendar|cover|person)\.[a-z0-9_]+/);
		expect(text).not.toContain('test-token');
		expect(text).not.toMatch(/https?:|www\./);
		expect(text).not.toMatch(/-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}/);
		expect(text).not.toContain('39.5000');
		expect(text).not.toContain('105.0000');
		// The words around them stay.
		expect(text).toContain('Story about');
	});

	it('keeps the editor key out of every text', () => {
		populate({ editorApiKey: 'key-value-8f3a9c' });
		putStates(haState('sensor.test_news_titles', '1', { titles: ['Leaked key-value-8f3a9c in a title'] }));
		expect(JSON.stringify(buildCandidates(NO_TIERS))).not.toContain('key-value-8f3a9c');
	});

	it('has no candidate from a tier kind', () => {
		const kinds = new Set(buildCandidates(tiers).map((c) => c.kind));
		expect([...kinds].every((k) => ['weather', 'calendar', 'headline', 'house'].includes(k))).toBe(true);
	});
});

describe('cleanText', () => {
	it('removes URLs, coordinates, entity ids and control characters, and replaces dashes', () => {
		expect(cleanText('Go to https://example.test/a now')).toBe('Go to now');
		expect(cleanText('At 39.7392, -104.9903 later')).toBe('At later');
		expect(cleanText('See sensor.test_kitchen_temperature please')).toBe('See please');
		expect(cleanText('line one\nline two')).toBe('line one line two');
		expect(cleanText('Rain \u2014 heavy \u2013 soon')).toBe('Rain, heavy, soon');
		expect(cleanText('Up \u2192 down')).toBe('Up to down');
	});

	it('cuts at 200 characters', () => {
		expect(Array.from(cleanText('x'.repeat(500)))).toHaveLength(200);
	});
});

describe('plainCondition', () => {
	it('spells conditions in plain English', () => {
		expect(plainCondition('partlycloudy')).toBe('partly cloudy');
		expect(plainCondition('lightning-rainy')).toBe('thunderstorms with rain');
		expect(plainCondition('sunny')).toBe('sunny');
		expect(plainCondition(undefined)).toBe('');
	});
});

describe('the context block', () => {
	it('has the date, weekday, time, screen, workday and the lines on the board', () => {
		const tiers = { emergency: [{ id: 'a', kind: 'leak', text: 'Leak detected: garage' }], actNow: [{ id: 'b', kind: 'radon', text: 'Radon 6.1 pCi/L' }] } as unknown as Tiers;
		expect(buildContext('ambient', tiers, null)).toEqual({
			language: 'en',
			date: '2026-03-11',
			weekday: 'Wednesday',
			time: '13:00',
			screen: 'ambient',
			workday: null,
			already_shown: ['Leak detected: garage', 'Radon 6.1 pCi/L'],
			showing_now: null
		});
	});

	it('says whether it is a workday when the sensor says', () => {
		populate({ entities: { workdaySensor: 'binary_sensor.test_workday' } });
		putStates(haState('binary_sensor.test_workday', 'on'));
		expect(buildContext('morning', NO_TIERS, null).workday).toBe(true);
		putStates(haState('binary_sensor.test_workday', 'off'));
		expect(buildContext('morning', NO_TIERS, null).workday).toBe(false);
		putStates(haState('binary_sensor.test_workday', 'unavailable'));
		expect(buildContext('morning', NO_TIERS, null).workday).toBeNull();
	});

	it('carries the editor line being shown, and the language of the board', () => {
		expect(buildContext('night', NO_TIERS, 'Take an umbrella today').showing_now).toBe('Take an umbrella today');
		populate({ language: 'es' });
		expect(buildContext('night', NO_TIERS, null).language).toBe('es');
	});

	it('has no candidate in it and no entity id', () => {
		const text = JSON.stringify(buildContext('night', NO_TIERS, null));
		for (const id of trackedIds()) expect(text).not.toContain(id);
	});
});

describe('inputHash', () => {
	const c = [{ id: 'weather:now', kind: 'weather' as const, text: 'Now.' }];

	it('is the same for the same input and changes with each part of it', () => {
		const h = inputHash(c, 'morning', 'interests', 'policy');
		expect(inputHash(c, 'morning', 'interests', 'policy')).toBe(h);
		expect(inputHash([{ ...c[0], text: 'Then.' }], 'morning', 'interests', 'policy')).not.toBe(h);
		expect(inputHash([{ ...c[0], id: 'weather:b' }], 'morning', 'interests', 'policy')).not.toBe(h);
		expect(inputHash([...c, { id: 'house:air', kind: 'house', text: 'Air.' }], 'morning', 'interests', 'policy')).not.toBe(h);
		expect(inputHash(c, 'evening', 'interests', 'policy')).not.toBe(h);
		expect(inputHash(c, 'morning', 'interests 2', 'policy')).not.toBe(h);
		expect(inputHash(c, 'morning', 'interests', 'policy 2')).not.toBe(h);
	});
});
