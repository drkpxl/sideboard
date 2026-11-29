/**
 * The /setup page's model (read-only): which Home Assistant entities fit each add-on option,
 * what is configured now and whether it is alive, the inverse of `optionsToConfig`, and the
 * rows the page paints. Everything here is a pure function of its inputs, so the tests feed it
 * synthetic states. It never calls Home Assistant and never writes anything.
 *
 * The YAML writer and the form reader live in `routes/setup/yaml.ts` (the browser runs them
 * too) and are re-exported from here.
 */

import {
	ENTITY_ID,
	OPTION_SPECS,
	OTHER,
	PLACE,
	optionsFromPairs,
	optionsToYaml,
	yamlString,
	type OptionSpec,
	type Options,
	type PlaceRow
} from '../../routes/setup/yaml.ts';
import type { GroupId, Words } from '../../routes/setup/words.ts';
import type { Config, HaState, HaStates } from '#lib/types.ts';
import { DEFAULT_EDITOR_URL, editorSettings } from '#lib/server/config.ts';

export { ENTITY_ID, OPTION_SPECS, OTHER, PLACE, optionsFromPairs, optionsToYaml, yamlString };
export type { Options, PlaceRow };

// ------------------------------------------------------------------------------- fit rules

/**
 * One way an entity can fit an option: its domain, and every other condition named here.
 * `classes` are `device_class` values, `units` are `unit_of_measurement` values (compared
 * lower case), `flag` is a fact the catalog recorded from an attribute.
 */
export interface Clause {
	/** A domain, or `*` for any. */
	domain: string;
	classes?: readonly string[];
	units?: readonly string[];
	flag?: 'alerts' | 'commonName' | 'headlines';
}

const MINUTES = ['min', 'mins', 'minute', 'minutes'];

/**
 * THE fit table: for each entity option, the clauses that make an entity a candidate (any one
 * clause is enough). Each was checked against how the app reads the entity. Where the app
 * differs from the brief's list:
 *  - bins_source: also `todo`, because `pollBins` reads a to-do list as well as a calendar.
 *  - nws_alert_entity: a `sensor` that carries an `Alerts` list, because `activeNwsAlerts`
 *    reads `attributes.Alerts` and nothing else.
 *  - birdnet_sensor: a `sensor` with a `CommonName` attribute, because `bird()` needs it.
 *  - commute_sensor: minutes only. The app prints the state as minutes, so a duration sensor
 *    in hours or seconds would show a wrong number, and is not offered.
 *  - garage_doors: a `cover` of class garage, gate or door. The app reads any cover (open
 *    unless `closed`), and a gate or a door is a fair thing to watch.
 *  - outdoor_wind_entity: `sensor` of class `wind_speed` (the app reads the number and takes
 *    its unit from the sensor).
 *  - indoor and outdoor humidity: `sensor` of class `humidity`.
 */
export const FIT: Readonly<Record<string, readonly Clause[]>> = {
	weather_entity: [{ domain: 'weather' }],
	outdoor_weather_entity: [{ domain: 'weather' }],
	indoor_temp_entity: [{ domain: 'sensor', classes: ['temperature'] }],
	indoor_humidity_entity: [{ domain: 'sensor', classes: ['humidity'] }],
	outdoor_temp_entity: [{ domain: 'sensor', classes: ['temperature'] }],
	outdoor_humidity_entity: [{ domain: 'sensor', classes: ['humidity'] }],
	outdoor_wind_entity: [{ domain: 'sensor', classes: ['wind_speed'] }],
	outdoor_aqi_entity: [{ domain: 'sensor', classes: ['aqi'] }],
	indoor_aqi_entity: [{ domain: 'sensor', classes: ['aqi'] }],
	energy_today_entity: [{ domain: 'sensor', classes: ['energy'] }],
	water_today_entity: [{ domain: 'sensor', classes: ['water'] }],
	gas_total_entity: [{ domain: 'sensor', classes: ['gas'] }],
	family_calendar: [{ domain: 'calendar' }],
	bins_source: [{ domain: 'calendar' }, { domain: 'todo' }],
	nws_alert_entity: [{ domain: 'sensor', flag: 'alerts' }],
	leak_sensors: [{ domain: 'binary_sensor', classes: ['moisture'] }],
	co_sensors: [
		{ domain: 'sensor', classes: ['carbon_monoxide'] },
		{ domain: 'binary_sensor', classes: ['carbon_monoxide'] }
	],
	smoke_sensors: [{ domain: 'binary_sensor', classes: ['smoke'] }],
	radon_sensor: [{ domain: 'sensor', units: ['pci/l', 'bq/m\u00b3', 'bq/m3'] }],
	door_sensors: [
		{ domain: 'binary_sensor', classes: ['door', 'opening', 'garage_door', 'window'] }
	],
	garage_doors: [{ domain: 'cover', classes: ['garage', 'gate', 'door'] }],
	birdnet_sensor: [{ domain: 'sensor', flag: 'commonName' }],
	commute_sensor: [{ domain: 'sensor', units: MINUTES }],
	workday_sensor: [{ domain: 'binary_sensor' }],
	commute_presence: [{ domain: 'person' }, { domain: 'device_tracker' }],
	market_entities: [{ domain: 'sensor', units: ['usd'] }],
	// Headlines: any entity whose attributes carry a string `title` or a list `titles`.
	news_feeds: [{ domain: '*', flag: 'headlines' }]
};

