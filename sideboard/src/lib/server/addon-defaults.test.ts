import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normalizeConfig } from '#lib/server/config.ts';
import { optionsToConfig } from '#lib/server/options.ts';
import type { AddonOptions, RawConfig } from '#lib/types.ts';

/**
 * Add-on package checks: `config.yaml` defaults, the form, the translations.
 *
 * The defaults in `config.yaml` are the owner's own entities. This file proves they
 * give the same board as `local.config.json`, and that the form stays short, ordered
 * and fully described. No YAML dependency: the files use a small subset of YAML and
 * `parseYaml` below reads exactly that subset and throws on anything else.
 */

const root = (rel: string) => fileURLToPath(new URL(`../../../${rel}`, import.meta.url));
const repo = (rel: string) => fileURLToPath(new URL(`../../../../${rel}`, import.meta.url));
const read = (file: string) => fs.readFileSync(file, 'utf8');

type Y = string | number | boolean | null | Y[] | { [key: string]: Y };
type YMap = { [key: string]: Y };

function scalar(raw: string): Y {
	const t = raw.trim();
	if (t === '[]') return [];
	if (t.startsWith('"')) {
		if (t.length < 2 || !t.endsWith('"')) throw new Error(`unterminated string: ${t}`);
		const inner = t.slice(1, -1);
		if (inner.includes('"') || inner.includes('\\')) throw new Error(`unsupported escape: ${t}`);
		return inner;
	}
	if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
	if (t === 'true') return true;
	if (t === 'false') return false;
	if (t === 'null' || t === '~') return null;
	return t;
}

