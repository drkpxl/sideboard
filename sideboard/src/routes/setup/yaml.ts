/**
 * The add-on's options as the /setup page handles them: the ordered table of keys, the
 * serializer that writes them as YAML, and the reader that turns form fields back into
 * options. Pure code with no imports, because the page runs the same functions in the browser
 * (for the live YAML) and the server runs them for the first paint and the no-JavaScript
 * reload. That is why this file sits beside the page and not under `lib/server`: SvelteKit
 * does not let browser code import from there. `lib/server/setup.ts` re-exports all of it.
 *
 * The order of `OPTION_SPECS` is the order of `options:` in `sideboard/config.yaml`, then the keys that are
 * only in `schema:`, in its order. `setup_page` and `editor_api_key` are left out on purpose.
 * `setup.test.ts` checks both the keys and the order against `config.yaml`.
 */

export type SpecKind =
	| 'entity'
	| 'entities'
	| 'places'
	| 'time'
	| 'int'
	| 'float'
	| 'select'
	| 'bool'
	| 'text';

export interface OptionSpec {
	key: string;
	kind: SpecKind;
	/** An entity option that may be left empty (`str?`). Required ones have no "none" choice. */
	optional?: boolean;
	/** A number that may be blank, and is then left out of the YAML (`int(...)?`, `float?`). */
	nullable?: boolean;
	/** A text that is left out of the YAML when blank (a `url?` must not be an empty string). */
	omitBlank?: boolean;
	min?: number;
	max?: number;
	choices?: readonly string[];
}

export const OPTION_SPECS: readonly OptionSpec[] = [
	// The keys of `options:` in config.yaml, in its order.
	{ key: 'weather_entity', kind: 'entity' },
	{ key: 'outdoor_weather_entity', kind: 'entity', optional: true },
	{ key: 'outdoor_temp_entity', kind: 'entity', optional: true },
	{ key: 'outdoor_humidity_entity', kind: 'entity', optional: true },
	{ key: 'outdoor_wind_entity', kind: 'entity', optional: true },
	{ key: 'nws_alerts', kind: 'bool' },
	{ key: 'nws_alert_entity', kind: 'entity', optional: true },
	{ key: 'nws_user_agent', kind: 'text' },
	{ key: 'indoor_temp_entity', kind: 'entity', optional: true },
	{ key: 'indoor_humidity_entity', kind: 'entity', optional: true },
	{ key: 'outdoor_aqi_entity', kind: 'entity', optional: true },
	{ key: 'indoor_aqi_entity', kind: 'entity', optional: true },
	{ key: 'radon_sensor', kind: 'entity', optional: true },
	{ key: 'energy_today_entity', kind: 'entity', optional: true },
	{ key: 'water_today_entity', kind: 'entity', optional: true },
	{ key: 'gas_total_entity', kind: 'entity', optional: true },
	{ key: 'family_calendar', kind: 'entity' },
	{ key: 'bins_source', kind: 'entity', optional: true },
	{ key: 'leak_sensors', kind: 'entities' },
	{ key: 'co_sensors', kind: 'entities' },
	{ key: 'smoke_sensors', kind: 'entities' },
	{ key: 'sensor_places', kind: 'places' },
	{ key: 'door_sensors', kind: 'entities' },
	{ key: 'garage_doors', kind: 'entities' },
	{ key: 'commute_sensor', kind: 'entity', optional: true },
	{ key: 'workday_sensor', kind: 'entity', optional: true },
	{ key: 'commute_presence', kind: 'entity', optional: true },
	{ key: 'market_entities', kind: 'entities' },
	{ key: 'morning_start', kind: 'time' },
	{ key: 'morning_end', kind: 'time' },
	{ key: 'evening_start', kind: 'time' },
	{ key: 'evening_end', kind: 'time' },
	{ key: 'day_shows', kind: 'select', choices: ['morning', 'evening', 'night', 'ambient'] },
	{ key: 'aqi_alert_threshold', kind: 'int', min: 0, max: 500 },
	{ key: 'co_alert_ppm', kind: 'int', min: 0, max: 1000 },
	{ key: 'radon_alert_pci_l', kind: 'float', min: 0 },
	{ key: 'indoor_humidity_high', kind: 'int', min: 0, max: 100, nullable: true },
	{ key: 'indoor_temp_low', kind: 'float', nullable: true },
	{ key: 'sensor_silent_hours', kind: 'int', min: 1, max: 720, nullable: true },
	{ key: 'ui_scale', kind: 'float', min: 0.6, max: 1.4 },
	{ key: 'language', kind: 'text', optional: true },
	// `setup_page` is the next key of `options:` and is not here: this page cannot be seen while it is false.
	{ key: 'editor_mode', kind: 'select', choices: ['off', 'shadow', 'live'] },
	{ key: 'news_feeds', kind: 'entities' },
	// The keys that are only in `schema:`, in its order.
	{ key: 'gas_therms_per_ft3', kind: 'float', min: 0 },
	{ key: 'birdnet_sensor', kind: 'entity', optional: true },
	{ key: 'bird_max_age_hours', kind: 'int', min: 1, max: 72 },
	{ key: 'prep_buffer_min', kind: 'int', min: 0, max: 180 },
	{ key: 'max_alerts', kind: 'int', min: 1, max: 6 },
	{ key: 'rain_prob_threshold', kind: 'int', min: 0, max: 100 },
	{ key: 'time_format', kind: 'select', choices: ['auto', '12', '24'] },
	// `editor_api_key` is the next schema key and is never here: it is a secret, so the page does not show
	// it and its YAML does not carry it. The page says the key is set in the Configuration tab.
	{ key: 'editor_url', kind: 'text', optional: true, omitBlank: true },
	{ key: 'editor_model', kind: 'text', optional: true, omitBlank: true },
	{ key: 'editor_minutes', kind: 'int', min: 5, max: 120, nullable: true }
];

