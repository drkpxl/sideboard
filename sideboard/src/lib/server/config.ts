/**
 * Config loading (D3) and normalising.
 *
 * Sources, first one found wins:
 *  1. `/data/options.json` (add-on, flat snake_case, through `optionsToConfig`)
 *  2. the file named by `SIDEBOARD_CONFIG` (when set but unloadable: defaults, never step 3)
 *  3. `local.config.json` in the current directory or its parent
 *
 * With none of them the server still boots on defaults: a page must never be
 * empty, so a missing config is logged, not fatal.
 */

import fs from 'node:fs';
import path from 'node:path';
import { dayPartTime, optionsToConfig } from '#lib/server/options.ts';
import type {
	AddonOptions,
	Config,
	EditorMode,
	Entities,
	RawConfig,
	RawEntities,
	Screen,
	TimeFormat
} from '#lib/types.ts';

const ADDON_OPTIONS_PATH = '/data/options.json';
/** Ollama's cloud chat endpoint: the editor's default. */
export const DEFAULT_EDITOR_URL = 'https://ollama.com/api/chat';

/** The editor's settings with every default filled in, so a config without them (a test fixture) reads as `off`. */
export function editorSettings(c: Config = getConfig()): {
	mode: EditorMode;
	url: string;
	key: string;
	model: string;
	minutes: number;
	feeds: string[];
} {
	return {
		mode: c.editorMode ?? 'off',
		url: c.editorUrl ?? DEFAULT_EDITOR_URL,
		key: c.editorApiKey ?? '',
		model: c.editorModel ?? '',
		minutes: c.editorMinutes ?? 15,
		feeds: c.newsFeeds ?? []
	};
}
const SCREENS: Screen[] = ['morning', 'evening', 'night', 'ambient'];

const LIST_KEYS = ['leakSensors', 'coSensors', 'smokeSensors', 'doorSensors', 'garageDoors', 'marketEntities'] as const;
const SINGLE_KEYS = [
	'weather',
	'outdoorWeather',
	'sun',
	'indoorTemp',
	'indoorHumidity',
	'outdoorTemp',
	'outdoorHumidity',
	'outdoorWind',
	'outdoorAqi',
	'indoorAqi',
	'energyToday',
	'waterToday',
	'gasTotal',
	'familyCalendar',
	'binsSource',
	'nwsAlertEntity',
	'radonSensor',
	'birdnetSensor',
	'commuteSensor',
	'workdaySensor',
	'commutePresence'
] as const;

/** A finite number from `v`, else `fallback`. Numeric strings are accepted. */
function num(v: unknown, fallback: number): number {
	if (v === null || v === undefined || v === '') return fallback;
	const n = Number(v);
	return Number.isFinite(n) ? n : fallback;
}

/** A finite number from `v`, else null. */
function numOrNull(v: unknown): number | null {
	if (v === null || v === undefined || v === '') return null;
	const n = Number(v);
	return Number.isFinite(n) ? n : null;
}

function normalizeEntities(raw: RawEntities | undefined): Entities {
	const r: RawEntities = raw && typeof raw === 'object' ? raw : {};
	const out = {} as Record<string, unknown>;
	for (const k of SINGLE_KEYS) {
		const v = r[k];
		out[k] = typeof v === 'string' && v !== '' ? v : null;
	}
	for (const k of LIST_KEYS) {
		const v = r[k];
		out[k] = Array.isArray(v)
			? v.filter((x): x is string => typeof x === 'string' && x !== '')
			: [];
	}
	return out as unknown as Entities;
}

/**
 * Normalise a raw config to the one internal shape. Pure: it does not touch
 * the filesystem or the input. Every optional key is safe to omit, so a 1.1.0
 * config boots with the new v2 keys at their defaults.
 */