/**
 * What the catalog keeps of an entity: the five things the page may show or match on, and
 * nothing else. `flags` are facts read from an attribute (never shown).
 */
export interface CatalogEntry {
	id: string;
	name: string;
	state: string;
	unit: string;
	deviceClass: string;
	flags: string[];
}

function attrString(a: Record<string, unknown> | undefined, k: string): string {
	const v = a?.[k];
	return typeof v === 'string' ? v.trim() : '';
}

/** The slim record of an entity, whatever it is. */
export function catalogEntryOf(e: HaState): CatalogEntry {
	const a = e.attributes && typeof e.attributes === 'object' ? e.attributes : {};
	const flags: string[] = [];
	if (Array.isArray(a.Alerts)) flags.push('alerts');
	if (typeof a.CommonName === 'string') flags.push('commonName');
	// A feed: a non-empty string `title` (a feedreader event) or a list `titles` with a string in it.
	if (
		(typeof a.title === 'string' && a.title.trim() !== '') ||
		(Array.isArray(a.titles) && a.titles.some((t) => typeof t === 'string' && t.trim() !== ''))
	) {
		flags.push('headlines');
	}
	return {
		id: e.entity_id,
		name: attrString(a, 'friendly_name') || e.entity_id,
		state: typeof e.state === 'string' ? e.state : String(e.state ?? ''),
		unit: attrString(a, 'unit_of_measurement'),
		deviceClass: attrString(a, 'device_class'),
		flags
	};
}

const domainOf = (id: string): string => id.slice(0, Math.max(0, id.indexOf('.')));

function clauseFits(c: Clause, e: CatalogEntry): boolean {
	if (c.domain !== '*' && domainOf(e.id) !== c.domain) return false;
	if (c.classes && !c.classes.includes(e.deviceClass)) return false;
	if (c.units && !c.units.includes(e.unit.toLowerCase())) return false;
	if (c.flag && !e.flags.includes(c.flag)) return false;
	return true;
}

/** Whether an entity is a candidate for an option. */
export function fits(key: string, e: CatalogEntry): boolean {
	return (FIT[key] ?? []).some((c) => clauseFits(c, e));
}

/**
 * The slim record to keep for an entity, or null when it fits no option at all. The states
 * poller calls this, so an entity no rule selects is never held for this page.
 */
export function toCatalogEntry(e: HaState): CatalogEntry | null {
	if (!e || typeof e.entity_id !== 'string') return null;
	const slim = catalogEntryOf(e);
	return Object.keys(FIT).some((k) => fits(k, slim)) ? slim : null;
}

// ------------------------------------------------------- the inverse of optionsToConfig

/** `H:MM` as `HH:MM` (the schema wants two digits). Anything else is returned unchanged. */
function padTime(v: string): string {
	return /^\d:\d{2}$/.test(v) ? `0${v}` : v;
}

/**
 * The add-on options that give this config: the inverse of `optionsToConfig` followed by
 * `normalizeConfig`. A blank nullable number is `null` (its key is left out of the YAML).
 * `port` is not an option and `setup_page` is deliberately left out: this page cannot be seen
 * while it is false, and the key may not be in `config.yaml` yet.
 */
