import { afterEach, describe, expect, it } from 'vitest';
import { iconNames, iconPath } from '#lib/server/icons.ts';
import {
	actNowPaint,
	barPercents,
	buildLayout,
	emptyLayout,
	fmtHourShort,
	fmtTotal,
	paintRows,
	tierPaint
} from '#lib/server/layout.ts';
import { M, resetMemory } from '#lib/server/editor/memory.ts';
import { S, trackedIds } from '#lib/server/state.ts';
import { buildViewmodel } from '#lib/server/viewmodel.ts';
import { calEvent, forecast, haState, putStates, setup, teardown } from '#lib/server/test-helpers.ts';
import type { Layout } from '#lib/types.ts';

afterEach(teardown);

// 2026-03-11T19:00:00Z is 13:00 in Denver (UTC-6, MDT): the hour is 13.
const NOW = '2026-03-11T19:00:00Z';
const text = (n: number) => 'x'.repeat(n);
const items = (...lens: number[]) => lens.map((n, i) => ({ id: `i${i}`, text: text(n) }));

/** Every leaf path of an object, with arrays as a single leaf, so two layouts can be compared by shape. */
function paths(o: unknown, prefix = ''): string[] {
	if (o && typeof o === 'object' && !Array.isArray(o)) {
		return Object.entries(o).flatMap(([k, v]) => paths(v, prefix ? `${prefix}.${k}` : k));
	}
	return [prefix];
}

describe('bars (the 1.x barsHtml math)', () => {
	// Hours 0 to 13 are used; the values after hour 13 must not matter.
	const hours = [2, 0, null, 4, 1, 0.1, 0, 8, 10, 5, 3, 2, 1, 0.5, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99];

	it('is the percent of the largest, null as 0, floor 6, integers, up to the hour', () => {
		// max 10: 20, 0 -> 6, null -> 6, 40, 10, 0.1 -> 1 -> 6, 0 -> 6, 80, 100, 50, 30, 20, 10, 0.5 -> 5 -> 6
		expect(barPercents(hours, 13)).toEqual([20, 6, 6, 40, 10, 6, 6, 80, 100, 50, 30, 20, 10, 6]);
	});

	it('gives one bar at hour 0 and none for an empty series', () => {
		expect(barPercents([5, 9], 0)).toEqual([100]);
		expect(barPercents([], 13)).toEqual([]);
		expect(barPercents(null, 13)).toEqual([]);
	});

	it('does not divide by zero when every hour is 0 or null', () => {
		expect(barPercents([0, null, 0], 2)).toEqual([6, 6, 6]);
	});

	it('stops at the series when it is shorter than the hour', () => {
		expect(barPercents([4, 2], 13)).toEqual([100, 50]);
	});
});

describe('totals and hour labels (1.x fmtTotal and fmtHourShort)', () => {
	it('fmtTotal', () => {
		expect(fmtTotal(null)).toBe('—');
		expect(fmtTotal(12.34)).toBe('12.3');
		expect(fmtTotal(0)).toBe('0.0');
		expect(fmtTotal(99.96)).toBe('100.0');
		expect(fmtTotal(100)).toBe('100');
		expect(fmtTotal(112.4)).toBe('112');
	});

	it('fmtHourShort', () => {
		expect(fmtHourShort(0, true)).toBe('12A');
		expect(fmtHourShort(1, true)).toBe('1A');
		expect(fmtHourShort(12, true)).toBe('12P');
		expect(fmtHourShort(13, true)).toBe('1P');
		expect(fmtHourShort(23, true)).toBe('11P');
		expect(fmtHourShort(0, false)).toBe('00');
		expect(fmtHourShort(13, false)).toBe('13');
	});
});

