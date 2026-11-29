import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { load } from '../../routes/setup/+page.server.ts';
import { WORDS, pickLang } from '../../routes/setup/words.ts';
import { normalizeConfig } from '#lib/server/config.ts';
import { optionsToConfig } from '#lib/server/options.ts';
import {
	FIT,
	GROUPS,
	OPTION_SPECS,
	buildSetupModel,
	catalogEntryOf,
	configToOptions,
	fits,
	optionsFromPairs,
	optionsToYaml,
	toCatalogEntry,
	yamlString,
	type EntityRowModel,
	type Options,
	type SetupModel
} from '#lib/server/setup.ts';
import { applyStatesPoll, getCatalog, getStates } from '#lib/server/state.ts';
import { haState, setup, teardown } from '#lib/server/test-helpers.ts';
import type { AddonOptions, Config, HaState } from '#lib/types.ts';

beforeEach(() => setup({ now: '2026-03-11T19:00:00Z' }));
afterEach(teardown);

// ------------------------------------------------------------------ a small YAML reader
// Reads only what `optionsToYaml` and `config.yaml` use: top level `key: scalar`, `key: []`,
// and a list of scalars or of one level maps. It is the test's own, so the writer is checked
// against something that is not the writer.

function scalar(raw: string): unknown {
	const s = raw.trim();
	if (s === '[]') return [];
	if (s.startsWith('"')) return JSON.parse(s);
	if (s === 'true') return true;
	if (s === 'false') return false;
	if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
	return s;
}
const indentOf = (l: string): number => l.length - l.trimStart().length;

function parseList(lines: string[]): unknown[] {
	const out: unknown[] = [];
	for (let i = 0; i < lines.length; i++) {
		const t = lines[i].trim();
		if (!t) continue;
		if (!t.startsWith('- ')) throw new Error(`not a list item: ${lines[i]}`);
		const body = t.slice(2);
		const kv = /^([a-z_]+): (.*)$/.exec(body);
		if (!kv) {
			out.push(scalar(body));
			continue;
		}
		const obj: Record<string, unknown> = { [kv[1]]: scalar(kv[2]) };
		while (i + 1 < lines.length && lines[i + 1].trim() && !lines[i + 1].trim().startsWith('- ')) {
			const m = /^([a-z_]+): (.*)$/.exec(lines[++i].trim());
			if (!m) throw new Error(`bad map line: ${lines[i]}`);
			obj[m[1]] = scalar(m[2]);
		}
		out.push(obj);
	}
	return out;
}

function parseMap(lines: string[], indent: number): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (let i = 0; i < lines.length; ) {
		const line = lines[i];
		if (!line.trim() || line.trim().startsWith('#')) {
			i++;
			continue;
		}
		if (indentOf(line) !== indent) throw new Error(`unexpected indent: ${line}`);
		const m = /^([a-z_0-9]+):(?: (.*))?$/.exec(line.trim());
		if (!m) throw new Error(`bad line: ${line}`);
		i++;
		if (m[2] !== undefined && m[2] !== '') {
			out[m[1]] = scalar(m[2]);
			continue;
		}
		const child: string[] = [];
		while (i < lines.length && (!lines[i].trim() || indentOf(lines[i]) > indent)) child.push(lines[i++]);
		out[m[1]] = parseList(child);
	}
	return out;
}

const parseYaml = (text: string): Record<string, unknown> => parseMap(text.split('\n'), 0);

/** A top level section of `config.yaml` (`options` or `schema`) as a map. */
function configSection(name: string): Record<string, unknown> {
	const file = fileURLToPath(new URL('../../../config.yaml', import.meta.url));
	const lines = fs.readFileSync(file, 'utf8').split('\n');
	const start = lines.findIndex((l) => l === `${name}:`);
	expect(start).toBeGreaterThanOrEqual(0);
	const body: string[] = [];
	for (let i = start + 1; i < lines.length; i++) {
		if (lines[i].trim() && indentOf(lines[i]) === 0) break;
		body.push(lines[i]);
	}
	return parseMap(body, 2);
}

// ------------------------------------------------------------------------- the key table

/** In the schema and not in the table, on purpose: the page cannot be seen while `setup_page` is false, and the editor key is a secret. */
const NOT_IN_TABLE = ['setup_page', 'editor_api_key'];

describe('the option table against config.yaml', () => {
	it('names exactly the keys of the schema, except setup_page and the editor key', () => {
		const schema = Object.keys(configSection('schema')).filter((k) => !NOT_IN_TABLE.includes(k));
		expect([...OPTION_SPECS.map((s) => s.key)].sort()).toEqual([...schema].sort());
	});

	it('is in the order of config.yaml: the keys of options, then the keys only in the schema', () => {
		const options = Object.keys(configSection('options'));
		const schema = Object.keys(configSection('schema'));
		const expected = [...options, ...schema.filter((k) => !options.includes(k))].filter((k) => !NOT_IN_TABLE.includes(k));
		expect(OPTION_SPECS.map((s) => s.key)).toEqual(expected);
	});

	it('has no editor key in the table, and the key is a password in the schema', () => {
		expect(OPTION_SPECS.map((s) => s.key)).not.toContain('editor_api_key');
		expect(configSection('schema').editor_api_key).toBe('password?');
	});

	it('agrees with the schema on which entity options may be empty, and on the number ranges', () => {
		const schema = configSection('schema');
		for (const spec of OPTION_SPECS) {
			const t = schema[spec.key];
			if (typeof t !== 'string') continue; // lists
			if (spec.kind === 'entity' || spec.kind === 'text') {
				expect(t.endsWith('?'), spec.key).toBe(spec.optional === true);
			}
			const range = /^(?:int|float)\(([\d.]+),([\d.]+)\)/.exec(t);
			if (range) {
				expect(spec.min, spec.key).toBe(Number(range[1]));
				expect(spec.max, spec.key).toBe(Number(range[2]));
			}
			// A number the page may leave blank must be optional in the schema. (The reverse need not
			// hold: the page writes every number it can, and an optional key may be present.)
			if (spec.nullable) expect(t.endsWith('?'), spec.key).toBe(true);
			const choices = /^list\((.*)\)\??$/.exec(t);
			if (choices) expect(spec.choices, spec.key).toEqual(choices[1].split('|'));
		}
	});

	it('puts every entity option in exactly one group, in the order the brief names', () => {
		const keys = GROUPS.flatMap((g) => g.keys);
		const entityKeys = OPTION_SPECS.filter((s) => s.kind === 'entity' || s.kind === 'entities').map(
			(s) => s.key
		);
		expect([...keys].sort()).toEqual([...entityKeys].sort());
		expect(GROUPS.map((g) => g.id)).toEqual([
			'weather',
			'indoors',
			'air',
			'energy',
			'calendars',
			'safety',
			'doors',
			'commute',
			'markets',
			'news'
		]);
		for (const k of entityKeys) expect(FIT[k], k).toBeTruthy();
	});
});