export function configToOptions(c: Config): Options {
	const e = c.entities;
	const editor = editorSettings(c);
	return {
		weather_entity: e.weather ?? '',
		outdoor_weather_entity: e.outdoorWeather ?? '',
		indoor_temp_entity: e.indoorTemp ?? '',
		indoor_humidity_entity: e.indoorHumidity ?? '',
		outdoor_temp_entity: e.outdoorTemp ?? '',
		outdoor_humidity_entity: e.outdoorHumidity ?? '',
		outdoor_wind_entity: e.outdoorWind ?? '',
		outdoor_aqi_entity: e.outdoorAqi ?? '',
		indoor_aqi_entity: e.indoorAqi ?? '',
		energy_today_entity: e.energyToday ?? '',
		water_today_entity: e.waterToday ?? '',
		gas_total_entity: e.gasTotal ?? '',
		family_calendar: e.familyCalendar ?? '',
		bins_source: e.binsSource ?? '',
		nws_alert_entity: e.nwsAlertEntity ?? '',
		leak_sensors: [...e.leakSensors],
		co_sensors: [...e.coSensors],
		smoke_sensors: [...e.smokeSensors],
		sensor_places: Object.entries(c.places).map(([entity, place]) => ({ entity, place })),
		radon_sensor: e.radonSensor ?? '',
		door_sensors: [...e.doorSensors],
		garage_doors: [...e.garageDoors],
		birdnet_sensor: e.birdnetSensor ?? '',
		commute_sensor: e.commuteSensor ?? '',
		workday_sensor: e.workdaySensor ?? '',
		commute_presence: e.commutePresence ?? '',
		market_entities: [...e.marketEntities],
		morning_start: padTime(c.dayparts.morningStart),
		morning_end: padTime(c.dayparts.morningEnd),
		evening_start: padTime(c.dayparts.eveningStart),
		evening_end: padTime(c.dayparts.eveningEnd),
		day_shows: c.dayparts.dayShows,
		prep_buffer_min: c.prepBufferMin,
		aqi_alert_threshold: c.aqiAlertThreshold,
		co_alert_ppm: c.coAlertPpm,
		radon_alert_pci_l: c.radonAlertPciL,
		indoor_humidity_high: c.indoorHumidityHigh,
		indoor_temp_low: c.indoorTempLow,
		sensor_silent_hours: c.sensorSilentHours,
		max_alerts: c.maxAlerts,
		bird_max_age_hours: c.birdMaxAgeHours,
		rain_prob_threshold: c.rainProbThreshold,
		gas_therms_per_ft3: c.gasThermsPerFt3,
		ui_scale: c.uiScale,
		language: c.language ?? '',
		time_format: c.timeFormat,
		nws_alerts: c.nws.enabled,
		nws_user_agent: c.nws.userAgent,
		editor_mode: editor.mode,
		// Blank when it is Ollama's cloud, the default, so the YAML leaves the key out.
		editor_url: editor.url === DEFAULT_EDITOR_URL ? '' : editor.url,
		editor_model: editor.model,
		editor_minutes: editor.minutes,
		news_feeds: [...editor.feeds]
	};
}

// ----------------------------------------------------------------------------- the model

export type Problem = 'missing' | 'unavailable' | 'unknown';

export interface NowItem {
	id: string;
	name: string;
	/** State with its unit, or a word when it is not known. */
	state: string;
	problem: Problem | null;
	problemText: string;
}

export interface ChoiceModel {
	id: string;
	label: string;
	problem: Problem | null;
	/** Selected (single) or ticked (list). */
	selected: boolean;
	/** The place label for a safety sensor, or null when this option has no place fields. */
	place: string | null;
}

export interface EntityRowModel {
	key: string;
	name: string;
	help: string;
	multi: boolean;
	/** The label of the empty choice of a single dropdown, or null when there is none. */
	noneLabel: string | null;
	now: NowItem[];
	choices: ChoiceModel[];
}

export interface GroupModel {
	id: GroupId;
	title: string;
	rows: EntityRowModel[];
}

export interface SettingModel {
	key: string;
	name: string;
	help: string;
	kind: 'time' | 'int' | 'float' | 'select' | 'bool' | 'text';
	value: string;
	checked: boolean;
	/** `time`, `number` or `text`. */
	inputType: 'time' | 'number' | 'text';
	min: number | null;
	max: number | null;
	step: string;
	range: string | null;
	blankHint: string | null;
	choices: { value: string; label: string }[];
}