describe('tierPaint class boundaries', () => {
	it('counts rows, capped at 8', () => {
		expect(tierPaint([]).classes).toBe('rows-0');
		expect(tierPaint(items(5)).classes).toBe('rows-1');
		expect(tierPaint(items(5, 5, 5, 5, 5, 5, 5, 5)).classes).toBe('rows-8');
		expect(tierPaint(items(5, 5, 5, 5, 5, 5, 5, 5, 5, 5)).classes).toBe('rows-8');
	});

	it('adds long above 26 characters and xlong above 40', () => {
		expect(tierPaint(items(26)).classes).toBe('rows-1');
		expect(tierPaint(items(27)).classes).toBe('rows-1 long');
		expect(tierPaint(items(40)).classes).toBe('rows-1 long');
		expect(tierPaint(items(41)).classes).toBe('rows-1 xlong');
	});

	it('uses the longest text of several', () => {
		expect(tierPaint(items(5, 41, 10)).classes).toBe('rows-3 xlong');
	});
});

describe('actNowPaint class boundaries', () => {
	const MORE = '+{n} more';

	it('shows up to maxAlerts lines with ids and texts, no more line', () => {
		const p = actNowPaint(items(5, 6, 7), 3, MORE);
		expect(p.lines).toEqual([
			{ id: 'i0', text: text(5) },
			{ id: 'i1', text: text(6) },
			{ id: 'i2', text: text(7) }
		]);
		expect(p.more).toBeNull();
		expect(p.classes).toBe('rows-3');
		expect(p.rows).toBe(3);
		expect(p.longest).toBe(7);
	});

	it('cuts at maxAlerts and adds the ready more line, which counts as a row', () => {
		const p = actNowPaint(items(5, 5, 5, 5, 5, 5), 3, MORE);
		expect(p.lines).toHaveLength(3);
		expect(p.more).toBe('+3 more');
		expect(p.classes).toBe('rows-4');
		expect(p.rows).toBe(4);
		expect(p.longest).toBe(5);
		expect(actNowPaint(items(5, 5, 5, 5), 3, '+{n} más').more).toBe('+1 más');
	});

	it('is rows-0 with nothing, and honours a maxAlerts of 1', () => {
		expect(actNowPaint([], 3, MORE)).toEqual({ lines: [], more: null, classes: 'rows-0', rows: 0, longest: 0 });
		expect(actNowPaint(items(5, 5), 1, MORE).classes).toBe('rows-2');
		expect(actNowPaint(items(5, 5), 1, MORE).rows).toBe(2);
	});

	it('adds long above 30 characters and xlong above 46', () => {
		expect(actNowPaint(items(30), 3, MORE).classes).toBe('rows-1');
		expect(actNowPaint(items(31), 3, MORE).classes).toBe('rows-1 long');
		expect(actNowPaint(items(46), 3, MORE).classes).toBe('rows-1 long');
		expect(actNowPaint(items(47), 3, MORE).classes).toBe('rows-1 xlong');
	});

	it('measures only the lines shown, not the ones folded into more', () => {
		expect(actNowPaint(items(5, 5, 60), 2, MORE).classes).toBe('rows-3');
		const p = actNowPaint(items(5, 9, 60), 2, MORE);
		expect(p.longest).toBe(9);
		expect(p.rows).toBe(3);
	});

	it('counts longest in characters, not bytes, and leaves the more line out', () => {
		const p = actNowPaint([{ id: 'a', text: 'Humedad alta: sótano' }, { id: 'b', text: 'x' }], 1, '+{n} more, a very long tail line');
		expect(p.longest).toBe(20);
		expect(p.rows).toBe(2);
	});
});

describe('paintRows', () => {
	it('turns the literal all day into the localised word with the flag', () => {
		expect(
			paintRows(
				[
					{ time: 'all day', name: 'Test Holiday' },
					{ time: '8:30', name: 'Test Standup' }
				],
				'ALL DAY'
			)
		).toEqual([
			{ time: 'ALL DAY', name: 'Test Holiday', allDay: true },
			{ time: '8:30', name: 'Test Standup', allDay: false }
		]);
	});
});