// ------------------------------------------------------------------------- the fit rules

const ce = (id: string, attrs: Record<string, unknown> = {}, state = 'on') =>
	catalogEntryOf(haState(id, state, attrs));

const MATCH: Record<string, { yes: ReturnType<typeof ce>[]; no: ReturnType<typeof ce>[] }> = {
	weather_entity: {
		yes: [ce('weather.test_a')],
		no: [ce('sensor.test_weather_text', { device_class: 'temperature' })]
	},
	outdoor_weather_entity: { yes: [ce('weather.test_b')], no: [ce('calendar.test_weather')] },
	indoor_temp_entity: {
		yes: [ce('sensor.test_t', { device_class: 'temperature' })],
		no: [
			ce('sensor.test_h', { device_class: 'humidity' }),
			ce('binary_sensor.test_t', { device_class: 'temperature' }),
			ce('sensor.test_plain')
		]
	},
	indoor_humidity_entity: {
		yes: [ce('sensor.test_h', { device_class: 'humidity' })],
		no: [ce('sensor.test_t', { device_class: 'temperature' })]
	},
	outdoor_temp_entity: {
		yes: [ce('sensor.test_t', { device_class: 'temperature' })],
		no: [ce('sensor.test_b', { device_class: 'battery', unit_of_measurement: '%' })]
	},
	outdoor_humidity_entity: {
		yes: [ce('sensor.test_h', { device_class: 'humidity' })],
		no: [ce('sensor.test_moisture', { device_class: 'moisture' })]
	},
	outdoor_wind_entity: {
		yes: [ce('sensor.test_w', { device_class: 'wind_speed' })],
		no: [ce('sensor.test_g', { device_class: 'gas' })]
	},
	outdoor_aqi_entity: {
		yes: [ce('sensor.test_aqi', { device_class: 'aqi' })],
		no: [ce('sensor.test_pm25', { device_class: 'pm25' })]
	},
	indoor_aqi_entity: {
		yes: [ce('sensor.test_aqi', { device_class: 'aqi' })],
		no: [ce('binary_sensor.test_aqi', { device_class: 'aqi' })]
	},
	energy_today_entity: {
		yes: [ce('sensor.test_e', { device_class: 'energy' })],
		no: [ce('sensor.test_p', { device_class: 'power', unit_of_measurement: 'W' })]
	},
	water_today_entity: {
		yes: [ce('sensor.test_w', { device_class: 'water' })],
		no: [ce('binary_sensor.test_w', { device_class: 'moisture' })]
	},
	gas_total_entity: {
		yes: [ce('sensor.test_g', { device_class: 'gas' })],
		no: [ce('sensor.test_e', { device_class: 'energy' })]
	},
	family_calendar: {
		yes: [ce('calendar.test_c')],
		no: [ce('todo.test_c'), ce('sensor.test_calendar')]
	},
	bins_source: {
		yes: [ce('calendar.test_c'), ce('todo.test_c')],
		no: [ce('sensor.test_calendar'), ce('person.test_p')]
	},
	nws_alert_entity: {
		yes: [ce('sensor.test_alerts', { Alerts: [] })],
		no: [ce('sensor.test_alerts_text', { Alerts: 'none' }), ce('binary_sensor.test_x', { Alerts: [] })]
	},
	leak_sensors: {
		yes: [ce('binary_sensor.test_l', { device_class: 'moisture' })],
		no: [
			ce('sensor.test_l', { device_class: 'moisture' }),
			ce('binary_sensor.test_s', { device_class: 'smoke' })
		]
	},
	co_sensors: {
		yes: [
			ce('sensor.test_co', { device_class: 'carbon_monoxide' }),
			ce('binary_sensor.test_co', { device_class: 'carbon_monoxide' })
		],
		no: [ce('sensor.test_co2', { device_class: 'carbon_dioxide' }), ce('binary_sensor.test_gas', { device_class: 'gas' })]
	},
	smoke_sensors: {
		yes: [ce('binary_sensor.test_s', { device_class: 'smoke' })],
		no: [ce('sensor.test_s', { device_class: 'smoke' }), ce('binary_sensor.test_h', { device_class: 'heat' })]
	},
	radon_sensor: {
		yes: [
			ce('sensor.test_r1', { unit_of_measurement: 'pCi/L' }),
			ce('sensor.test_r2', { unit_of_measurement: 'Bq/m\u00b3' }),
			ce('sensor.test_r3', { unit_of_measurement: 'Bq/m3' })
		],
		no: [
			ce('sensor.test_r4', { unit_of_measurement: 'ppm' }),
			ce('binary_sensor.test_r5', { unit_of_measurement: 'pCi/L' })
		]
	},
	door_sensors: {
		yes: ['door', 'opening', 'garage_door', 'window'].map((d) => ce(`binary_sensor.test_${d}`, { device_class: d })),
		no: [
			ce('binary_sensor.test_motion', { device_class: 'motion' }),
			ce('cover.test_door', { device_class: 'door' }),
			ce('binary_sensor.test_none')
		]
	},
	garage_doors: {
		yes: [ce('cover.test_g', { device_class: 'garage' }), ce('cover.test_gate', { device_class: 'gate' })],
		no: [ce('cover.test_blind', { device_class: 'blind' }), ce('binary_sensor.test_g', { device_class: 'garage_door' })]
	},
	birdnet_sensor: {
		yes: [ce('sensor.test_bird', { CommonName: 'Test Bird' })],
		no: [ce('sensor.test_bird_count'), ce('sensor.test_bird_num', { CommonName: 4 })]
	},
	commute_sensor: {
		yes: [
			ce('sensor.test_c1', { unit_of_measurement: 'min' }),
			ce('sensor.test_c2', { unit_of_measurement: 'min', device_class: 'duration' })
		],
		no: [
			ce('sensor.test_c3', { unit_of_measurement: 'h', device_class: 'duration' }),
			ce('sensor.test_c4', { unit_of_measurement: 's' }),
			ce('binary_sensor.test_c5', { unit_of_measurement: 'min' })
		]
	},
	workday_sensor: {
		yes: [ce('binary_sensor.test_work')],
		no: [ce('sensor.test_work'), ce('input_boolean.test_work')]
	},
	commute_presence: {
		yes: [ce('person.test_p'), ce('device_tracker.test_d')],
		no: [ce('sensor.test_person'), ce('binary_sensor.test_presence', { device_class: 'presence' })]
	},
	market_entities: {
		yes: [ce('sensor.test_gspc', { unit_of_measurement: 'usd' }), ce('sensor.test_ixic', { unit_of_measurement: 'USD' })],
		no: [ce('sensor.test_kwh', { unit_of_measurement: 'kWh' }), ce('sensor.test_no_unit'), ce('binary_sensor.test_usd', { unit_of_measurement: 'usd' })]
	},
	news_feeds: {
		yes: [
			// a feedreader event: a string `title`
			ce('event.test_feed', { title: 'Test headline', event_type: 'feedreader' }),
			// a sensor with a list `titles`
			ce('sensor.test_titles', { titles: ['Test headline one', 'Test headline two'] }),
			// any domain counts when the attribute is there
			ce('sensor.test_title_text', { title: 'Another test headline' })
		],
		no: [
			ce('event.test_empty_title', { title: '  ' }),
			ce('sensor.test_title_number', { title: 4 }),
			ce('sensor.test_titles_numbers', { titles: [1, 2] }),
			ce('sensor.test_titles_text', { titles: 'not a list' }),
			ce('sensor.test_plain')
		]
	}
};