export interface SetupModel {
	lang: 'en' | 'es';
	/** Fixed words the page prints and the browser code uses. */
	t: Omit<Words, 'groups' | 'choices' | 'options'>;
	note: 'waiting' | 'offline' | null;
	problems: number;
	groups: GroupModel[];
	settings: SettingModel[];
	yaml: string;
	/** What the add-on has now: the fallback for a blank or invalid field. */
	base: Options;
}

export const GROUPS: readonly { id: GroupId; keys: readonly string[] }[] = [
	{
		id: 'weather',
		keys: [
			'weather_entity',
			'outdoor_weather_entity',
			'outdoor_temp_entity',
			'outdoor_humidity_entity',
			'outdoor_wind_entity',
			'nws_alert_entity',
			'birdnet_sensor'
		]
	},
	{ id: 'indoors', keys: ['indoor_temp_entity', 'indoor_humidity_entity'] },
	{ id: 'air', keys: ['outdoor_aqi_entity', 'indoor_aqi_entity', 'radon_sensor'] },
	{ id: 'energy', keys: ['energy_today_entity', 'water_today_entity', 'gas_total_entity'] },
	{ id: 'calendars', keys: ['family_calendar', 'bins_source'] },
	{ id: 'safety', keys: ['leak_sensors', 'co_sensors', 'smoke_sensors'] },
	{ id: 'doors', keys: ['door_sensors', 'garage_doors'] },
	{ id: 'commute', keys: ['commute_sensor', 'workday_sensor', 'commute_presence'] },
	{ id: 'markets', keys: ['market_entities'] },
	{ id: 'news', keys: ['news_feeds'] }
];

/** The options whose checkboxes carry a place field. */
const PLACE_KEYS: readonly string[] = ['leak_sensors', 'co_sensors', 'smoke_sensors'];

export interface BuildInput {
	/** The loaded config: what is configured now. */
	config: Config;
	/** Slim records of the entities that fit some option, from the last states poll. */
	catalog: readonly CatalogEntry[];
	/** The states of the configured entities, in full (the app tracks those). */
	states: HaStates;
	/** True once Home Assistant has answered at least once. */
	known: boolean;
	/** True while Home Assistant is not answering. */
	offline: boolean;
	words: Words;
	lang: 'en' | 'es';
	/** Options chosen in the form (a reload with fields). Absent: the page shows the current config. */
	chosen?: Options | null;
}

interface Info {
	name: string;
	state: string;
	unit: string;
}

const strList = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : []);