describe('icons', () => {
	it('resolves a known name, with or without the prefix, and falls back to the pin', () => {
		expect(iconPath('car')).toMatch(/^M5,11L6\.5,6\.5/);
		expect(iconPath('mdi:car')).toBe(iconPath('car'));
		expect(iconPath('no-such-icon')).toBe(iconPath('map-marker'));
		expect(iconPath(null)).toBe(iconPath('map-marker'));
	});

	it('keeps the whole 1.x table', () => {
		expect(iconNames()).toHaveLength(32);
	});
});

describe('layout from a populated state', () => {
	function populate() {
		setup({
			now: NOW,
			config: { entities: { commuteSensor: 'sensor.test_commute' } }
		});
		putStates(
			haState('sensor.test_outdoor_temperature', '57'),
			haState('binary_sensor.test_leak_garage', 'off'),
			haState('binary_sensor.test_leak_meter', 'off'),
			haState('sensor.test_co_upstairs', '0', {}, {
				last_reported: '2026-03-11T18:55:00Z',
				last_updated: '2026-03-11T18:55:00Z'
			}),
			haState('sensor.test_outdoor_humidity', '38'),
			haState('sensor.test_outdoor_wind', '5', { unit_of_measurement: 'mph' }),
			haState('weather.test_station', 'cloudy', { temperature: 56.6 }),
			haState('sensor.test_kitchen_temperature', '50.2', { unit_of_measurement: '°F' }),
			haState('sensor.test_outdoor_aqi', '150'),
			haState('sensor.test_kitchen_aqi', '12.4'),
			haState('sensor.test_energy_today', '12.34', { unit_of_measurement: 'kWh' }),
			haState('sensor.test_water_today', '112.4', { unit_of_measurement: 'gal' }),
			haState('sensor.test_commute', '22', { icon: 'mdi:car', friendly_name: 'Test Work' }),
			haState('sun.sun', 'above_horizon', {
				next_rising: '2026-03-12T12:41:00Z',
				next_setting: '2026-03-12T00:20:00Z'
			})
		);
		S.powerHours = [2, 0, null, 4, 1, 0.1, 0, 8, 10, 5, 3, 2, 1, 0.5, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99];
		S.waterHours = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
		S.powerNowKw = 1.26;
		S.gasToday = { value: 0.4, unit: 'therm' };
		S.calToday = [calEvent('Test Holiday', '2026-03-11', true), calEvent('Test Practice', '2026-03-11T21:30:00Z')];
		S.calTomorrow = [calEvent('Test Early', '2026-03-12T14:30:00Z'), calEvent('Test Day', '2026-03-12', true)];
		S.hourly = [forecast('2026-03-12T03:00:00Z', { condition: 'lightning' })];
		S.daily = [forecast('2026-03-12T18:00:00Z', { templow: 33, temperature: 58, condition: 'sunny' })];
		S.haOk = true;
		return buildViewmodel();
	}

	it('fills the morning paint', () => {
		const m = populate().layout.morning;
		expect(m.powerBars).toEqual([20, 6, 6, 40, 10, 6, 6, 80, 100, 50, 30, 20, 10, 6]);
		expect(m.powerTotal).toBe('12.3');
		expect(m.powerNow).toBe('NOW 1.3 KW');
		expect(m.axisStart).toBe('12A');
		expect(m.commuteIconPath).toBe(iconPath('car'));
		expect(m.tempAlerting).toBe(true); // 50.2 is under indoorTempLow 55
		expect(m.aqiAlerting).toBe(true); // 150 is over the 125 threshold
		expect(m.tempOut).toBe('57°');
		expect(m.tempIn).toBe('50°');
		expect(m.aqiOut).toBe('150');
		expect(m.aqiIn).toBe('12');
		expect(m.rainProb).toBe('0%');
		expect(m.rainCaption).toBe('chance of rain');
		expect(m.railParts).toEqual(['SUNRISE 6:41', 'SUNSET 6:20']);
		expect(m.agenda).toEqual([
			{ time: 'ALL DAY', name: 'Test Holiday', allDay: true },
			{ time: '3:30', name: 'Test Practice', allDay: false }
		]);
	});

	it('fills the evening paint', () => {
		const vm = populate();
		const e = vm.layout.evening;
		expect(e.powerBars).toEqual(barPercents(S.powerHours, 13));
		expect(e.waterBars).toEqual([25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 50, 100]);
		expect(e.powerTotal).toBe('12.3');
		expect(e.waterTotal).toBe('112');
		expect(e.gasTotal).toBe('0.4');
		expect(e.axisStart).toBe('12A');
		expect(e.axisEnd).toBe('1P');
		expect(e.overnightAlerting).toBe(true); // storms overnight
		expect(e.railParts).toEqual(['50° IN', '57° OUT', 'AQI 150']);
		expect(e.heading).toBe('TOMORROW · THURSDAY');
		expect(e.agenda).toEqual([
			{ time: '8:30', name: 'Test Early', allDay: false },
			{ time: 'ALL DAY', name: 'Test Day', allDay: true }
		]);
		const len = vm.evening.overnight.main.length;
		expect(e.overnightSize).toBe(len > 38 ? 'xlong' : len > 18 ? 'long' : '');
	});

	it('fills the night and ambient paint', () => {
		const l = populate().layout;
		expect(l.night.tempsLine).toBe('50° INSIDE\u00a0·\u00a057° OUTSIDE\u00a0·\u00a0AQI 150');
		expect(l.ambient).toEqual({
			temp: '57°',
			tempSize: '',
			wind: '5 mph',
			windLabel: 'WIND',
			humidity: '38%',
			humidityLabel: 'HUMIDITY',
			inside: '50° inside',
			condition: 'Cloudy',
			nextLabel: 'NEXT',
			next: '3:30 PM · Test Practice',
			railParts: ['SUNRISE 6:41', 'SUNSET 6:20', 'AQI 150']
		});
	});

	it('fills the tier paint and the frame fields', () => {
		const vm = populate();
		const l = vm.layout;
		expect(l.compact).toBe(0);
		expect(l.classes).toBe('screen');
		expect(l.uiScale).toBe(1);
		expect(l.dateLine).toBe('WEDNESDAY MARCH 11');
		expect(l.emergency).toEqual({ classes: 'rows-0' });
		expect(vm.tiers.actNow.map((i) => i.kind)).toEqual(['temp_low', 'aqi']);
		expect(l.actNow.lines.map((x) => x.id)).toEqual(vm.tiers.actNow.map((i) => i.id));
		expect(l.actNow.more).toBeNull();
		expect(l.actNow.classes).toMatch(/^rows-2/);
	});

	it('paints the emergency size classes from live tiers', () => {
		populate();
		S.haOk = true;
		putStates(haState('binary_sensor.test_leak_garage', 'on'));
		const l = buildViewmodel().layout;
		expect(l.emergency.classes).toBe('rows-1');
	});

	it('carries uiScale from config', () => {
		setup({ now: NOW, config: { uiScale: 1.2 } });
		expect(buildViewmodel().layout.uiScale).toBe(1.2);
	});

	it('speaks Spanish', () => {
		setup({ now: NOW, config: { language: 'es' } });
		S.calTomorrow = [calEvent('Test Day', '2026-03-12', true)];
		const l = buildViewmodel().layout;
		expect(l.evening.heading).toBe('MAÑANA · JUEVES');
		expect(l.evening.agenda).toEqual([{ time: 'TODO EL DÍA', name: 'Test Day', allDay: true }]);
		expect(l.ambient.windLabel).toBe('VIENTO');
		expect(l.ambient.humidityLabel).toBe('HUMEDAD');
		expect(l.ambient.nextLabel).toBe('PRÓXIMO');
		expect(l.dateLine).toBe('MIÉRCOLES 11 DE MARZO');
	});

	it('uses a 24 hour axis when the clock is 24 hour', () => {
		setup({ now: NOW, config: { timeFormat: '24' } });
		const l = buildViewmodel().layout;
		expect(l.morning.axisStart).toBe('00');
		expect(l.evening.axisEnd).toBe('13');
	});

	it('has the same shape in the populated state, the empty state and emptyLayout()', () => {
		const populated = populate().layout;
		const full = paths(populated).sort();
		setup({ now: NOW });
		const empty = buildViewmodel().layout;
		expect(paths(empty).sort()).toEqual(full);
		expect(paths(emptyLayout()).sort()).toEqual(full);
	});
});