describe('fit rules', () => {
	it('has a case for every rule in the table', () => {
		expect(Object.keys(MATCH).sort()).toEqual(Object.keys(FIT).sort());
	});

	for (const [key, { yes, no }] of Object.entries(MATCH)) {
		it(`${key}: takes what fits and rejects the near misses`, () => {
			for (const e of yes) expect(fits(key, e), `${key} should take ${e.id}`).toBe(true);
			for (const e of no) expect(fits(key, e), `${key} should reject ${e.id}`).toBe(false);
		});
	}

	it('the catalog keeps an entity only when some rule takes it, and keeps nothing else about it', () => {
		const light = haState('light.test_lamp', 'on', { friendly_name: 'Lamp', brightness: 255 });
		expect(toCatalogEntry(light)).toBeNull();
		const s = haState('sensor.test_t', '21.5', {
			device_class: 'temperature',
			unit_of_measurement: '\u00b0C',
			friendly_name: 'Test T',
			latitude: 12.5,
			access_token: 'secret-value',
			entity_picture: '/api/image/secret'
		});
		const entry = toCatalogEntry(s);
		expect(entry).toEqual({
			id: 'sensor.test_t',
			name: 'Test T',
			state: '21.5',
			unit: '\u00b0C',
			deviceClass: 'temperature',
			flags: []
		});
		expect(JSON.stringify(entry)).not.toContain('secret');
	});

	it('the states poll holds a slim record of fitting entities only', () => {
		applyStatesPoll([
			haState('sensor.test_t', '20', { device_class: 'temperature' }),
			haState('light.test_lamp', 'on'),
			haState('sensor.test_unrelated_power', '123', { device_class: 'power' })
		]);
		expect(getCatalog().map((e) => e.id)).toEqual(['sensor.test_t']);
		expect(getStates()['light.test_lamp']).toBeUndefined();
	});
});

// ------------------------------------------------------------------------------ the model

const FIXTURE_IDS: Record<string, [string, Record<string, unknown>, string]> = {
	'weather.test_home': ['partlycloudy', { friendly_name: 'Test Home' }, ''],
	'weather.test_station': ['sunny', { friendly_name: 'Test Station' }, ''],
	'sensor.test_kitchen_temperature': ['68', { device_class: 'temperature', unit_of_measurement: '\u00b0F', friendly_name: 'Test Kitchen Temperature' }, ''],
	'sensor.test_kitchen_humidity': ['35', { device_class: 'humidity', unit_of_measurement: '%', friendly_name: 'Test Kitchen Humidity' }, ''],
	'sensor.test_outdoor_temperature': ['57', { device_class: 'temperature', unit_of_measurement: '\u00b0F', friendly_name: 'Test Outdoor Temperature' }, ''],
	'sensor.test_outdoor_humidity': ['38', { device_class: 'humidity', unit_of_measurement: '%', friendly_name: 'Test Outdoor Humidity' }, ''],
	'sensor.test_outdoor_wind': ['5', { device_class: 'wind_speed', unit_of_measurement: 'mph', friendly_name: 'Test Outdoor Wind' }, ''],
	'sensor.test_outdoor_aqi': ['40', { device_class: 'aqi', friendly_name: 'Test Outdoor AQI' }, ''],
	'sensor.test_kitchen_aqi': ['12', { device_class: 'aqi', friendly_name: 'Test Kitchen AQI' }, ''],
	'sensor.test_energy_today': ['4.2', { device_class: 'energy', unit_of_measurement: 'kWh', friendly_name: 'Test Energy Today' }, ''],
	'sensor.test_water_today': ['30', { device_class: 'water', unit_of_measurement: 'gal', friendly_name: 'Test Water Today' }, ''],
	'sensor.test_gas_total': ['480', { device_class: 'gas', unit_of_measurement: 'ft\u00b3', friendly_name: 'Test Gas Total' }, ''],
	'calendar.test_family': ['off', { friendly_name: 'Test Family' }, ''],
	'calendar.test_bins': ['off', { friendly_name: 'Test Bins' }, ''],
	'binary_sensor.test_leak_garage': ['off', { device_class: 'moisture', friendly_name: 'Test Leak Garage' }, ''],
	'binary_sensor.test_leak_meter': ['off', { device_class: 'moisture', friendly_name: 'Test Leak Meter' }, ''],
	'sensor.test_co_upstairs': ['0', { device_class: 'carbon_monoxide', unit_of_measurement: 'ppm', friendly_name: 'Test CO Upstairs' }, ''],
	'sensor.test_radon': ['1.2', { unit_of_measurement: 'pCi/L', friendly_name: 'Test Radon' }, ''],
	'binary_sensor.test_front_door': ['off', { device_class: 'door', friendly_name: 'Test Front Door' }, ''],
	'cover.test_garage_door': ['closed', { device_class: 'garage', friendly_name: 'Test Garage Door' }, '']
};

/** The synthetic world of the fixture config, with overrides (state, or null to remove) and extras. */
function world(over: Record<string, string | null> = {}, extra: HaState[] = []): HaState[] {
	const list: HaState[] = [];
	for (const [id, [state, attrs]] of Object.entries(FIXTURE_IDS)) {
		const o = over[id];
		if (o === null) continue;
		list.push(haState(id, o ?? state, attrs));
	}
	return [...list, ...extra];
}