/** One `sensor_places` row. */
export interface PlaceRow {
	entity: string;
	place: string;
}

/** A value an option can hold. `null` is a blank nullable number (left out of the YAML). */
export type OptionValue = string | number | boolean | string[] | PlaceRow[] | null;
export type Options = Record<string, OptionValue>;

// ----------------------------------------------------------------------------------- writing

// Words and entity ids, with single spaces between words: plain in YAML. Anything else is quoted.
const PLAIN = /^[A-Za-z_][A-Za-z0-9_.-]*( [A-Za-z0-9_.-]+)*$/;
/** Words YAML 1.1 (the parser Home Assistant uses) reads as booleans or null. */
const RESERVED = /^(true|false|yes|no|on|off|y|n|null)$/i;

/** A string as a YAML scalar: plain when that is safe, else double quoted. */
export function yamlString(v: string): string {
	if (PLAIN.test(v) && !RESERVED.test(v)) return v;
	let out = '"';
	for (const ch of v) {
		const c = ch.codePointAt(0) as number;
		if (ch === '\\' || ch === '"') out += `\\${ch}`;
		else if (ch === '\n') out += '\\n';
		else if (ch === '\t') out += '\\t';
		else if (c < 0x20 || c === 0x7f || c === 0x2028 || c === 0x2029) {
			out += `\\u${c.toString(16).padStart(4, '0')}`;
		} else out += ch;
	}
	return `${out}"`;
}

/** A number as a YAML scalar. No exponent form: YAML 1.1 reads `1e-7` as a string. */
function yamlNumber(n: number): string {
	if (!Number.isFinite(n)) return '0';
	const s = String(n);
	if (!/e/i.test(s)) return s;
	return n.toFixed(12).replace(/0+$/, '').replace(/\.$/, '');
}

function yamlValue(spec: OptionSpec, v: OptionValue): string | null {
	switch (spec.kind) {
		case 'entities': {
			const list = Array.isArray(v) ? (v as string[]) : [];
			return list.length === 0 ? '[]' : list.map((x) => `\n  - ${yamlString(String(x))}`).join('');
		}
		case 'places': {
			const rows = (Array.isArray(v) ? v : []) as PlaceRow[];
			if (rows.length === 0) return '[]';
			return rows
				.map((r) => `\n  - entity: ${yamlString(r.entity)}\n    place: ${yamlString(r.place)}`)
				.join('');
		}
		case 'int':
		case 'float':
			return typeof v === 'number' ? yamlNumber(v) : null;
		case 'bool':
			return v ? 'true' : 'false';
		default: {
			const text = typeof v === 'string' ? v : '';
			return spec.omitBlank && text.trim() === '' ? null : yamlString(text);
		}
	}
}

/** The options as YAML, in the key order of `config.yaml`, one trailing newline. */
export function optionsToYaml(o: Options): string {
	const lines: string[] = [];
	for (const spec of OPTION_SPECS) {
		const text = yamlValue(spec, o[spec.key] ?? null);
		if (text === null) continue; // a blank nullable number: the key is left out
		lines.push(`${spec.key}:${text.startsWith('\n') ? '' : ' '}${text}`);
	}
	return `${lines.join('\n')}\n`;
}

// ----------------------------------------------------------------------------------- reading

/** An entity id as Home Assistant writes it: a domain, a dot and an object id. */
export const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;

/** Suffix of the free text field that sits beside every entity dropdown or list. */
export const OTHER = '__other';
/** Prefix of the place label field of a safety sensor: `place:<entity id>`. */
export const PLACE = 'place:';