describe('layout from an empty state', () => {
	it('has a dash or null or empty for every value, and never throws', () => {
		setup({ now: NOW });
		const l: Layout = buildViewmodel().layout;
		expect(l.morning).toMatchObject({
			powerBars: [],
			powerTotal: '—',
			powerNow: null,
			axisStart: '12A',
			commuteIconPath: null,
			tempAlerting: false,
			aqiAlerting: false,
			tempOut: '—',
			tempIn: '—',
			aqiOut: '—',
			aqiIn: '—',
			rainProb: '0%',
			rainCaption: 'chance of rain',
			railParts: [],
			agenda: []
		});
		expect(l.evening).toMatchObject({
			powerBars: [],
			waterBars: [],
			powerTotal: '—',
			waterTotal: '—',
			gasTotal: null,
			axisStart: '12A',
			axisEnd: '1P',
			overnightAlerting: false,
			railParts: [],
			agenda: []
		});
		expect(l.night.tempsLine).toBe('');
		expect(l.ambient).toMatchObject({
			temp: '—',
			tempSize: '',
			wind: '—',
			humidity: '—',
			inside: null,
			condition: null,
			next: null,
			railParts: []
		});
		expect(l.emergency.classes).toBe('rows-0');
		expect(l.actNow).toEqual({ lines: [], more: null, classes: 'rows-0', rows: 0, longest: 0 });
	});
});