function model(
	states: HaState[],
	opts: { known?: boolean; offline?: boolean; chosen?: Options | null; lang?: 'en' | 'es'; config?: Config } = {}
): SetupModel {
	const config = opts.config ?? setup({ now: '2026-03-11T19:00:00Z' });
	applyStatesPoll(states);
	return buildSetupModel({
		config,
		catalog: getCatalog(),
		states: getStates(),
		known: opts.known ?? true,
		offline: opts.offline ?? false,
		words: WORDS[opts.lang ?? 'en'],
		lang: opts.lang ?? 'en',
		chosen: opts.chosen
	});
}

function row(m: SetupModel, key: string): EntityRowModel {
	const r = m.groups.flatMap((g) => g.rows).find((x) => x.key === key);
	if (!r) throw new Error(`no row ${key}`);
	return r;
}

describe('the model', () => {
	it('lists the candidates of each option with friendly name, id and state with unit, the configured one selected', () => {
		const m = model(
			world({}, [
				haState('sensor.test_garage_temperature', '61', {
					device_class: 'temperature',
					unit_of_measurement: '\u00b0F',
					friendly_name: 'Test Garage Temperature'
				}),
				haState('sensor.test_battery', '80', { device_class: 'battery', friendly_name: 'Test Battery' })
			])
		);
		const r = row(m, 'indoor_temp_entity');
		expect(r.choices.map((c) => c.id)).toEqual([
			'sensor.test_garage_temperature',
			'sensor.test_kitchen_temperature',
			'sensor.test_outdoor_temperature'
		]);
		const kitchen = r.choices.find((c) => c.id === 'sensor.test_kitchen_temperature');
		expect(kitchen?.label).toBe('Test Kitchen Temperature (sensor.test_kitchen_temperature): 68 \u00b0F');
		expect(r.choices.filter((c) => c.selected).map((c) => c.id)).toEqual(['sensor.test_kitchen_temperature']);
		expect(r.now).toHaveLength(1);
		expect(r.now[0]).toMatchObject({ id: 'sensor.test_kitchen_temperature', state: '68 \u00b0F', problem: null });
		// The battery sensor is a near miss for every temperature option.
		expect(JSON.stringify(m)).not.toContain('test_battery');
	});

	it('offers a none choice only where the option may be empty', () => {
		const m = model(world());
		expect(row(m, 'outdoor_temp_entity').noneLabel).toBe('None');
		expect(row(m, 'weather_entity').noneLabel).toBeNull(); // required and set
		expect(row(m, 'leak_sensors').noneLabel).toBeNull(); // a list: untick to empty
		const unset = model(world(), { config: setup({ config: { entities: { weather: null } } }) });
		expect(row(unset, 'weather_entity').noneLabel).toBe('Choose one');
	});

	it('always lists the configured entity, whatever the rule says', () => {
		// A moisture sensor configured as the indoor temperature fits no temperature rule.
		const cfg = setup({ config: { entities: { indoorTemp: 'binary_sensor.test_leak_garage' } } });
		const m = model(world(), { config: cfg });
		const r = row(m, 'indoor_temp_entity');
		expect(r.choices.map((c) => c.id)).toContain('binary_sensor.test_leak_garage');
		expect(r.choices.find((c) => c.selected)?.id).toBe('binary_sensor.test_leak_garage');
		// And so does one that is not in the catalog at all and does not exist.
		const gone = setup({ config: { entities: { indoorTemp: 'sensor.test_gone' } } });
		const m2 = model(world(), { config: gone });
		expect(row(m2, 'indoor_temp_entity').choices.map((c) => c.id)).toContain('sensor.test_gone');
	});

	it('marks a configured entity that is missing, unavailable or unknown, and lists dead candidates last', () => {
		const m = model(
			world({
				'binary_sensor.test_leak_garage': null,
				'binary_sensor.test_leak_meter': 'unavailable',
				'sensor.test_radon': 'unknown'
			})
		);
		const leak = row(m, 'leak_sensors');
		expect(leak.now.map((n) => [n.id, n.problem])).toEqual([
			['binary_sensor.test_leak_garage', 'missing'],
			['binary_sensor.test_leak_meter', 'unavailable']
		]);
		expect(leak.now[0].problemText).toBe('Not found in Home Assistant');
		expect(leak.now[1].problemText).toBe('Unavailable');
		expect(row(m, 'radon_sensor').now[0]).toMatchObject({ problem: 'unknown', problemText: 'Unknown' });
		expect(m.problems).toBe(3);
		// Both dead ones are the last two choices; every live one comes before them.
		const dead = leak.choices.map((c) => c.problem !== null);
		expect(dead).toEqual([true, true]);
		const firstDead = dead.indexOf(true);
		expect(dead.slice(firstDead).every(Boolean)).toBe(true);
		expect(leak.choices.filter((c) => c.problem !== null).map((c) => c.label)[0]).toMatch(/^\u26a0 /);
	});

	it('lists a live candidate before a dead one even when the dead one sorts first by name', () => {
		const m = model(
			world({}, [
				haState('sensor.test_aaa_temperature', 'unavailable', {
					device_class: 'temperature',
					friendly_name: 'Aaa Temperature'
				}),
				haState('sensor.test_zzz_temperature', '50', {
					device_class: 'temperature',
					friendly_name: 'Zzz Temperature'
				})
			])
		);
		const ids = row(m, 'outdoor_temp_entity').choices.map((c) => c.id);
		expect(ids.indexOf('sensor.test_zzz_temperature')).toBeLessThan(ids.indexOf('sensor.test_aaa_temperature'));
		expect(ids[ids.length - 1]).toBe('sensor.test_aaa_temperature');
	});

	it('does not call anything missing before Home Assistant has answered, and says so', () => {
		const m = model([], { known: false });
		expect(m.problems).toBe(0);
		expect(m.note).toBe('waiting');
		expect(row(m, 'weather_entity').now[0]).toMatchObject({ problem: null, state: 'not checked yet' });
		expect(model(world(), { offline: true }).note).toBe('offline');
		expect(model(world()).note).toBeNull();
	});

	it('does not call a configured calendar missing while the calendar exists (calendars are not state-tracked)', () => {
		const m = model(world());
		expect(row(m, 'family_calendar').now[0]).toMatchObject({ problem: null, state: 'off' });
		const gone = model(world({ 'calendar.test_family': null }));
		expect(row(gone, 'family_calendar').now[0].problem).toBe('missing');
	});

	it('gives each safety sensor candidate a place field, filled from the config', () => {
		const m = model(world());
		const leak = row(m, 'leak_sensors');
		expect(leak.choices.map((c) => [c.id, c.place])).toEqual([
			['binary_sensor.test_leak_garage', 'garage'],
			['binary_sensor.test_leak_meter', 'water meter']
		]);
		expect(row(m, 'door_sensors').choices.every((c) => c.place === null)).toBe(true);
	});

	it('shows the form choices instead of the config when it is given them', () => {
		const base = configToOptions(setup({ now: '2026-03-11T19:00:00Z' }));
		const chosen = optionsFromPairs(
			[
				['f', '1'],
				['outdoor_temp_entity', ''],
				['outdoor_temp_entity__other', 'sensor.test_typed_temperature'],
				['leak_sensors', 'binary_sensor.test_leak_meter']
			],
			base
		);
		const m = model(world(), { chosen });
		const outdoor = row(m, 'outdoor_temp_entity');
		expect(outdoor.choices.find((c) => c.selected)?.id).toBe('sensor.test_typed_temperature');
		// A typed id that no state shows is not called missing: the page cannot know.
		expect(outdoor.choices.find((c) => c.selected)?.problem).toBeNull();
		expect(row(m, 'leak_sensors').choices.filter((c) => c.selected).map((c) => c.id)).toEqual([
			'binary_sensor.test_leak_meter'
		]);
		expect(m.yaml).toContain('outdoor_temp_entity: sensor.test_typed_temperature');
	});

	it('shows no attribute beyond name, state, unit and class', () => {
		const m = model(
			world({}, [
				haState('sensor.test_extra_temperature', '55', {
					device_class: 'temperature',
					friendly_name: 'Extra',
					latitude: 41.2345,
					access_token: 'tok-123',
					entity_picture: '/local/secret.png'
				})
			])
		);
		const text = JSON.stringify(m);
		for (const s of ['41.2345', 'tok-123', 'secret.png']) expect(text).not.toContain(s);
	});

	it('never lists an entity no rule selects', () => {
		const m = model(world({}, [haState('light.test_lamp', 'on', { friendly_name: 'Lamp' }), haState('sensor.test_unrelated_power', '9', { device_class: 'power' })]));
		const text = JSON.stringify(m);
		expect(text).not.toContain('light.test_lamp');
		expect(text).not.toContain('test_unrelated_power');
	});

	it('gives every non-entity option an input of the right kind, filled with the current value', () => {
		const m = model(world());
		const by = Object.fromEntries(m.settings.map((s) => [s.key, s]));
		expect(by.morning_start).toMatchObject({ inputType: 'time', value: '05:30' });
		expect(by.day_shows.choices.map((c) => c.value)).toEqual(['morning', 'evening', 'night', 'ambient']);
		expect(by.day_shows.value).toBe('ambient');
		expect(by.prep_buffer_min).toMatchObject({ inputType: 'number', min: 0, max: 180, step: '1', value: '15' });
		expect(by.ui_scale).toMatchObject({ min: 0.6, max: 1.4, value: '1' });
		expect(by.indoor_humidity_high.blankHint).toBe('Leave blank to turn this off.');
		expect(by.nws_alerts).toMatchObject({ kind: 'bool', checked: false });
		expect(by.time_format.choices.map((c) => c.value)).toEqual(['auto', '12', '24']);
		expect(by.time_format.value).toBe('12');
		const noGroup = Object.keys(by);
		expect(noGroup).not.toContain('weather_entity');
		expect(noGroup).not.toContain('sensor_places');
	});

	it('uses a text box for a 24:00 end of day, which a time input cannot show', () => {
		const cfg = setup({ config: { dayparts: { eveningEnd: '24:00' } } });
		const m = model(world(), { config: cfg });
		expect(m.settings.find((s) => s.key === 'evening_end')).toMatchObject({ inputType: 'text', value: '24:00' });
	});
});