export function normalizeConfig(raw: RawConfig): Config {
	const c: RawConfig = raw && typeof raw === 'object' ? raw : {};
	const dp = c.dayparts && typeof c.dayparts === 'object' ? c.dayparts : {};
	const dayShows = SCREENS.includes(dp.dayShows as Screen) ? (dp.dayShows as Screen) : 'ambient';
	const places: Record<string, string> = {};
	if (c.places && typeof c.places === 'object') {
		for (const [k, v] of Object.entries(c.places)) {
			if (typeof v === 'string' && v.trim() !== '') places[k] = v.trim();
		}
	}
	const tf = String(c.timeFormat ?? 'auto');
	const nws = c.nws && typeof c.nws === 'object' ? c.nws : {};
	const maxAlerts = num(c.maxAlerts, 3);
	return {
		port: num(c.port, 8090),
		haUrl: typeof c.haUrl === 'string' && c.haUrl !== '' ? c.haUrl : null,
		entities: normalizeEntities(c.entities),
		places,
		dayparts: {
			morningStart: dayPartTime(dp.morningStart, '05:30'),
			morningEnd: dayPartTime(dp.morningEnd, '09:30'),
			eveningStart: dayPartTime(dp.eveningStart, '16:30'),
			eveningEnd: dayPartTime(dp.eveningEnd, '22:30'),
			dayShows
		},
		prepBufferMin: num(c.prepBufferMin, 15),
		aqiAlertThreshold: num(c.aqiAlertThreshold, 125),
		coAlertPpm: num(c.coAlertPpm, 9),
		radonAlertPciL: num(c.radonAlertPciL, 4),
		indoorHumidityHigh: numOrNull(c.indoorHumidityHigh),
		indoorTempLow: numOrNull(c.indoorTempLow),
		sensorSilentHours: numOrNull(c.sensorSilentHours),
		// 1.x read 0 as 3: below one line nothing would show.
		maxAlerts: maxAlerts >= 1 ? maxAlerts : 3,
		birdMaxAgeHours: num(c.birdMaxAgeHours, 12),
		rainProbThreshold: num(c.rainProbThreshold, 40),
		gasThermsPerFt3: num(c.gasThermsPerFt3, 0.01037),
		uiScale: Math.min(1.4, Math.max(0.6, num(c.uiScale, 1))),
		language:
			typeof c.language === 'string' && c.language.trim() !== '' ? c.language.trim() : null,
		timeFormat: (tf === '12' || tf === '24' ? tf : 'auto') as TimeFormat,
		// 1.x read a JSON config without `nws` as "disabled" (`CONFIG.nws?.enabled`): kept.
		nws: {
			enabled: nws.enabled ?? false,
			userAgent: nws.userAgent ?? 'day-board-addon'
		},
		setupPage: c.setupPage !== false,
		editorMode: (['shadow', 'live'] as const).find((m) => m === String(c.editorMode ?? '').trim().toLowerCase()) ?? 'off',
		editorUrl:
			typeof c.editorUrl === 'string' && c.editorUrl.trim() !== '' ? c.editorUrl.trim() : DEFAULT_EDITOR_URL,
		editorApiKey: typeof c.editorApiKey === 'string' ? c.editorApiKey.trim() : '',
		editorModel: typeof c.editorModel === 'string' ? c.editorModel.trim() : '',
		editorMinutes: Math.round(Math.min(120, Math.max(5, num(c.editorMinutes, 15)))),
		newsFeeds: Array.isArray(c.newsFeeds)
			? [...new Set(c.newsFeeds.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()))]
			: []
	};
}

export interface ConfigSources {
	/** Add-on options file. Default `/data/options.json`. */
	optionsPath?: string;
	/** File named by `SIDEBOARD_CONFIG`. Default: read from the environment. */
	configPath?: string | null;
	/** Directories searched for `local.config.json`. Default: cwd and its parent. */
	searchDirs?: string[];
}

function readJson(file: string): unknown {
	return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * Load from the sources above. Exported with a `sources` seam so tests can
 * point it at temporary files. A source that exists but cannot be parsed is
 * logged and skipped, so one bad file never stops the board from serving.
 */
export function loadConfigFrom(sources: ConfigSources = {}): Config {
	const optionsPath = sources.optionsPath ?? ADDON_OPTIONS_PATH;
	const configPath =
		sources.configPath !== undefined ? sources.configPath : process.env.SIDEBOARD_CONFIG || null;
	const cwd = process.cwd();
	const dirs = sources.searchDirs ?? [cwd, path.join(cwd, '..')];

	if (fs.existsSync(optionsPath)) {
		try {
			return normalizeConfig(optionsToConfig(readJson(optionsPath) as AddonOptions));
		} catch (err) {
			console.error(`Could not read ${optionsPath}: ${(err as Error).message}`);
		}
	}
	if (configPath) {
		try {
			return normalizeConfig(readJson(configPath) as RawConfig);
		} catch (err) {
			// A named file that cannot be loaded must not fall through to `local.config.json`:
			// on a developer machine that file points at the real Home Assistant.
			console.error(
				`SIDEBOARD_CONFIG ${configPath} could not be loaded (${(err as Error).message}): booting on defaults, local.config.json is not used`
			);
			return normalizeConfig({});
		}
	}
	for (const dir of dirs) {
		const p = path.join(dir, 'local.config.json');
		if (!fs.existsSync(p)) continue;
		try {
			return normalizeConfig(readJson(p) as RawConfig);
		} catch (err) {
			console.error(`Could not read ${p}: ${(err as Error).message}`);
		}
	}
	console.error(
		'No /data/options.json (add-on), no SIDEBOARD_CONFIG and no local.config.json (dev) found: using defaults'
	);
	return normalizeConfig({});
}

let current: Config | null = null;

/** Read the config sources now and make the result the current config. */
export function loadConfig(): Config {
	current = loadConfigFrom();
	return current;
}

/** The current config, loading it on first use. */
export function getConfig(): Config {
	return current ?? loadConfig();
}

/** Replace the current config (tests). */
export function setConfig(c: Config): void {
	current = c;
}