describe('layout rules on hand-built input', () => {
	function base() {
		setup({ now: NOW });
		return buildViewmodel();
	}

	it('sizes the overnight headline: 18 and under blank, up to 38 long, beyond xlong', () => {
		const vm = base();
		const size = (n: number) => {
			vm.evening.overnight.main = text(n);
			return buildLayout(vm, vm.ambient, vm.tiers).evening.overnightSize;
		};
		expect(size(18)).toBe('');
		expect(size(19)).toBe('long');
		expect(size(30)).toBe('long');
		expect(size(31)).toBe('long');
		expect(size(38)).toBe('long');
		expect(size(39)).toBe('xlong');
	});

	it('sizes the ambient hero: up to 3 characters blank, 4 or more wide', () => {
		const vm = base();
		const size = (t: number | null) => {
			vm.ambient.tempOut = t;
			return buildLayout(vm, vm.ambient, vm.tiers).ambient;
		};
		expect(size(57)).toMatchObject({ temp: '57°', tempSize: '' });
		expect(size(-5)).toMatchObject({ temp: '-5°', tempSize: '' });
		expect(size(104)).toMatchObject({ temp: '104°', tempSize: 'wide' });
		expect(size(-12)).toMatchObject({ temp: '-12°', tempSize: 'wide' });
		expect(size(null)).toMatchObject({ temp: '—', tempSize: '' });
	});

	it('paints the peak caption when there is a rain peak', () => {
		const vm = base();
		vm.morning.rain = { prob: 70, peak: '3pm' };
		const m = buildLayout(vm, vm.ambient, vm.tiers).morning;
		expect(m.rainProb).toBe('70%');
		expect(m.rainCaption).toBe('peaks 3pm');
	});

	it('draws the pin for a commute with no icon, and nothing without a commute', () => {
		const vm = base();
		vm.morning.commute = { text: '10 min to Test Work', route: null, icon: null };
		expect(buildLayout(vm, vm.ambient, vm.tiers).morning.commuteIconPath).toBe(iconPath('map-marker'));
		vm.morning.commute = null;
		expect(buildLayout(vm, vm.ambient, vm.tiers).morning.commuteIconPath).toBeNull();
	});

	it('writes the night line with one side only', () => {
		const vm = base();
		// The inside half comes from the 1.x key, the outside half from the painted outside temperature (D17).
		vm.night.tempIn = 68;
		expect(buildLayout(vm, vm.ambient, vm.tiers).night.tempsLine).toBe('68° INSIDE');
		putStates(haState('sensor.test_outdoor_temperature', '60'));
		vm.night.tempIn = null;
		expect(buildLayout(vm, vm.ambient, vm.tiers).night.tempsLine).toBe('60° OUTSIDE');
		vm.night.tempIn = 68;
		expect(buildLayout(vm, vm.ambient, vm.tiers).night.tempsLine).toBe('68° INSIDE\u00a0·\u00a060° OUTSIDE');
	});

	it('has no dash characters in any paint string it makes in English', () => {
		const vm = base();
		const l = buildLayout(vm, vm.ambient, vm.tiers);
		expect(l.evening.heading).not.toMatch(/[–—-]/);
	});
});