// ---------------------------------------------------------------------------- the round trip

/** The options as config.yaml's `options:` writes them, then fed through the app's own path. */
function throughApp(o: Record<string, unknown>): Options {
	const cfg = normalizeConfig(optionsToConfig(o as AddonOptions));
	return configToOptions(cfg);
}

describe('options to config to options', () => {
	it('gives the same options for the defaults in config.yaml', () => {
		const defaults = configSection('options');
		const back = throughApp(defaults);
		for (const [k, v] of Object.entries(defaults)) {
			if (k === 'setup_page') continue;
			expect(back[k], k).toEqual(v);
		}
		// Keys the defaults leave out come back as their documented defaults, and stay put.
		expect(throughApp(back as Record<string, unknown>)).toEqual(back);
	});

	it('gives the same options for a filled-in example', () => {
		const filled: Record<string, unknown> = {
			weather_entity: 'weather.test_home',
			outdoor_weather_entity: 'weather.test_station',
			indoor_temp_entity: 'sensor.test_kitchen_temperature',
			indoor_humidity_entity: 'sensor.test_kitchen_humidity',
			outdoor_temp_entity: 'sensor.test_outdoor_temperature',
			outdoor_humidity_entity: 'sensor.test_outdoor_humidity',
			outdoor_wind_entity: 'sensor.test_outdoor_wind',
			outdoor_aqi_entity: 'sensor.test_outdoor_aqi',
			indoor_aqi_entity: 'sensor.test_kitchen_aqi',
			energy_today_entity: 'sensor.test_energy_today',
			water_today_entity: 'sensor.test_water_today',
			gas_total_entity: 'sensor.test_gas_total',
			family_calendar: 'calendar.test_family',
			bins_source: 'todo.test_bins',
			nws_alert_entity: 'sensor.test_nws_alerts',
			leak_sensors: ['binary_sensor.test_leak_garage', 'binary_sensor.test_leak_meter'],
			co_sensors: ['sensor.test_co_upstairs', 'binary_sensor.test_co_hall'],
			smoke_sensors: ['binary_sensor.test_smoke_hall'],
			sensor_places: [
				{ entity: 'binary_sensor.test_leak_garage', place: 'garage' },
				{ entity: 'sensor.test_co_upstairs', place: 'upstairs hall' }
			],
			radon_sensor: 'sensor.test_radon',
			door_sensors: ['binary_sensor.test_front_door'],
			garage_doors: ['cover.test_garage_door'],
			birdnet_sensor: 'sensor.test_birdnet',
			commute_sensor: 'sensor.test_commute',
			workday_sensor: 'binary_sensor.test_workday',
			commute_presence: 'person.test_person',
			market_entities: ['sensor.test_sp500'],
			morning_start: '06:00',
			morning_end: '10:15',
			evening_start: '17:00',
			evening_end: '23:00',
			day_shows: 'morning',
			prep_buffer_min: 20,
			aqi_alert_threshold: 100,
			co_alert_ppm: 12,
			radon_alert_pci_l: 2.7,
			indoor_humidity_high: 55,
			indoor_temp_low: 52.5,
			sensor_silent_hours: 8,
			max_alerts: 4,
			bird_max_age_hours: 24,
			rain_prob_threshold: 50,
			gas_therms_per_ft3: 0.0104,
			ui_scale: 1.2,
			language: 'es',
			time_format: '24',
			nws_alerts: false,
			nws_user_agent: 'sideboard-test (contact@example.test)',
			editor_mode: 'live',
			news_feeds: ['event.test_feed'],
			editor_url: 'http://127.0.0.1:11434/api/chat',
			editor_model: 'test-model:1b',
			editor_minutes: 45
		};
		expect(throughApp(filled)).toEqual(filled);
	});

	it('shows the default editor address as blank, so the YAML leaves it out', () => {
		expect(throughApp({ editor_url: 'https://ollama.com/api/chat' }).editor_url).toBe('');
		expect(throughApp({}).editor_url).toBe('');
		expect(throughApp({}).editor_mode).toBe('off');
		expect(throughApp({}).editor_minutes).toBe(15);
		expect(throughApp({}).news_feeds).toEqual([]);
	});

	it('writes a single digit hour as two digits, as the schema wants', () => {
		expect(throughApp({ morning_start: '5:30' }).morning_start).toBe('05:30');
	});

	it('boots a 1.1.0 options file with no setup_page and leaves the page on', () => {
		const cfg = normalizeConfig(optionsToConfig({ weather_entity: 'weather.test_home' }));
		expect(cfg.setupPage).toBe(true);
		expect(normalizeConfig({}).setupPage).toBe(true);
		expect(normalizeConfig(optionsToConfig({ setup_page: true })).setupPage).toBe(true);
		expect(normalizeConfig(optionsToConfig({ setup_page: false })).setupPage).toBe(false);
	});
});

