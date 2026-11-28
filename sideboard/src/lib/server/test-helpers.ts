/**
 * Helpers for the unit tests (not imported by the app). Synthetic data only:
 * entity ids come from `test/fixtures/config.json`, names are invented.
 */

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setConfig, normalizeConfig } from '#lib/server/config.ts';
import { resetHa } from '#lib/server/ha.ts';
import { resetLocale, resolveLocale } from '#lib/server/i18n.ts';
import {
	S,
	resetState,
	setMetaForTest,
	type CalEvent,
	type ForecastEntry
} from '#lib/server/state.ts';
import { resetViewmodel } from '#lib/server/viewmodel.ts';
import type { Config, HaState, RawConfig } from '#lib/types.ts';

export function fixtureConfig(): RawConfig {
	return JSON.parse(
		fs.readFileSync(fileURLToPath(new URL('../../../test/fixtures/config.json', import.meta.url)), 'utf8')
	) as RawConfig;
}

export interface SetupOptions {
	/** Shallow overrides on top of the fixture config. `entities` and `dayparts` are merged one level. */
	config?: RawConfig;
	/** Frozen clock, ISO instant. */
	now?: string;
	tz?: string;
	metric?: boolean;
	windUnit?: string;
	/** HA language for `resolveLocale`. */
	haLanguage?: string | null;
	/** Pretend a token and URL exist (default true), so the board is not "Home Assistant not configured". */
	haConfigured?: boolean;
}

/** Reset every module's state, load the fixture config (plus overrides) and freeze the clock. */
export function setup(opts: SetupOptions = {}): Config {
	const base = fixtureConfig();
	const raw: RawConfig = {
		...base,
		...opts.config,
		entities: { ...base.entities, ...opts.config?.entities },
		dayparts: { ...base.dayparts, ...opts.config?.dayparts }
	};
	const cfg = normalizeConfig(raw);
	setConfig(cfg);
	resetState();
	resetLocale();
	resetViewmodel();
	setMetaForTest({
		tz: opts.tz ?? 'America/Denver',
		isMetric: opts.metric ?? false,
		windUnit: opts.windUnit ?? 'mph',
		tempUnit: opts.metric ? '°C' : '°F'
	});
	resolveLocale(opts.haLanguage ?? null);
	// Whatever the developer's shell exports, a unit test must never reach a real Home Assistant.
	for (const name of ['SUPERVISOR_TOKEN', 'HASSIO_TOKEN', 'APP_TOKEN']) delete process.env[name];
	if (opts.haConfigured === false) {
		delete process.env.HA_LL_ACCESS_TOKEN;
		delete process.env.HA_URL;
	} else {
		process.env.HA_LL_ACCESS_TOKEN = 'test-token';
		process.env.HA_URL = 'http://127.0.0.1:9';
	}
	resetHa();
	if (opts.now) process.env.SIDEBOARD_NOW = opts.now;
	else delete process.env.SIDEBOARD_NOW;
	return cfg;
}

/** Undo the frozen clock. Call from `afterEach`. */
export function teardown(): void {
	delete process.env.SIDEBOARD_NOW;
	delete process.env.HA_LL_ACCESS_TOKEN;
	delete process.env.HA_URL;
	resetHa();
}

/** A complete `HaState` with synthetic timestamps. */
export function haState(
	entity_id: string,
	state: string,
	attributes: Record<string, unknown> = {},
	times: { last_changed?: string; last_updated?: string; last_reported?: string } = {}
): HaState {
	const stamp = '2026-03-11T12:00:00+00:00';
	return {
		entity_id,
		state,
		attributes,
		last_changed: times.last_changed ?? stamp,
		last_updated: times.last_updated ?? stamp,
		last_reported: times.last_reported ?? stamp
	};
}

/** Put entities into the state map. */
export function putStates(...states: HaState[]): void {
	for (const s of states) S.entities[s.entity_id] = s;
}

/** A normalised calendar event. `iso` is an instant for timed events or a date for all-day ones. */
export function calEvent(summary: string, iso: string, allDay = false): CalEvent {
	return {
		summary,
		startISO: iso,
		allDay,
		start: allDay ? new Date(`${iso}T00:00:00-06:00`) : new Date(iso)
	};
}

export function forecast(
	datetime: string,
	fields: Omit<ForecastEntry, 'datetime'> = {}
): ForecastEntry {
	return { datetime, ...fields };
}