describe('markets strip (evening)', () => {
	function populate(entities?: string[]) {
		setup({
			now: NOW,
			config: { entities: { marketEntities: entities ?? ['sensor.test_sp500', 'sensor.test_nasdaq', 'sensor.test_bogus'] } }
		});
		putStates(
			haState('sensor.test_sp500', '7297.49', { friendly_name: 'S&P 500', regularMarketChangePercent: 1.6 }),
			haState('sensor.test_nasdaq', '24129.5', { friendly_name: 'NASDAQ Composite', regularMarketChangePercent: -0.4 }),
			haState('sensor.test_bogus', 'unavailable', { friendly_name: 'Bogus' })
		);
		S.powerHours = [1];
		S.powerNowKw = 1;
		S.haOk = true;
		return buildViewmodel();
	}

	it('formats the configured quotes, skipping entities that did not answer', () => {
		const vm = populate();
		expect(vm.layout.evening.markets).toEqual([
			{ name: 'S&P 500', value: '7,297.49', change: '+1.6%' },
			{ name: 'NASDAQ Composite', value: '24,129.5', change: '-0.4%' }
		]);
		expect(vm.layout.evening.marketsLabel).toBe('MARKETS');
	});

	it('omits the keys entirely when no market entity is configured, so parity with 1.x holds', () => {
		setup({ now: NOW });
		S.haOk = true;
		const vm = buildViewmodel();
		expect('markets' in vm.layout.evening).toBe(false);
		expect('marketsLabel' in vm.layout.evening).toBe(false);
	});

	it('tracks the market entities in the state poll', () => {
		populate(['sensor.test_sp500']);
		expect(trackedIds()).toContain('sensor.test_sp500');
||||||| db93495
// ------------------------------------------------------------------- layout.notable (the editor)

describe('layout.notable', () => {
	const PICK = {
		id: 'weather:rain',
		text: 'Take an umbrella today',
		minutes: 60,
		kind: 'weather' as const,
		until: '2026-03-11T20:00:00.000Z'
	};
	const live = (config: Record<string, unknown> = {}) => {
		setup({ now: NOW, config: { editorMode: 'live', editorModel: 'm', ...config } });
		resetMemory();
		M.held = { ...PICK };
		// Home Assistant is answering and there is something to read.
		putStates(haState('sensor.test_kitchen_temperature', '68'));
		S.haOk = true;
	};

	it('is null by default, and the key is always present', () => {
		setup({ now: NOW });
		resetMemory();
		const l = buildViewmodel().layout;
		expect(l).toHaveProperty('notable', null);
		expect(emptyLayout().notable).toBeNull();
	});

	it('is the pick, with the label in the language of the board, in live mode', () => {
		live();
		expect(buildViewmodel().layout.notable).toEqual({
			label: 'Worth knowing',
			text: 'Take an umbrella today',
			kind: 'weather',
			until: '2026-03-11T20:00:00.000Z'
		});
		live({ language: 'es' });
		expect(buildViewmodel().layout.notable?.label).toBe('Para saber');
	});

	it('is null in shadow mode and in off mode, even with a pick held', () => {
		for (const editorMode of ['shadow', 'off']) {
			live({ editorMode });
			expect(buildViewmodel().layout.notable, editorMode).toBeNull();
		}
	});

	it('is null once the pick has expired, and not before', () => {
		live();
		process.env.SIDEBOARD_NOW = '2026-03-11T19:59:59Z';
		expect(buildViewmodel().layout.notable).not.toBeNull();
		process.env.SIDEBOARD_NOW = '2026-03-11T20:00:00Z';
		expect(buildViewmodel().layout.notable).toBeNull();
		process.env.SIDEBOARD_NOW = '2026-03-11T23:00:00Z';
		expect(buildViewmodel().layout.notable).toBeNull();
	});

	it('is null when there is no pick', () => {
		live();
		M.held = null;
		expect(buildViewmodel().layout.notable).toBeNull();
	});

	it('is null while Home Assistant is not answering', () => {
		live();
		expect(buildViewmodel().layout.notable).not.toBeNull();
		S.statesFailures = 3;
		expect(buildViewmodel().layout.notable).toBeNull();
		live();
		setup({ now: NOW, haConfigured: false, config: { editorMode: 'live', editorModel: 'm' } });
		resetMemory();
		M.held = { ...PICK };
		expect(buildViewmodel().layout.notable).toBeNull();
	});

	it('is null while an Emergency is showing', () => {
		live();
		putStates(haState('binary_sensor.test_leak_garage', 'on'));
		const vm = buildViewmodel();
		expect(vm.tiers.emergency.length).toBeGreaterThan(0);
		expect(vm.layout.notable).toBeNull();
		putStates(haState('binary_sensor.test_leak_garage', 'off'));
		expect(buildViewmodel().layout.notable).not.toBeNull();
	});

	it('stays when an Act now line is showing: only an Emergency hides it', () => {
		live();
		putStates(haState('sensor.test_radon', '6.1', { unit_of_measurement: 'pCi/L' }));
		const vm = buildViewmodel();
		expect(vm.tiers.actNow.length).toBeGreaterThan(0);
		expect(vm.tiers.emergency).toHaveLength(0);
		expect(vm.layout.notable?.text).toBe('Take an umbrella today');
	});

	it('does not move any other key of layout, and the 1.x keys are untouched', () => {
		live();
		const withPick = buildViewmodel();
		M.held = null;
		const without = buildViewmodel();
		const { notable: a, ...restA } = withPick.layout;
		const { notable: b, ...restB } = without.layout;
		expect(a).not.toBeNull();
		expect(b).toBeNull();
		expect(restA).toEqual(restB);
		const { layout: _l1, ...v1 } = withPick;
		const { layout: _l2, ...v2 } = without;
		expect(v1).toEqual(v2);
		expect(Object.keys(withPick.layout).slice(-2)).toEqual(['offline', 'notable']);
	});

	it('never carries the key, an entity id or a URL', () => {
		live({ editorApiKey: 'secret-key-value' });
		const json = JSON.stringify(buildViewmodel());
		expect(json).not.toContain('secret-key-value');
		expect(json).not.toContain('editor_api_key');
		expect(json).not.toContain('editorApiKey');	});
});