// ------------------------------------------------------------------------------------ YAML

const EXAMPLE: Options = {
	weather_entity: 'weather.test_home',
	outdoor_weather_entity: '',
	indoor_temp_entity: 'sensor.test_kitchen_temperature',
	indoor_humidity_entity: '',
	outdoor_temp_entity: '',
	outdoor_humidity_entity: '',
	outdoor_wind_entity: '',
	outdoor_aqi_entity: 'sensor.test_outdoor_aqi',
	indoor_aqi_entity: '',
	energy_today_entity: '',
	water_today_entity: '',
	gas_total_entity: '',
	family_calendar: 'calendar.test_family',
	bins_source: '',
	nws_alert_entity: '',
	leak_sensors: ['binary_sensor.test_leak_garage', 'binary_sensor.test_leak_meter'],
	co_sensors: [],
	smoke_sensors: [],
	sensor_places: [
		{ entity: 'binary_sensor.test_leak_garage', place: 'garage' },
		{ entity: 'binary_sensor.test_leak_meter', place: 'kid\u2019s "den": #2, \\ back' }
	],
	radon_sensor: '',
	door_sensors: [],
	garage_doors: [],
	birdnet_sensor: '',
	commute_sensor: '',
	workday_sensor: '',
	commute_presence: '',
	market_entities: [],
	morning_start: '05:30',
	morning_end: '09:30',
	evening_start: '16:30',
	evening_end: '22:30',
	day_shows: 'ambient',
	prep_buffer_min: 15,
	aqi_alert_threshold: 125,
	co_alert_ppm: 9,
	radon_alert_pci_l: 4,
	indoor_humidity_high: 60,
	indoor_temp_low: null,
	sensor_silent_hours: null,
	max_alerts: 3,
	bird_max_age_hours: 12,
	rain_prob_threshold: 40,
	gas_therms_per_ft3: 0.01037,
	ui_scale: 1,
	language: 'yes',
	time_format: '12',
	nws_alerts: true,
	nws_user_agent: 'sideboard test: (contact@example.test) #1 caf\u00e9',
	editor_mode: 'shadow',
	news_feeds: ['event.test_feed', 'sensor.test_titles'],
	editor_url: 'http://127.0.0.1:11434/api/chat',
	editor_model: 'test-model:1b',
	editor_minutes: 30
};