function dedupe(list: string[]): string[] {
	return [...new Set(list)];
}

/** `H:MM` or `HH:MM` as `HH:MM`, or null when it is not a time of day (`24:00` is allowed, as in the board). */
function cleanTime(v: string | undefined): string | null {
	const m = /^(\d{1,2}):(\d{2})$/.exec((v ?? '').trim());
	if (!m) return null;
	const h = Number(m[1]);
	const mi = Number(m[2]);
	if (!((h <= 23 && mi <= 59) || (h === 24 && mi === 0))) return null;
	return `${String(h).padStart(2, '0')}:${m[2]}`;
}

function cleanNumber(spec: OptionSpec, raw: string | undefined, base: OptionValue): number | null {
	const t = (raw ?? '').trim();
	if (t === '') return spec.nullable ? null : typeof base === 'number' ? base : null;
	let n = Number(t);
	if (!Number.isFinite(n)) return typeof base === 'number' ? base : null;
	if (spec.kind === 'int') n = Math.round(n);
	if (spec.min !== undefined) n = Math.max(spec.min, n);
	if (spec.max !== undefined) n = Math.min(spec.max, n);
	return n;
}

/**
 * Options from form fields (name and value pairs, in document order), so `new FormData(form)`
 * in the browser and `url.searchParams` on the server give the same answer. `base` is what the
 * add-on has now: a blank or invalid field falls back to it. Every field is expected to be in
 * the form, so an unchecked box or an empty list is "off" and "empty", not "unchanged".
 *
 * Entity fields: `<key>` is the dropdown (or the checked boxes) and `<key>__other` a typed id.
 * A typed id that is not a valid entity id is ignored. For a single entity the typed id wins.
 * Place fields are `place:<entity id>`; a base row whose entity has no field is kept.
 */
export function optionsFromPairs(pairs: Iterable<readonly [string, unknown]>, base: Options): Options {
	const vals = new Map<string, string[]>();
	for (const [k, v] of pairs) {
		if (typeof v !== 'string') continue;
		const list = vals.get(k);
		if (list) list.push(v);
		else vals.set(k, [v]);
	}
	const first = (k: string): string | undefined => vals.get(k)?.[0];
	const out: Options = {};
	for (const spec of OPTION_SPECS) {
		const k = spec.key;
		const b = base[k] ?? null;
		switch (spec.kind) {
			case 'entity': {
				const typed = (first(k + OTHER) ?? '').trim().toLowerCase();
				out[k] = ENTITY_ID.test(typed) ? typed : (first(k) ?? '').trim();
				break;
			}
			case 'entities': {
				const typed = (first(k + OTHER) ?? '')
					.split(/[\s,;]+/)
					.map((x) => x.trim().toLowerCase())
					.filter((x) => ENTITY_ID.test(x));
				const ticked = (vals.get(k) ?? []).map((x) => x.trim()).filter((x) => x !== '');
				out[k] = dedupe([...ticked, ...typed]);
				break;
			}
			case 'places':
				break; // after the loop: it needs the entity lists
			case 'time':
				out[k] = cleanTime(first(k)) ?? (typeof b === 'string' ? b : '');
				break;
			case 'int':
			case 'float':
				out[k] = cleanNumber(spec, first(k), b);
				break;
			case 'select': {
				const v = (first(k) ?? '').trim();
				out[k] = spec.choices?.includes(v) ? v : typeof b === 'string' ? b : (spec.choices?.[0] ?? '');
				break;
			}
			case 'bool':
				out[k] = vals.has(k);
				break;
			case 'text': {
				const v = (first(k) ?? '').trim();
				out[k] = v === '' && !spec.optional ? (typeof b === 'string' ? b : '') : v;
				break;
			}
		}
	}

	// Place labels: a row for each selected safety sensor whose field has text, in list order;
	// then the base rows for entities that have no field in this form.
	const selected = dedupe([
		...((out.leak_sensors as string[]) ?? []),
		...((out.co_sensors as string[]) ?? []),
		...((out.smoke_sensors as string[]) ?? [])
	]);
	const fields = new Set<string>();
	for (const k of vals.keys()) if (k.startsWith(PLACE)) fields.add(k.slice(PLACE.length));
	const rows: PlaceRow[] = [];
	for (const id of selected) {
		const list = vals.get(PLACE + id);
		const label = (list ? list[list.length - 1] : '').trim();
		if (label !== '') rows.push({ entity: id, place: label });
	}
	const baseRows = (Array.isArray(base.sensor_places) ? base.sensor_places : []) as PlaceRow[];
	for (const r of baseRows) {
		if (!fields.has(r.entity) && !rows.some((x) => x.entity === r.entity)) rows.push(r);
	}
	out.sensor_places = rows;
	return out;
}
