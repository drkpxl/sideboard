import { describe, expect, it } from 'vitest';
import type { Config, HaStates, Tiers } from '#lib/types.ts';
import { computeTiers, type TierEnv } from './index.ts';
import {
	ID,
	NIGHT_NOW,
	NOW,
	TZ,
	baselineStates,
	hours,
	minutes,
	setState,
	testConfig
} from './fixtures.ts';

/** The scenario runner: baseline, one change, compute. */
function run(
	change: (states: HaStates, config: Config) => void = () => {},
	opts: { now?: Date; env?: TierEnv } = {}
): Tiers {
	const now = opts.now ?? NOW;
	const states = baselineStates(now);
	const config = testConfig();
	change(states, config);
	return computeTiers(states, config, now, { tz: TZ, ...opts.env });
}

const kinds = (t: Tiers) => [...t.emergency, ...t.actNow].map((i) => i.kind);

describe('scenarios from scripts/expectations.json', () => {
	it('baseline: nothing in either tier', () => {
		const t = run();
		expect(t.emergency).toHaveLength(0);
		expect(t.actNow).toHaveLength(0);
	});

	it('leak-on', () => {
		const t = run((s) => setState(s, ID.leakGarage, 'on', NOW));
		expect(t.emergency).toHaveLength(1);
		expect(t.emergency[0]).toMatchObject({
			kind: 'leak',
			entity: ID.leakGarage,
			place: 'garage',
			id: `leak:${ID.leakGarage}`
		});
		expect(t.emergency[0].text).toContain('garage');
	});

	it('co-high', () => {
		const t = run((s) => setState(s, ID.co, '35', NOW, { ageMs: minutes(1) }));
		expect(t.emergency).toHaveLength(1);
		expect(t.emergency[0]).toMatchObject({ kind: 'co', entity: ID.co, place: 'upstairs' });
		expect(t.emergency[0].text).toContain('upstairs');
	});

	it('leak-entity-missing', () => {
		const t = run((s) => delete s[ID.leakGarage]);
		expect(t.emergency).toHaveLength(0);
		expect(t.actNow).toHaveLength(1);
		expect(t.actNow[0]).toMatchObject({ kind: 'sensor_missing', entity: ID.leakGarage });
	});

	it('leak-entity-unavailable', () => {
		const t = run((s) => setState(s, ID.leakGarage, 'unavailable', NOW));
		expect(t.emergency).toHaveLength(0);
		expect(t.actNow).toHaveLength(1);
		expect(t.actNow[0]).toMatchObject({ kind: 'sensor_unavailable', entity: ID.leakGarage });
	});

	it('co-unknown', () => {
		const t = run((s) => setState(s, ID.co, 'unknown', NOW));
		expect(t.emergency).toHaveLength(0);
		expect(t.actNow).toHaveLength(1);
		expect(t.actNow[0]).toMatchObject({ kind: 'sensor_unavailable', entity: ID.co });
	});

	it('co-silent: 30 hours, limit 6', () => {
		const t = run((s) => setState(s, ID.co, '0', NOW, { ageMs: hours(30) }));
		expect(t.emergency).toHaveLength(0);
		expect(t.actNow).toHaveLength(1);
		expect(t.actNow[0]).toMatchObject({ kind: 'sensor_silent', entity: ID.co });
	});

	it('leak-binary-quiet: 60 days of silence raises nothing', () => {
		const t = run((s) => {
			setState(s, ID.leakGarage, 'off', NOW, { ageMs: hours(24 * 60) });
			setState(s, ID.leakMeter, 'off', NOW, { ageMs: hours(24 * 60) });
		});
		expect(t.emergency).toHaveLength(0);
		expect(t.actNow).toHaveLength(0);
	});

	it('radon-high: 6.1 against 4', () => {
		const t = run((s) => setState(s, ID.radon, '6.1', NOW));
		expect(t.actNow.map((i) => i.kind)).toEqual(['radon']);
	});

	it('humidity-high: 72 against 60', () => {
		const t = run((s) => setState(s, ID.humidity, '72', NOW));
		expect(t.actNow.map((i) => i.kind)).toEqual(['humidity_high']);
	});

	it('house-cold: 49 against 55', () => {
		const t = run((s) => setState(s, ID.temp, '49', NOW));
		expect(t.actNow.map((i) => i.kind)).toEqual(['temp_low']);
	});

	it('aqi-bad: 160 against 125', () => {
		const t = run((s) => setState(s, ID.aqi, '160', NOW));
		expect(t.actNow.map((i) => i.kind)).toEqual(['aqi']);
	});

	it('door-open-night: 00:30 local', () => {
		const t = run((s) => setState(s, ID.frontDoor, 'on', NIGHT_NOW), { now: NIGHT_NOW });
		expect(t.actNow).toHaveLength(1);
		expect(t.actNow[0]).toMatchObject({ kind: 'door_open', entity: ID.frontDoor });
	});

	it('door-open-day: 13:00 local raises no door item', () => {
		const t = run((s) => setState(s, ID.frontDoor, 'on', NOW));
		expect(kinds(t)).not.toContain('door_open');
		expect(t.actNow).toHaveLength(0);
	});

	it('morning-screen: 07:00 local, no emergency', () => {
		const now = new Date('2026-03-11T13:00:00Z');
		const t = computeTiers(baselineStates(now), testConfig(), now, { tz: TZ });
		expect(t.emergency).toHaveLength(0);
	});

	it('evening-screen: 18:00 local, nothing raised at baseline', () => {
		const now = new Date('2026-03-12T00:00:00Z');
		const t = computeTiers(baselineStates(now), testConfig(), now, { tz: TZ });
		expect(t).toEqual({ emergency: [], actNow: [] });
	});
});