describe('the YAML', () => {
	it('parses back to the same options, including quoting, an empty list and sensor_places', () => {
		const text = optionsToYaml(EXAMPLE);
		const back = parseYaml(text);
		const expected = Object.fromEntries(Object.entries(EXAMPLE).filter(([, v]) => v !== null));
		expect(back).toEqual(expected);
		// Spot checks on the text itself.
		expect(text).toContain('co_sensors: []\n');
		expect(text).toContain('time_format: "12"\n');
		expect(text).toContain('morning_start: "05:30"\n');
		expect(text).toContain('language: "yes"\n');
		expect(text).toContain('outdoor_weather_entity: ""\n');
		expect(text).toContain('sensor_places:\n  - entity: binary_sensor.test_leak_garage\n    place: garage\n');
		expect(text).toContain('place: "kid\u2019s \\"den\\": #2, \\\\ back"\n');
		expect(text).toContain('leak_sensors:\n  - binary_sensor.test_leak_garage\n');
		expect(text).not.toContain('indoor_temp_low');
		expect(text.endsWith('\n')).toBe(true);
	});

	it('is in the table order and leaves a blank nullable number out', () => {
		const keys = Object.keys(parseYaml(optionsToYaml(EXAMPLE)));
		const order = OPTION_SPECS.map((s) => s.key).filter((k) => !['indoor_temp_low', 'sensor_silent_hours'].includes(k));
		expect(keys).toEqual(order);
	});

	it('every key it writes is a key of the schema', () => {
		const schema = Object.keys(configSection('schema'));
		for (const k of Object.keys(parseYaml(optionsToYaml(EXAMPLE)))) expect(schema).toContain(k);
	});

	it('quotes what YAML would misread', () => {
		for (const [raw, quoted] of [
			['', '""'],
			['yes', '"yes"'],
			['No', '"No"'],
			['null', '"null"'],
			['true', '"true"'],
			['12', '"12"'],
			['05:30', '"05:30"'],
			['a: b', '"a: b"'],
			['# x', '"# x"'],
			['say "hi"', '"say \\"hi\\""'],
			['back\\slash', '"back\\\\slash"'],
			['two\nlines', '"two\\nlines"'],
			['sensor.test_a', 'sensor.test_a'],
			['auto', 'auto'],
			['day-board-addon', 'day-board-addon'],
			['water meter', 'water meter'],
			['no  double', '"no  double"'],
			[' lead', '" lead"'],
			['trail ', '"trail "'],
			['a #b', '"a #b"'],
			['yes please', 'yes please']
		]) {
			expect(yamlString(raw), JSON.stringify(raw)).toBe(quoted);
			expect(scalar(yamlString(raw))).toBe(raw);
		}
	});

	it('writes numbers without an exponent', () => {
		const text = optionsToYaml({ ...EXAMPLE, gas_therms_per_ft3: 0.0000001 });
		expect(text).toContain('gas_therms_per_ft3: 0.0000001\n');
	});

	it('the default config (through the app and back) writes a YAML that parses to the same options', () => {
		const back = throughApp(configSection('options'));
		const parsed = parseYaml(optionsToYaml(back));
		const leftOut = (k: string, v: unknown) => v === null || (v === '' && OPTION_SPECS.find((s) => s.key === k)?.omitBlank === true);
		for (const [k, v] of Object.entries(back)) if (!leftOut(k, v)) expect(parsed[k], k).toEqual(v);
		// The defaults do not name a model address or a model, so the YAML leaves both out.
		expect(parsed).not.toHaveProperty('editor_url');
		expect(parsed).not.toHaveProperty('editor_model');
	});

	it('leaves a blank editor address and model out, and never writes the editor key', () => {
		const text = optionsToYaml({ ...EXAMPLE, editor_url: '', editor_model: '  ', editor_api_key: 'secret-key-value' });
		expect(text).not.toContain('editor_url');
		expect(text).not.toContain('editor_model');
		expect(text).not.toContain('editor_api_key');
		expect(text).not.toContain('secret-key-value');
		expect(text).toContain('editor_mode: shadow\n');
		expect(text).toContain('editor_minutes: 30\n');
		expect(text).toContain('news_feeds:\n  - event.test_feed\n  - sensor.test_titles\n');
		expect(optionsToYaml({ ...EXAMPLE, editor_mode: 'off' })).toContain('editor_mode: "off"\n');
	});
});

describe('the form reader', () => {
	const base = EXAMPLE;
	const read = (pairs: [string, string][]) => optionsFromPairs(pairs, base);

	it('lets a typed id win over the dropdown and ignores one that is not an entity id', () => {
		expect(read([['weather_entity', 'weather.test_a'], ['weather_entity__other', ' Weather.Test_B ']]).weather_entity).toBe('weather.test_b');
		expect(read([['weather_entity', 'weather.test_a'], ['weather_entity__other', 'not an id']]).weather_entity).toBe('weather.test_a');
		expect(read([['weather_entity', '']]).weather_entity).toBe('');
	});

	it('collects ticked boxes and typed ids for a list, without repeats, and an empty list when none', () => {
		const o = read([
			['leak_sensors', 'binary_sensor.test_a'],
			['leak_sensors', 'binary_sensor.test_b'],
			['leak_sensors__other', 'binary_sensor.test_b, binary_sensor.test_c nonsense']
		]);
		expect(o.leak_sensors).toEqual(['binary_sensor.test_a', 'binary_sensor.test_b', 'binary_sensor.test_c']);
		expect(read([]).leak_sensors).toEqual([]);
	});

	it('writes place rows only for selected safety sensors with text, and keeps rows that have no field', () => {
		const o = optionsFromPairs(
			[
				['leak_sensors', 'binary_sensor.test_a'],
				['co_sensors', 'sensor.test_co'],
				['place:binary_sensor.test_a', ' garage '],
				['place:binary_sensor.test_b', 'unselected, dropped'],
				['place:sensor.test_co', '']
			],
			{ ...base, sensor_places: [{ entity: 'sensor.test_kept', place: 'kept' }, { entity: 'binary_sensor.test_a', place: 'old' }] }
		);
		expect(o.sensor_places).toEqual([
			{ entity: 'binary_sensor.test_a', place: 'garage' },
			{ entity: 'sensor.test_kept', place: 'kept' }
		]);
	});

	it('reads numbers, times, selects and booleans, falling back to the current value', () => {
		const o = read([
			['morning_start', '6:05'],
			['morning_end', '25:99'],
			['day_shows', 'bogus'],
			['prep_buffer_min', '400'],
			['aqi_alert_threshold', 'abc'],
			['indoor_humidity_high', ''],
			['indoor_temp_low', '50.5'],
			['ui_scale', '9'],
			['time_format', '24'],
			['nws_user_agent', ' ']
		]);
		expect(o.morning_start).toBe('06:05');
		expect(o.morning_end).toBe('09:30');
		expect(o.day_shows).toBe('ambient');
		expect(o.prep_buffer_min).toBe(180);
		expect(o.aqi_alert_threshold).toBe(125);
		expect(o.indoor_humidity_high).toBeNull();
		expect(o.indoor_temp_low).toBe(50.5);
		expect(o.ui_scale).toBe(1.4);
		expect(o.time_format).toBe('24');
		expect(o.nws_alerts).toBe(false); // an unchecked box is absent from the form
		expect(read([['nws_alerts', 'true']]).nws_alerts).toBe(true);
		expect(o.nws_user_agent).toBe(base.nws_user_agent);
	});

	it('round trips the current options through the form fields a browser would send', () => {
		const pairs: [string, string][] = [];
		for (const spec of OPTION_SPECS) {
			const v = EXAMPLE[spec.key];
			if (spec.kind === 'entities') for (const id of v as string[]) pairs.push([spec.key, id]);
			else if (spec.kind === 'places') {
				for (const r of v as { entity: string; place: string }[]) pairs.push([`place:${r.entity}`, r.place]);
			} else if (spec.kind === 'bool') {
				if (v) pairs.push([spec.key, 'true']);
			} else pairs.push([spec.key, v === null ? '' : String(v)]);
		}
		expect(optionsFromPairs(pairs, EXAMPLE)).toEqual(EXAMPLE);
	});
});

// -------------------------------------------------------------------------- the route load