const KEY = /^([^\s:"'-][^\s:]*):(?: (.*))?$/;

/** A YAML subset: block maps, block lists, `[]`, quoted and plain scalars, full-line comments. */
function parseYaml(text: string): YMap {
	if (text.includes('\t')) throw new Error('tab in YAML');
	const lines = text
		.split('\n')
		.map((l) => ({ indent: l.length - l.trimStart().length, text: l.trim() }))
		.filter((l) => l.text !== '' && !l.text.startsWith('#'));
	let pos = 0;

	function block(indent: number): Y {
		return lines[pos].text.startsWith('- ') ? list(indent) : map(indent);
	}

	function map(indent: number, first?: { key: string; value: string | undefined }): YMap {
		const out: YMap = {};
		let pending = first;
		while (pending || (pos < lines.length && lines[pos].indent === indent && !lines[pos].text.startsWith('- '))) {
			let key: string;
			let value: string | undefined;
			if (pending) {
				({ key, value } = pending);
				pending = undefined;
			} else {
				const m = KEY.exec(lines[pos].text);
				if (!m) throw new Error(`cannot read line: ${lines[pos].text}`);
				key = m[1];
				value = m[2];
				pos++;
			}
			if (key in out) throw new Error(`duplicate key ${key}`);
			if (value !== undefined && value !== '') {
				out[key] = scalar(value);
			} else if (pos < lines.length && lines[pos].indent > indent) {
				out[key] = block(lines[pos].indent);
			} else {
				out[key] = null;
			}
		}
		return out;
	}

	function list(indent: number): Y[] {
		const out: Y[] = [];
		while (pos < lines.length && lines[pos].indent === indent && lines[pos].text.startsWith('- ')) {
			const rest = lines[pos].text.slice(2);
			const m = KEY.exec(rest);
			pos++;
			if (m) {
				// `- key: value` opens a map whose other keys sit two columns in.
				out.push(map(indent + 2, { key: m[1], value: m[2] }));
			} else {
				out.push(scalar(rest));
			}
		}
		return out;
	}

	const top = block(0);
	if (pos !== lines.length) throw new Error(`unparsed line: ${lines[pos].text}`);
	return top as YMap;
}

const config = parseYaml(read(root('config.yaml')));
const options = config.options as YMap;
const schema = config.schema as YMap;
const local = JSON.parse(read(repo('local.config.json'))) as RawConfig;

/** The schema type text of a key, or the JSON of a nested one. */
const typeOf = (key: string): string => {
	const t = schema[key];
	return typeof t === 'string' ? t : JSON.stringify(t);
};
const isOptional = (key: string): boolean => {
	const t = schema[key];
	const head = Array.isArray(t) ? t[0] : t;
	return typeof head === 'string' && head.endsWith('?');
};

/** Every path of a plain object to its JSON value, for a readable diff. */
function flatten(value: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
	} else {
		out[prefix] = JSON.stringify(value);
	}
	return out;
}

/**
 * The only keys where the add-on defaults are deliberately not the dev config.
 *  - haUrl: the add-on reaches Home Assistant through the Supervisor proxy, never a LAN URL.
 *  - nws.userAgent: the add-on ships a placeholder contact (every installer must put their own
 *    address in it), where the dev config carries the owner's real one.
 */
const DELIBERATE_DIFFERENCES = ['haUrl', 'nws.userAgent'];

/** The form, top to bottom. Related options sit together. */
const FORM_ORDER = [
	// weather and outdoors
	'weather_entity',
	'outdoor_weather_entity',
	'outdoor_temp_entity',
	'outdoor_humidity_entity',
	'outdoor_wind_entity',
	'nws_alerts',
	'nws_alert_entity',
	'nws_user_agent',
	// indoors
	'indoor_temp_entity',
	'indoor_humidity_entity',
	// air
	'outdoor_aqi_entity',
	'indoor_aqi_entity',
	'radon_sensor',
	// energy
	'energy_today_entity',
	'water_today_entity',
	'gas_total_entity',
	'gas_therms_per_ft3',
	// calendars
	'family_calendar',
	'bins_source',
	// safety sensors and their places
	'leak_sensors',
	'co_sensors',
	'smoke_sensors',
	'sensor_places',
	// doors
	'door_sensors',
	'garage_doors',
	// commute, and the bird
	'commute_sensor',
	'workday_sensor',
	'commute_presence',
	'market_entities',
	'birdnet_sensor',
	'bird_max_age_hours',
	// screen times
	'morning_start',
	'morning_end',
	'evening_start',
	'evening_end',
	'day_shows',
	'prep_buffer_min',
	// thresholds
	'aqi_alert_threshold',
	'co_alert_ppm',
	'radon_alert_pci_l',
	'indoor_humidity_high',
	'indoor_temp_low',
	'sensor_silent_hours',
	'max_alerts',
	'rain_prob_threshold',
	// display and language
	'ui_scale',
	'language',
	'time_format',
	// the setup page, then the editor and its feeds
	'setup_page',
	'editor_mode',
	'editor_url',
	'editor_api_key',
	'editor_model',
	'editor_minutes',
	'news_feeds'
];

/**
 * Tuning options: optional, no default, hidden behind "Show unused optional configuration
 * options". Each is allowed to be hidden only because the app's own default is the owner's value
 * (the equality test below fails if that stops being true).
 */
const HIDDEN = [
	'gas_therms_per_ft3',
	'birdnet_sensor',
	'bird_max_age_hours',
	'prep_buffer_min',
	'max_alerts',
	'rain_prob_threshold',
	'time_format',
	'editor_url',
	'editor_api_key',
	'editor_model',
	'editor_minutes'
];

/**
 * The schema as it stood before phase 3, per key: 1.1.0 plus the v2 keys (`main:sideboard/config.yaml`
 * has the first 37 of these). A 1.1.0 options file must validate, so every key stays and its type
 * stays the same or only gains a `?`.
 */
const V1_SCHEMA: Record<string, string> = {
	weather_entity: 'str',
	outdoor_weather_entity: 'str?',
	indoor_temp_entity: 'str?',
	indoor_humidity_entity: 'str?',
	outdoor_temp_entity: 'str?',
	outdoor_humidity_entity: 'str?',
	outdoor_wind_entity: 'str?',
	outdoor_aqi_entity: 'str?',
	indoor_aqi_entity: 'str?',
	energy_today_entity: 'str?',
	water_today_entity: 'str?',
	gas_total_entity: 'str?',
	family_calendar: 'str',
	bins_source: 'str?',
	nws_alert_entity: 'str?',
	radon_sensor: 'str?',
	birdnet_sensor: 'str?',
	commute_sensor: 'str?',
	workday_sensor: 'str?',
	commute_presence: 'str?',
	morning_start: 'match(^\\d{2}:\\d{2}$)',
	morning_end: 'match(^\\d{2}:\\d{2}$)',
	evening_start: 'match(^\\d{2}:\\d{2}$)',
	evening_end: 'match(^\\d{2}:\\d{2}$)',
	day_shows: 'list(morning|evening|night|ambient)',
	prep_buffer_min: 'int(0,180)',
	aqi_alert_threshold: 'int(0,500)',
	co_alert_ppm: 'int(0,1000)',
	radon_alert_pci_l: 'float',
	indoor_humidity_high: 'int(0,100)?',
	indoor_temp_low: 'float?',
	sensor_silent_hours: 'int(1,720)?',
	max_alerts: 'int(1,6)',
	bird_max_age_hours: 'int(1,72)',
	rain_prob_threshold: 'int(0,100)',
	gas_therms_per_ft3: 'float',
	ui_scale: 'float(0.6,1.4)?',
	language: 'str?',
	time_format: 'list(auto|12|24)',
	nws_alerts: 'bool',
	nws_user_agent: 'str'
};
const V1_LISTS = ['leak_sensors', 'co_sensors', 'smoke_sensors', 'door_sensors', 'garage_doors'];
/** Keys added after the v2 schema above: the setup page, then the editor and its feeds. */
const NEW_KEYS = ['setup_page', 'editor_mode', 'editor_url', 'editor_api_key', 'editor_model', 'editor_minutes', 'news_feeds', 'market_entities'];

describe('config.yaml defaults are the owner\'s board', () => {
	const fromOptions = normalizeConfig(optionsToConfig(options as unknown as AddonOptions));
	const fromLocal = normalizeConfig(local);

	it('gives the same config as local.config.json, except the listed keys', () => {
		const a = flatten(fromOptions);
		const b = flatten(fromLocal);
		const differing = [...new Set([...Object.keys(a), ...Object.keys(b)])]
			.filter((k) => a[k] !== b[k])
			.sort();
		expect(differing).toEqual([...DELIBERATE_DIFFERENCES].sort());
	});

	it('differs on haUrl and the NWS contact for the stated reasons', () => {
		expect(fromOptions.haUrl).toBeNull();
		expect(fromLocal.haUrl).toMatch(/^http/);
		expect(fromOptions.nws.userAgent).toBe('day-board-addon (set-your-contact@email.here)');
		expect(fromLocal.nws.userAgent).not.toBe(fromOptions.nws.userAgent);
	});

	it('keeps the owner\'s three empty keys empty', () => {
		expect(fromOptions.entities.coSensors).toEqual([]);
		expect(fromOptions.entities.smokeSensors).toEqual([]);
		expect(fromOptions.entities.birdnetSensor).toBeNull();
	});

	it('an options file with only the visible defaults boots the same board as the full one', () => {
		// The hidden keys are absent from `options`, so this is the file the Supervisor writes.
		for (const k of HIDDEN) expect(options).not.toHaveProperty(k);
		expect(normalizeConfig(optionsToConfig({} as AddonOptions)).maxAlerts).toBe(fromOptions.maxAlerts);
	});
});

describe('the options form', () => {
	const schemaKeys = Object.keys(schema);

	it('is in the planned order, with related options together', () => {
		expect(schemaKeys).toEqual(FORM_ORDER);
	});

	it('shows by default every option that has a default, and hides exactly the tuning ones', () => {
		const shown = schemaKeys.filter((k) => k in options);
		const hidden = schemaKeys.filter((k) => !(k in options));
		expect(hidden).toEqual(FORM_ORDER.filter((k) => HIDDEN.includes(k)));
		// A default needs a schema entry.
		expect(Object.keys(options).filter((k) => !schemaKeys.includes(k))).toEqual([]);
		expect(shown.length + hidden.length).toBe(schemaKeys.length);
	});

	it('hides only optional options, so a missing key never blocks the add-on from starting', () => {
		for (const k of schemaKeys) {
			if (!(k in options)) expect(isOptional(k), `${k} is hidden but required`).toBe(true);
		}
		// Required options always have a default: the Supervisor would otherwise make the user fill them in.
		for (const k of schemaKeys) {
			if (!isOptional(k)) expect(k in options, `${k} is required and has no default`).toBe(true);
		}
	});

	it('keeps every 1.x option, with the same type or the same type made optional', () => {
		for (const [k, v1] of Object.entries(V1_SCHEMA)) {
			expect(schemaKeys, k).toContain(k);
			const now = typeOf(k);
			expect([v1, `${v1}?`], `${k} was ${v1}, is ${now}`).toContain(now);
		}
		for (const k of V1_LISTS) expect(schema[k], k).toEqual(['str']);
		expect(schema.sensor_places).toEqual([{ entity: 'str', place: 'str' }]);
		expect(schemaKeys.length).toBe(Object.keys(V1_SCHEMA).length + V1_LISTS.length + 1 + NEW_KEYS.length);
	});

	it('adds the setup page and the editor as optional keys, and the feed list as a list of str', () => {
		for (const k of NEW_KEYS) expect(schemaKeys, k).toContain(k);
		expect(typeOf('setup_page')).toBe('bool?');
		expect(typeOf('editor_mode')).toBe('list(off|shadow|live)?');
		expect(typeOf('editor_url')).toBe('url?');
		expect(typeOf('editor_api_key')).toBe('password?');
		expect(typeOf('editor_model')).toBe('str?');
		expect(typeOf('editor_minutes')).toBe('int(5,120)?');
		expect(schema.news_feeds).toEqual(['str']);
		// Only the mode and the feed list have a default: the editor is off and no feed is set.
		expect(options.setup_page).toBe(true);
		expect(options.editor_mode).toBe('off');
		expect(options.news_feeds).toEqual([]);
		for (const k of ['editor_url', 'editor_api_key', 'editor_model', 'editor_minutes']) expect(options, k).not.toHaveProperty(k);
	});

	it('has a schema type the Supervisor knows, and no entity picker type', () => {
		const known = /^(bool|email|url|port|str(\(\d*,\d*\))?|password(\(\d*,\d*\))?|int(\(-?\d*,-?\d*\))?|float(\(-?\d*\.?\d+,-?\d*\.?\d*\))?|match\(.*\)|list\(.+\))\??$/;
		const flat = (t: Y): string[] =>
			Array.isArray(t) ? t.flatMap(flat) : t && typeof t === 'object' ? Object.values(t).flatMap(flat) : [String(t)];
		for (const k of schemaKeys) for (const t of flat(schema[k])) expect(t, `${k}: ${t}`).toMatch(known);
	});
});

describe('the add-on package keys', () => {
	it('installs beside 1.x: own slug, name, version and host port', () => {
		expect(config.slug).toBe('sideboard_beta');
		expect(config.name).toBe('Sideboard 2 beta');
		expect(config.version).toMatch(/^\d+\.\d+\.\d+(-beta\.\d+)?$/);
		expect(config.ports).toEqual({ '8090/tcp': 8090 });
		expect(config.webui).toBe('http://[HOST]:[PORT:8090]');
		expect(config.init).toBe(false);
		expect(config.homeassistant_api).toBe(true);
		expect(config.map).toEqual([{ type: 'addon_config', read_only: false }]);
		expect(config.arch).toEqual(['amd64', 'aarch64']);
	});

	it('has no ingress, no Supervisor API and no prebuilt image yet', () => {
		for (const k of ['ingress', 'hassio_api', 'image', 'ports_description']) expect(config, k).not.toHaveProperty(k);
	});

	it('has a CHANGELOG entry for the version in config.yaml', () => {
		const version = String(config.version);
		expect(read(root('CHANGELOG.md'))).toMatch(new RegExp('^## ' + version.replace(/\./g, '\\.') + '$', 'm'));
	});

	it('has a Dockerfile that sets what the runtime needs', () => {
		const d = read(root('Dockerfile'));
		for (const re of [
			/pnpm install --frozen-lockfile/,
			/ENV[^\n]*S6_KEEP_ENV=1/,
			/HOST=0\.0\.0\.0/,
			/PORT=8090/,
			/NODE_ENV=production/,
			/icu-data-full/,
			/CMD \["node", "build\/index\.js"\]/
		]) {
			expect(d).toMatch(re);
		}
		expect(d).not.toMatch(/armv7|playwright install/);
	});

	it('has a build workflow that pushes nowhere and reads only', () => {
		const w = read(repo('.github/workflows/addon-build.yml'));
		expect(w).toMatch(/^permissions:\n {2}contents: read$/m);
		expect(w).not.toMatch(/push: true|docker\/login-action|packages: write/);
		expect(w).toMatch(/platforms: linux\/amd64,linux\/arm64/);
	});
});

describe('translations', () => {
	const EXAMPLE_DOMAIN: Record<string, string> = {
		weather_entity: 'weather',
		outdoor_weather_entity: 'weather',
		outdoor_temp_entity: 'sensor',
		outdoor_humidity_entity: 'sensor',
		outdoor_wind_entity: 'sensor',
		nws_alert_entity: 'sensor',
		indoor_temp_entity: 'sensor',
		indoor_humidity_entity: 'sensor',
		outdoor_aqi_entity: 'sensor',
		indoor_aqi_entity: 'sensor',
		radon_sensor: 'sensor',
		energy_today_entity: 'sensor',
		water_today_entity: 'sensor',
		gas_total_entity: 'sensor',
		family_calendar: 'calendar',
		bins_source: 'calendar',
		leak_sensors: 'binary_sensor',
		co_sensors: 'sensor',
		smoke_sensors: 'binary_sensor',
		door_sensors: 'binary_sensor',
		garage_doors: 'cover',
		commute_sensor: 'sensor',
		workday_sensor: 'binary_sensor',
		commute_presence: 'person',
		birdnet_sensor: 'sensor'
	};
	const SAFETY = ['leak_sensors', 'co_sensors', 'smoke_sensors'];
	const OFFLINE: Record<string, RegExp> = { en: /offline/, es: /sin conexión/ };

	for (const lang of ['en', 'es']) {
		const text = read(root(`translations/${lang}.yaml`));
		const t = parseYaml(text) as { configuration: YMap; network: YMap };

		describe(lang, () => {
			it('names and describes every option, and no other', () => {
				expect(Object.keys(t.configuration)).toEqual(Object.keys(schema));
				for (const [k, v] of Object.entries(t.configuration)) {
					const o = v as YMap;
					expect(typeof o.name, `${k} name`).toBe('string');
					expect((o.name as string).length, `${k} name`).toBeGreaterThan(2);
					expect(typeof o.description, `${k} description`).toBe('string');
					expect((o.description as string).length, `${k} description`).toBeGreaterThan(20);
				}
			});

			it('names the two fields of sensor_places', () => {
				const fields = (t.configuration.sensor_places as YMap).fields as YMap;
				expect(Object.keys(fields)).toEqual(['entity', 'place']);
				for (const f of Object.values(fields)) expect(((f as YMap).name as string).length).toBeGreaterThan(2);
			});

			it('gives every entity option an example id of the right kind', () => {
				for (const [k, domain] of Object.entries(EXAMPLE_DOMAIN)) {
					expect((t.configuration[k] as YMap).description as string, k).toContain(`${domain}.`);
				}
			});

			it('says that a safety sensor the board cannot read shows as offline', () => {
				for (const k of SAFETY) {
					expect((t.configuration[k] as YMap).description as string, k).toMatch(OFFLINE[lang]);
				}
			});

			it('describes the port', () => {
				expect(Object.keys(config.ports as YMap)).toEqual(Object.keys(t.network));
				expect(String(t.network['8090/tcp']).length).toBeGreaterThan(10);
			});
		});
	}

	it('says what to put in nws_user_agent, in both languages', () => {
		for (const [lang, re] of [['en', /email/], ['es', /correo/]] as const) {
			const t = parseYaml(read(root(`translations/${lang}.yaml`))) as { configuration: YMap };
			expect((t.configuration.nws_user_agent as YMap).description as string).toMatch(re);
		}
	});
});

describe('copy rules for the files of the package', () => {
	const files = [
		root('config.yaml'),
		root('Dockerfile'),
		root('.dockerignore'),
		root('translations/en.yaml'),
		root('translations/es.yaml'),
		root('DOCS.md'),
		repo('.github/workflows/addon-build.yml')
	];
	for (const f of files) {
		it(`${f.split('/sideboard/').pop()} has no em dash and no en dash`, () => {
			expect(read(f)).not.toMatch(/[\u2013\u2014]/);
		});
	}
});