function problemOf(state: string): Problem | null {
	if (state === 'unavailable') return 'unavailable';
	if (state === 'unknown' || state === '') return 'unknown';
	return null;
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export function buildSetupModel(input: BuildInput): SetupModel {
	const { config, catalog, states, known, words: w } = input;
	const base = configToOptions(config);
	const options = input.chosen ?? base;

	const byId = new Map<string, CatalogEntry>();
	for (const e of catalog) byId.set(e.id, e);

	// An id can only be called "not found" when the page would have seen it: the app tracks every
	// configured entity except the two calendars (those are polled, not state-tracked), and the
	// catalog holds every entity of a domain some rule uses. An id that was only typed into the
	// form, or a calendar option set to a domain nobody keeps, is not judged.
	const configured = new Set<string>();
	for (const spec of OPTION_SPECS) {
		if (spec.key === 'family_calendar' || spec.key === 'bins_source') continue;
		if (spec.kind === 'entity' && typeof base[spec.key] === 'string' && base[spec.key] !== '') {
			configured.add(base[spec.key] as string);
		}
		if (spec.kind === 'entities') for (const id of strList(base[spec.key])) configured.add(id);
	}
	const kept = new Set(Object.values(FIT).flatMap((cs) => cs.map((c) => c.domain)));
	const canJudge = (id: string): boolean =>
		configured.has(id) ||
		((id === base.family_calendar || id === base.bins_source) && kept.has(domainOf(id)));

	const lookup = (id: string): Info | null => {
		const full = states[id];
		if (full) {
			const c = catalogEntryOf(full);
			return { name: c.name, state: c.state, unit: c.unit };
		}
		const c = byId.get(id);
		return c ? { name: c.name, state: c.state, unit: c.unit } : null;
	};

	const problemFor = (id: string, info: Info | null): Problem | null => {
		if (!info) return known && canJudge(id) ? 'missing' : null;
		return problemOf(info.state);
	};
	const problemText = (p: Problem): string =>
		p === 'missing' ? w.missing : p === 'unavailable' ? w.unavailable : w.unknown;
	const stateText = (id: string, info: Info | null, p: Problem | null): string => {
		if (p) return problemText(p);
		if (!info) return w.notChecked;
		return info.unit ? `${info.state} ${info.unit}` : info.state;
	};
	const nameOf = (id: string, info: Info | null): string => info?.name || id;

	let problems = 0;

	const rowFor = (key: string): EntityRowModel => {
		const spec = OPTION_SPECS.find((s) => s.key === key) as OptionSpec;
		const multi = spec.kind === 'entities';
		const text = w.options[key] ?? { name: key, help: '' };
		const nowIds = multi
			? strList(base[key])
			: base[key]
				? [base[key] as string]
				: [];
		const chosenIds = multi
			? strList(options[key])
			: options[key]
				? [options[key] as string]
				: [];

		const now: NowItem[] = nowIds.map((id) => {
			const info = lookup(id);
			const p = problemFor(id, info);
			if (p) problems += 1;
			return {
				id,
				name: nameOf(id, info),
				state: stateText(id, info, p),
				problem: p,
				problemText: p ? problemText(p) : ''
			};
		});

		// Candidates by the fit table, plus every id configured now or chosen in the form.
		const ids = new Set<string>();
		for (const e of catalog) if (fits(key, e)) ids.add(e.id);
		for (const id of [...nowIds, ...chosenIds]) ids.add(id);

		const places = new Map<string, string>();
		for (const r of (Array.isArray(options.sensor_places) ? options.sensor_places : []) as PlaceRow[]) {
			places.set(r.entity, r.place);
		}
		const picked = new Set(chosenIds);
		const choices: ChoiceModel[] = [...ids].map((id) => {
			const info = lookup(id);
			const p = problemFor(id, info);
			const name = nameOf(id, info);
			const head = name === id ? id : `${name} (${id})`;
			return {
				id,
				label: p ? `\u26a0 ${head}: ${problemText(p)}` : `${head}: ${stateText(id, info, p)}`,
				problem: p,
				selected: picked.has(id),
				place: PLACE_KEYS.includes(key) ? (places.get(id) ?? '') : null
			};
		});
		const nameKey = (c: ChoiceModel): string => {
			const info = lookup(c.id);
			return nameOf(c.id, info);
		};
		choices.sort(
			(a, b) =>
				Number(a.problem !== null) - Number(b.problem !== null) ||
				collator.compare(nameKey(a), nameKey(b)) ||
				collator.compare(a.id, b.id)
		);

		let noneLabel: string | null = null;
		if (!multi) noneLabel = spec.optional ? w.none : chosenIds.length === 0 ? w.chooseOne : null;
		return { key, name: text.name, help: text.help, multi, noneLabel, now, choices };
	};

	const groups: GroupModel[] = GROUPS.map((g) => ({
		id: g.id,
		title: w.groups[g.id],
		rows: g.keys.map(rowFor)
	}));

	const settings: SettingModel[] = [];
	for (const spec of OPTION_SPECS) {
		if (spec.kind === 'entity' || spec.kind === 'entities' || spec.kind === 'places') continue;
		const text = w.options[spec.key] ?? { name: spec.key, help: '' };
		const v = options[spec.key];
		const value = v === null || v === undefined ? '' : String(v);
		const hasRange = spec.min !== undefined && spec.max !== undefined;
		settings.push({
			key: spec.key,
			name: text.name,
			help: text.help,
			kind: spec.kind as SettingModel['kind'],
			value,
			checked: v === true,
			inputType:
				spec.kind === 'time'
					? value === '24:00'
						? 'text'
						: 'time'
					: spec.kind === 'int' || spec.kind === 'float'
						? 'number'
						: 'text',
			min: spec.min ?? null,
			max: spec.max ?? null,
			step: spec.kind === 'int' ? '1' : spec.key === 'ui_scale' ? '0.05' : 'any',
			range: hasRange
				? w.rangeText.replace('{min}', String(spec.min)).replace('{max}', String(spec.max))
				: null,
			blankHint: spec.nullable ? w.blankOff : null,
			choices: (spec.choices ?? []).map((c) => ({ value: c, label: w.choices[c] ?? c }))
		});
	}

	const { groups: _g, choices: _c, options: _o, ...t } = w;
	return {
		lang: input.lang,
		t,
		note: !known ? 'waiting' : input.offline ? 'offline' : null,
		problems,
		groups,
		settings,
		yaml: optionsToYaml(options),
		base
	};
}