describe('GET /setup', () => {
	const vm = { locale: 'en-US' };
	const event = (qs = '') =>
		({ url: new URL(`http://127.0.0.1/setup${qs}`), parent: async () => ({ vm }) }) as never;

	it('answers 404 when setup_page is false', async () => {
		setup({ config: { setupPage: false } });
		await expect(load(event())).rejects.toMatchObject({ status: 404 });
		setup({ config: { setupPage: false } });
		await expect(load(event('?f=1&lang=es'))).rejects.toMatchObject({ status: 404 });
	});

	it('serves the page when the key is true or absent', async () => {
		setup({ config: { setupPage: true } });
		const a = (await load(event())) as { model: SetupModel };
		expect(a.model.yaml).toContain('weather_entity: weather.test_home');
		setup();
		const b = (await load(event())) as { model: SetupModel };
		expect(b.model.groups).toHaveLength(9);
	});

	it('follows the locale, and ?lang= overrides it', async () => {
		setup();
		expect(((await load(event())) as { model: SetupModel }).model.lang).toBe('en');
		expect(((await load(event('?lang=es'))) as { model: SetupModel }).model.lang).toBe('es');
		expect(pickLang(null, 'es-MX')).toBe('es');
		expect(pickLang('en', 'es-MX')).toBe('en');
		expect(pickLang('fr', 'en-US')).toBe('en');
	});

	it('reads only: it makes no call to Home Assistant', async () => {
		const real = globalThis.fetch;
		let calls = 0;
		globalThis.fetch = (async () => {
			calls += 1;
			throw new Error('no network in this test');
		}) as typeof fetch;
		try {
			setup();
			await load(event('?f=1'));
		} finally {
			globalThis.fetch = real;
		}
		expect(calls).toBe(0);
	});
});

// --------------------------------------------------------------------------------- the words

/** Strings that are the same word in both languages. None are needed today. */
const ALLOWED_SAME = new Set<string>();

function flatten(prefix: string, v: unknown, out: Map<string, string>): void {
	if (typeof v === 'string') out.set(prefix, v);
	else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) flatten(`${prefix}.${k}`, x, out);
}

describe('the page words', () => {
	const en = new Map<string, string>();
	const es = new Map<string, string>();
	flatten('w', WORDS.en, en);
	flatten('w', WORDS.es, es);

	it('exist in English and Spanish under the same keys', () => {
		expect([...es.keys()].sort()).toEqual([...en.keys()].sort());
		for (const spec of OPTION_SPECS) {
			if (spec.kind === 'places') continue; // its fields sit under the safety lists
			expect(WORDS.en.options[spec.key], spec.key).toBeTruthy();
			expect(WORDS.es.options[spec.key], spec.key).toBeTruthy();
		}
	});

	it('leave no English in the Spanish table', () => {
		const same = [...en].filter(([k, v]) => es.get(k) === v && !ALLOWED_SAME.has(v));
		expect(same.map(([k]) => k)).toEqual([]);
	});

	it('have no empty string, no em dash and no en dash', () => {
		for (const [k, v] of [...en, ...es]) {
			expect(v.trim(), k).not.toBe('');
			expect(v, k).not.toMatch(/[\u2013\u2014]/);
		}
	});

	it('are all in the Spanish model when the page is in Spanish', () => {
		const m = model(world(), { lang: 'es' });
		const text = JSON.stringify(m.t) + m.groups.map((g) => g.title).join('');
		expect(text).toContain('Elige una');
		expect(m.groups[0].title).toBe('Clima y exterior');
		expect(m.groups[0].rows[0].name).toBe('Clima');
		expect(JSON.stringify(m.settings)).not.toContain('Morning starts');
	});
});

// A sanity check that the lists above are what they say.
describe('every entity option has help text of one line', () => {
	it('has no line breaks', () => {
		for (const w of [WORDS.en, WORDS.es]) for (const o of Object.values(w.options)) expect(o.help).not.toContain('\n');
	});
});

// ------------------------------------------------------------------------ the editor on /setup

describe('the news feeds and the editor key on /setup', () => {
	const feeds = [
		haState('event.test_feed', '2026-03-11T18:00:00+00:00', {
			friendly_name: 'Test Feed',
			title: 'Test headline',
			description: 'Test description',
			event_type: 'feedreader'
		}),
		haState('sensor.test_titles', '3', { friendly_name: 'Test Titles', titles: ['Test one', 'Test two'] }),
		haState('sensor.test_no_feed', '3', { friendly_name: 'Test Not A Feed' })
	];

	it('offers as a checkbox list exactly the entities with a title or a titles list', () => {
		const m = model(world({}, feeds));
		const r = row(m, 'news_feeds');
		expect(r.multi).toBe(true);
		expect(r.choices.map((c) => c.id).sort()).toEqual(['event.test_feed', 'sensor.test_titles']);
		expect(m.groups.find((g) => g.id === 'news')?.rows.map((x) => x.key)).toEqual(['news_feeds']);
	});

	it('ticks the configured feeds and puts them in the YAML', () => {
		const config = setup({ now: '2026-03-11T19:00:00Z', config: { newsFeeds: ['event.test_feed'] } });
		const m = model(world({}, feeds), { config });
		expect(row(m, 'news_feeds').choices.find((c) => c.id === 'event.test_feed')?.selected).toBe(true);
		expect(row(m, 'news_feeds').choices.find((c) => c.id === 'sensor.test_titles')?.selected).toBe(false);
		expect(m.yaml).toContain('news_feeds:\n  - event.test_feed\n');
	});

	it('says in one line, in both languages, that the key is set in the Configuration tab', () => {
		expect(model(world()).t.editorKey).toMatch(/Configuration tab/);
		expect(model(world(), { lang: 'es' }).t.editorKey).toMatch(/pestaña Configuración/);
	});

	it('never carries the key: not in the model, not in the YAML, not in the page load', async () => {
		const secret = 'secret-key-value-123';
		const config = setup({
			now: '2026-03-11T19:00:00Z',
			config: { editorApiKey: secret, editorModel: 'test-model', editorMode: 'shadow' }
		});
		const m = model(world({}, feeds), { config });
		expect(JSON.stringify(m)).not.toContain(secret);
		expect(m.yaml).not.toContain('editor_api_key');
		expect(m.yaml).toContain('editor_model: test-model\n');
		const out = (await load({
			url: new URL('http://127.0.0.1/setup?f=1&editor_api_key=other-secret-456'),
			parent: async () => ({ vm: { locale: 'en-US' } })
		} as never)) as { model: SetupModel };
		expect(JSON.stringify(out)).not.toContain(secret);
		expect(JSON.stringify(out)).not.toContain('other-secret-456');
		expect(out.model.yaml).not.toContain('editor_api_key');
	});
});
