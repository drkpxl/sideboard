import { describe, expect, it } from 'vitest';
import type { Config, HaStates, Tiers } from '#lib/types.ts';
import { computeTiers, type TierEnv } from './index.ts';
import {
	ID,
	NIGHT_NOW,
	NOW,
	TZ,
	baselineStates,
	deepFreeze,
	hours,
	legacyConfig,
	minutes,
	mk,
	setState,
	testConfig
} from './fixtures.ts';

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

describe('emergency tier', () => {
	it('leak text and ids, with and without a place label', () => {
		const t = run((s, c) => {
			setState(s, ID.leakGarage, 'on', NOW);
			setState(s, ID.leakMeter, 'on', NOW, { attributes: { friendly_name: 'Meter Meter Sensor' } });
			delete c.places[ID.leakMeter];
		});
		expect(t.emergency).toEqual([
			{
				id: `leak:${ID.leakGarage}`,
				kind: 'leak',
				text: 'Leak detected: garage',
				entity: ID.leakGarage,
				place: 'garage'
			},
			// No label: cleaned friendly name, and no place key at all.
			{
				id: `leak:${ID.leakMeter}`,
				kind: 'leak',
				text: 'Leak detected: Meter Sensor',
				entity: ID.leakMeter
			}
		]);
		expect('place' in t.emergency[1]).toBe(false);
	});

	it('no label and no friendly name falls back to the entity id', () => {
		const t = run((s, c) => {
			s[ID.leakGarage] = { ...mk(ID.leakGarage, 'on', NOW), attributes: {} };
			delete c.places[ID.leakGarage];
		});
		expect(t.emergency[0].text).toBe(`Leak detected: ${ID.leakGarage}`);
	});

	it('smoke', () => {
		const sid = 'binary_sensor.test_smoke_hall';
		const t = run((s, c) => {
			c.entities.smokeSensors = [sid];
			c.places[sid] = 'hallway';
			s[sid] = mk(sid, 'on', NOW);
		});
		expect(t.emergency).toEqual([
			{ id: `smoke:${sid}`, kind: 'smoke', text: 'Smoke detected: hallway', entity: sid, place: 'hallway' }
		]);
	});

	it('numeric CO gives the reading, and the id does not move when the reading drifts', () => {
		const a = run((s) => setState(s, ID.co, '35', NOW));
		const b = run((s) => setState(s, ID.co, '48', NOW));
		expect(a.emergency[0].text).toBe('Carbon monoxide: upstairs, 35 ppm');
		expect(b.emergency[0].text).toBe('Carbon monoxide: upstairs, 48 ppm');
		expect(a.emergency[0].id).toBe(`co:${ID.co}`);
		expect(b.emergency[0].id).toBe(a.emergency[0].id);
	});

	it('binary CO sensor: on is the emergency, no ppm in the text', () => {
		const bid = 'binary_sensor.test_co_basement';
		const t = run((s, c) => {
			c.entities.coSensors = [bid];
			c.places[bid] = 'basement';
			s[bid] = mk(bid, 'on', NOW);
		});
		expect(t.emergency).toEqual([
			{ id: `co:${bid}`, kind: 'co', text: 'Carbon monoxide: basement', entity: bid, place: 'basement' }
		]);
		const off = run((s, c) => {
			c.entities.coSensors = [bid];
			s[bid] = mk(bid, 'off', NOW);
		});
		expect(off.emergency).toEqual([]);
	});

	it('binary CO sensor quiet for days raises nothing', () => {
		const bid = 'binary_sensor.test_co_basement';
		const t = run((s, c) => {
			c.entities.coSensors = [bid];
			s[bid] = mk(bid, 'off', NOW, {}, hours(24 * 60));
		});
		expect(t).toEqual({ emergency: [], actNow: [] });
	});

	it('orders co, then smoke, then leak, each in config order', () => {
		const sid = 'binary_sensor.test_smoke_hall';
		const t = run((s, c) => {
			c.entities.smokeSensors = [sid];
			s[sid] = mk(sid, 'on', NOW);
			setState(s, ID.leakGarage, 'on', NOW);
			setState(s, ID.leakMeter, 'on', NOW);
			setState(s, ID.co, '20', NOW);
		});
		expect(t.emergency.map((i) => i.id)).toEqual([
			`co:${ID.co}`,
			`smoke:${sid}`,
			`leak:${ID.leakGarage}`,
			`leak:${ID.leakMeter}`
		]);
	});

	it('a missing or unavailable safety sensor raises no emergency', () => {
		const t = run((s) => {
			delete s[ID.leakGarage];
			setState(s, ID.co, 'unavailable', NOW);
			setState(s, ID.leakMeter, 'unknown', NOW);
		});
		expect(t.emergency).toEqual([]);
		expect(t.actNow.map((i) => i.kind).sort()).toEqual([
			'sensor_missing',
			'sensor_unavailable',
			'sensor_unavailable'
		]);
	});
});

describe('thresholds are inclusive at the edge', () => {
	it('CO at exactly coAlertPpm raises, just below does not', () => {
		expect(run((s) => setState(s, ID.co, '9', NOW)).emergency).toHaveLength(1);
		expect(run((s) => setState(s, ID.co, '8.9', NOW)).emergency).toHaveLength(0);
	});

	it('radon at exactly the limit raises, just below does not', () => {
		expect(run((s) => setState(s, ID.radon, '4', NOW)).actNow.map((i) => i.kind)).toEqual(['radon']);
		expect(run((s) => setState(s, ID.radon, '3.9', NOW)).actNow).toEqual([]);
	});

	it('radon in Bq/m3 converts to pCi/L (148 Bq/m3 is exactly 4.0)', () => {
		const bq = { unit_of_measurement: 'Bq/m³' };
		const at = run((s) => setState(s, ID.radon, '148', NOW, { attributes: bq }));
		expect(at.actNow).toEqual([
			{ id: 'radon', kind: 'radon', text: 'Radon elevated: 4.0 pCi/L', entity: ID.radon }
		]);
		expect(run((s) => setState(s, ID.radon, '147', NOW, { attributes: bq })).actNow).toEqual([]);
		// 6.1 pCi/L written as Bq/m3 must not be read as 225 pCi/L.
		const high = run((s) => setState(s, ID.radon, '225.7', NOW, { attributes: bq }));
		expect(high.actNow[0].text).toBe('Radon elevated: 6.1 pCi/L');
	});

	it('AQI at exactly the threshold raises, with the 1.x bands', () => {
		expect(run((s) => setState(s, ID.aqi, '125', NOW)).actNow[0].text).toBe('Air quality poor: AQI 125');
		expect(run((s) => setState(s, ID.aqi, '124', NOW)).actNow).toEqual([]);
		expect(run((s) => setState(s, ID.aqi, '149', NOW)).actNow[0].text).toBe('Air quality poor: AQI 149');
		expect(run((s) => setState(s, ID.aqi, '150', NOW)).actNow[0].text).toBe('Air quality unhealthy: AQI 150');
		expect(run((s) => setState(s, ID.aqi, '200', NOW)).actNow[0].text).toBe(
			'Air quality very unhealthy: AQI 200'
		);
		expect(run((s) => setState(s, ID.aqi, '160', NOW)).actNow[0].id).toBe('aqi');
	});

	it('humidity at exactly the limit raises, just below does not', () => {
		const at = run((s) => setState(s, ID.humidity, '60', NOW));
		expect(at.actNow).toEqual([
			{ id: 'humidity_high', kind: 'humidity_high', text: 'Humidity high: 60%', entity: ID.humidity }
		]);
		expect(run((s) => setState(s, ID.humidity, '59.9', NOW)).actNow).toEqual([]);
	});

	it('temperature at exactly the limit raises, just above does not', () => {
		const at = run((s) => setState(s, ID.temp, '55', NOW));
		expect(at.actNow).toEqual([
			{ id: 'temp_low', kind: 'temp_low', text: 'House is cold: 55°F', entity: ID.temp }
		]);
		expect(run((s) => setState(s, ID.temp, '55.1', NOW)).actNow).toEqual([]);
	});

	it('silent limit: exactly sensorSilentHours is fine, a minute over raises', () => {
		const at = run((s) => setState(s, ID.co, '0', NOW, { ageMs: hours(6) }));
		expect(at.actNow).toEqual([]);
		const over = run((s) => setState(s, ID.co, '0', NOW, { ageMs: hours(6) + minutes(1) }));
		expect(over.actNow.map((i) => i.kind)).toEqual(['sensor_silent']);
		expect(over.actNow[0].text).toBe('CO sensor silent for 6 hours: upstairs');
	});

	it('uses the newest of last_reported and last_updated', () => {
		const t = run((s) => {
			s[ID.co] = {
				...mk(ID.co, '0', NOW, { unit_of_measurement: 'ppm' }, hours(30)),
				last_reported: new Date(NOW.getTime() - minutes(3)).toISOString()
			};
		});
		expect(t.actNow).toEqual([]);
		const t2 = run((s) => {
			s[ID.co] = {
				...mk(ID.co, '0', NOW, { unit_of_measurement: 'ppm' }, minutes(3)),
				last_reported: new Date(NOW.getTime() - hours(30)).toISOString()
			};
		});
		expect(t2.actNow).toEqual([]);
	});
});

describe('sensor health', () => {
	it('texts and ids in English', () => {
		const t = run((s) => {
			delete s[ID.leakGarage];
			setState(s, ID.leakMeter, 'unavailable', NOW);
			setState(s, ID.co, '0', NOW, { ageMs: hours(30) });
		});
		expect(t.actNow).toEqual([
			{
				id: `missing:${ID.leakGarage}`,
				kind: 'sensor_missing',
				text: 'Leak sensor not found: garage',
				entity: ID.leakGarage,
				place: 'garage'
			},
			{
				id: `unavailable:${ID.leakMeter}`,
				kind: 'sensor_unavailable',
				text: 'Leak sensor offline: water meter',
				entity: ID.leakMeter,
				place: 'water meter'
			},
			{
				id: `silent:${ID.co}`,
				kind: 'sensor_silent',
				text: 'CO sensor silent for 30 hours: upstairs',
				entity: ID.co,
				place: 'upstairs'
			}
		]);
	});

	it('silence is shown in days above 48 hours', () => {
		const at48 = run((s) => setState(s, ID.co, '0', NOW, { ageMs: hours(48) }));
		expect(at48.actNow[0].text).toBe('CO sensor silent for 48 hours: upstairs');
		const d3 = run((s) => setState(s, ID.co, '0', NOW, { ageMs: hours(24 * 3 + 5) }));
		expect(d3.actNow[0].text).toBe('CO sensor silent for 3 days: upstairs');
	});

	it('a missing sensor with no label shows the entity id', () => {
		const t = run((s, c) => {
			delete s[ID.leakGarage];
			delete c.places[ID.leakGarage];
		});
		expect(t.actNow[0].text).toBe(`Leak sensor not found: ${ID.leakGarage}`);
		expect('place' in t.actNow[0]).toBe(false);
	});

	it('numeric safety sensor with a non-numeric state is unavailable, not silent', () => {
		const t = run((s) => setState(s, ID.co, 'banana', NOW, { ageMs: hours(100) }));
		expect(t.actNow.map((i) => i.kind)).toEqual(['sensor_unavailable']);
		expect(t.emergency).toEqual([]);
	});

	it('an unavailable numeric sensor is not also reported silent', () => {
		const t = run((s) => setState(s, ID.co, 'unavailable', NOW, { ageMs: hours(100) }));
		expect(t.actNow.map((i) => i.kind)).toEqual(['sensor_unavailable']);
	});

	it('a numeric sensor with no parseable timestamps is not silent', () => {
		const t = run((s) => {
			s[ID.co] = { ...mk(ID.co, '0', NOW), last_updated: 'nope', last_reported: undefined };
		});
		expect(t.actNow).toEqual([]);
	});

	it('smoke sensors are covered', () => {
		const sid = 'binary_sensor.test_smoke_hall';
		const missing = run((s, c) => {
			c.entities.smokeSensors = [sid];
		});
		expect(missing.actNow).toEqual([
			{ id: `missing:${sid}`, kind: 'sensor_missing', text: `Smoke sensor not found: ${sid}`, entity: sid }
		]);
		const offline = run((s, c) => {
			c.entities.smokeSensors = [sid];
			s[sid] = mk(sid, 'unavailable', NOW);
		});
		expect(offline.actNow[0]).toMatchObject({ kind: 'sensor_unavailable', entity: sid });
	});

	it('silent check is off when sensorSilentHours is null, zero or missing', () => {
		for (const v of [null, 0, undefined] as const) {
			const t = run((s, c) => {
				setState(s, ID.co, '0', NOW, { ageMs: hours(500) });
				(c as unknown as Record<string, unknown>).sensorSilentHours = v;
			});
			expect(t.actNow).toEqual([]);
		}
	});

	it('a numeric sensor of the binary_sensor family exemption does not apply to sensor.* leak sensors', () => {
		// A leak sensor that is a numeric sensor.* entity is not exempt.
		const lid = 'sensor.test_leak_level';
		const t = run((s, c) => {
			c.entities.leakSensors = [lid];
			s[lid] = mk(lid, '0', NOW, {}, hours(10));
		});
		expect(t.actNow.map((i) => i.kind)).toEqual(['sensor_silent']);
	});
});

describe('weather warnings', () => {
	const alerts = [
		{
			Event: 'Severe Thunderstorm Warning',
			Status: 'Actual',
			Severity: 'Severe',
			Ends: '2026-03-12T04:15:00Z'
		},
		{ Event: 'Frost Advisory', Status: 'Actual', Severity: 'Minor' },
		{ Event: 'Tornado Warning', Status: 'Test', Severity: 'Extreme' },
		{ Event: 'Special Weather Statement', Severity: 'Severe', Expires: '2026-03-12T01:00:00Z' }
	];

	it('reads the entity Alerts attribute as 1.x does', () => {
		const nws = 'sensor.test_nws_alerts';
		const t = run((s, c) => {
			c.entities.nwsAlertEntity = nws;
			s[nws] = mk(nws, '4', NOW, { Alerts: alerts });
		});
		expect(t.actNow).toEqual([
			{
				id: 'nws:Severe Thunderstorm Warning:2026-03-12T04:15:00Z',
				kind: 'weather_warning',
				text: 'Severe Thunderstorm Warning until 10:15 PM'
			},
			{
				id: 'nws:Special Weather Statement:2026-03-12T01:00:00Z',
				kind: 'weather_warning',
				text: 'Special Weather Statement until 7:00 PM'
			}
		]);
		expect('entity' in t.actNow[0]).toBe(false);
	});

	it('24 hour clock', () => {
		const nws = 'sensor.test_nws_alerts';
		const t = run(
			(s, c) => {
				c.entities.nwsAlertEntity = nws;
				s[nws] = mk(nws, '1', NOW, { Alerts: [alerts[0]] });
			},
			{ env: { hour12: false } }
		);
		expect(t.actNow[0].text).toBe('Severe Thunderstorm Warning until 22:15');
	});

	it('an alert with no end time is just the event name, with a stable id', () => {
		const nws = 'sensor.test_nws_alerts';
		const t = run((s, c) => {
			c.entities.nwsAlertEntity = nws;
			s[nws] = mk(nws, '1', NOW, { Alerts: [{ Event: 'Flood Warning' }] });
		});
		expect(t.actNow).toEqual([{ id: 'nws:Flood Warning:', kind: 'weather_warning', text: 'Flood Warning' }]);
	});

	it('uses env.nwsAlerts when no entity is configured', () => {
		const t = run(() => {}, {
			env: {
				nwsAlerts: [
					{ event: 'Flood Warning', ends: '2026-03-12T04:15:00Z' },
					{ event: 'Red Flag Warning', ends: null }
				]
			}
		});
		expect(t.actNow).toEqual([
			{
				id: 'nws:Flood Warning:2026-03-12T04:15:00Z',
				kind: 'weather_warning',
				text: 'Flood Warning until 10:15 PM'
			},
			{ id: 'nws:Red Flag Warning:', kind: 'weather_warning', text: 'Red Flag Warning' }
		]);
	});

	it('ignores env.nwsAlerts when an entity is configured', () => {
		const nws = 'sensor.test_nws_alerts';
		const t = run(
			(s, c) => {
				c.entities.nwsAlertEntity = nws;
				s[nws] = mk(nws, '0', NOW, { Alerts: [] });
			},
			{ env: { nwsAlerts: [{ event: 'Flood Warning' }] } }
		);
		expect(t.actNow).toEqual([]);
	});

	it('skips a configured entity that is missing or has a bad Alerts shape', () => {
		const nws = 'sensor.test_nws_alerts';
		expect(run((s, c) => void (c.entities.nwsAlertEntity = nws)).actNow).toEqual([]);
		const bad = run((s, c) => {
			c.entities.nwsAlertEntity = nws;
			s[nws] = mk(nws, '1', NOW, { Alerts: 'oops' });
		});
		expect(bad.actNow).toEqual([]);
		const junk = run((s, c) => {
			c.entities.nwsAlertEntity = nws;
			s[nws] = mk(nws, '1', NOW, { Alerts: [null, 7, 'x', { Severity: 'Severe' }] });
		});
		expect(junk.actNow).toEqual([]);
	});
});

describe('door_open and the night day part', () => {
	const at = (iso: string, change: (s: HaStates, c: Config) => void = () => {}) => {
		const now = new Date(iso);
		const states = baselineStates(now);
		const config = testConfig();
		setState(states, ID.frontDoor, 'on', now);
		change(states, config);
		return computeTiers(states, config, now, { tz: TZ }).actNow.map((i) => i.kind);
	};

	it('text, id, entity and place', () => {
		const t = run((s, c) => {
			setState(s, ID.frontDoor, 'on', NIGHT_NOW);
			c.places[ID.frontDoor] = 'front door';
		}, { now: NIGHT_NOW });
		expect(t.actNow).toEqual([
			{
				id: `door:${ID.frontDoor}`,
				kind: 'door_open',
				text: 'Door open: front door',
				entity: ID.frontDoor,
				place: 'front door'
			}
		]);
	});

	it('without a label the cleaned friendly name is used', () => {
		const t = run((s) => setState(s, ID.frontDoor, 'on', NIGHT_NOW), { now: NIGHT_NOW });
		expect(t.actNow[0].text).toBe('Door open: Test Front Door');
	});

	it('covers: any state other than closed is open, unavailable and unknown are skipped', () => {
		for (const [state, expected] of [
			['open', ['door_open']],
			['opening', ['door_open']],
			['closing', ['door_open']],
			['closed', []],
			['unavailable', []],
			['unknown', []]
		] as const) {
			const t = run((s) => setState(s, ID.garageDoor, state, NIGHT_NOW), { now: NIGHT_NOW });
			expect(t.actNow.map((i) => i.kind)).toEqual(expected);
		}
	});

	it('one item per open opening, door sensors first', () => {
		const t = run(
			(s) => {
				setState(s, ID.garageDoor, 'open', NIGHT_NOW);
				setState(s, ID.frontDoor, 'on', NIGHT_NOW);
			},
			{ now: NIGHT_NOW }
		);
		expect(t.actNow.map((i) => i.id)).toEqual([`door:${ID.frontDoor}`, `door:${ID.garageDoor}`]);
	});

	it('exactly at eveningEnd (22:30 local) is night; a minute earlier is evening', () => {
		expect(at('2026-03-12T04:30:00Z')).toEqual(['door_open']);
		expect(at('2026-03-12T04:29:00Z')).toEqual([]);
	});

	it('exactly at morningStart (05:30 local) is morning; a minute earlier is night', () => {
		expect(at('2026-03-11T11:30:00Z')).toEqual([]);
		expect(at('2026-03-11T11:29:00Z')).toEqual(['door_open']);
	});

	it('the daytime gap and morning and evening raise nothing', () => {
		expect(at('2026-03-11T13:00:00Z')).toEqual([]); // 07:00
		expect(at('2026-03-11T16:00:00Z')).toEqual([]); // 10:00, in the gap
		expect(at('2026-03-12T00:00:00Z')).toEqual([]); // 18:00
	});

	it('a day part that wraps midnight', () => {
		const wrap = (_s: HaStates, c: Config) => {
			c.dayparts.eveningStart = '20:00';
			c.dayparts.eveningEnd = '02:00';
		};
		expect(at('2026-03-12T06:30:00Z', wrap)).toEqual([]); // 00:30, still evening
		expect(at('2026-03-12T07:59:00Z', wrap)).toEqual([]); // 01:59
		expect(at('2026-03-12T08:00:00Z', wrap)).toEqual(['door_open']); // 02:00, night
		expect(at('2026-03-12T02:00:00Z', wrap)).toEqual([]); // 20:00 local, evening begins
		const wrapMorning = (_s: HaStates, c: Config) => {
			c.dayparts.morningStart = '22:30';
			c.dayparts.morningEnd = '06:00';
			c.dayparts.eveningEnd = '22:00';
		};
		expect(at('2026-03-12T06:30:00Z', wrapMorning)).toEqual([]); // 00:30 is morning
	});

	it('the night day part follows env.tz, and an unknown zone falls back to UTC', () => {
		// 06:30Z is 00:30 in Denver, but 06:30 in UTC (morning).
		const now = NIGHT_NOW;
		const states = baselineStates(now);
		setState(states, ID.frontDoor, 'on', now);
		const config = testConfig();
		expect(computeTiers(states, config, now, { tz: 'UTC' }).actNow).toEqual([]);
		expect(computeTiers(states, config, now, {}).actNow).toEqual([]);
		expect(computeTiers(states, config, now, { tz: 'Not/AZone' }).actNow).toEqual([]);
		expect(computeTiers(states, config, now, { tz: TZ }).actNow).toHaveLength(1);
	});
});

describe('config keys that are optional', () => {
	it('a 1.1.0 config boots with no errors and no v2-only items', () => {
		const states = baselineStates(NOW);
		const config = legacyConfig();
		expect(computeTiers(states, config, NOW, { tz: TZ })).toEqual({ emergency: [], actNow: [] });
		// With everything wrong that 1.x could see, only 1.x kinds appear.
		setState(states, ID.humidity, '99', NOW);
		setState(states, ID.temp, '10', NOW);
		setState(states, ID.co, '0', NOW, { ageMs: hours(1000) });
		setState(states, ID.leakGarage, 'on', NOW);
		setState(states, ID.radon, '9', NOW);
		const t = computeTiers(states, config, NOW, { tz: TZ });
		expect(t.emergency.map((i) => i.kind)).toEqual(['leak']);
		expect(t.actNow.map((i) => i.kind)).toEqual(['radon']);
		// Without places the leak line uses the cleaned friendly name.
		expect(t.emergency[0].text).toBe('Leak detected: Test Leak Garage');
		expect('place' in t.emergency[0]).toBe(false);
	});

	it('null thresholds turn their checks off', () => {
		const t = run((s, c) => {
			setState(s, ID.humidity, '99', NOW);
			setState(s, ID.temp, '10', NOW);
			c.indoorHumidityHigh = null;
			c.indoorTempLow = null;
		});
		expect(t.actNow).toEqual([]);
	});

	it('null optional entities turn their checks off', () => {
		const t = run((s, c) => {
			setState(s, ID.humidity, '99', NOW);
			setState(s, ID.radon, '9', NOW);
			setState(s, ID.aqi, '300', NOW);
			c.entities.indoorHumidity = null;
			c.entities.radonSensor = null;
			c.entities.outdoorAqi = null;
		});
		expect(t.actNow).toEqual([]);
	});

	it('absent optional entities (not in states) raise nothing', () => {
		const t = run((s) => {
			delete s[ID.humidity];
			delete s[ID.radon];
			delete s[ID.aqi];
			delete s[ID.temp];
		});
		expect(t.actNow).toEqual([]);
	});

	it('an empty config shape never throws', () => {
		const states = baselineStates(NOW);
		expect(computeTiers(states, {} as Config, NOW)).toEqual({ emergency: [], actNow: [] });
		expect(computeTiers(states, { entities: {} } as Config, NOW)).toEqual({ emergency: [], actNow: [] });
		expect(computeTiers({}, testConfig(), NOW).emergency).toEqual([]);
		expect(() => computeTiers(null as unknown as HaStates, testConfig(), NOW)).not.toThrow();
		expect(() => computeTiers(states, null as unknown as Config, NOW)).not.toThrow();
		expect(() => computeTiers(states, testConfig(), new Date(NaN))).not.toThrow();
	});

	it('junk states are skipped, not thrown on', () => {
		const states = baselineStates(NOW) as Record<string, unknown>;
		states[ID.radon] = { entity_id: ID.radon, state: 'abc' };
		states[ID.aqi] = null;
		states[ID.humidity] = { state: 7 };
		states[ID.leakGarage] = 'on';
		const t = computeTiers(states as HaStates, testConfig(), NOW, { tz: TZ });
		expect(t.emergency).toEqual([]);
	});
});

describe('both languages', () => {
	const bad = (s: HaStates, c: Config) => {
		const sid = 'binary_sensor.test_smoke_hall';
		c.entities.smokeSensors = [sid];
		c.places[sid] = 'pasillo';
		s[sid] = mk(sid, 'on', NOW);
		setState(s, ID.leakGarage, 'on', NOW);
		setState(s, ID.co, '35', NOW);
		setState(s, ID.leakMeter, 'unavailable', NOW);
		setState(s, ID.radon, '6.1', NOW);
		setState(s, ID.humidity, '72', NOW);
		setState(s, ID.temp, '49', NOW);
		setState(s, ID.aqi, '160', NOW);
	};

	it('Spanish emergency tier', () => {
		const t = run(bad, { env: { language: 'es' } });
		expect(t.emergency.map((i) => i.text)).toEqual([
			'Monóxido de carbono: upstairs, 35 ppm',
			'Humo detectado: pasillo',
			'Fuga detectada: garage'
		]);
	});

	it('Spanish Act now tier, every kind', () => {
		const nws = 'sensor.test_nws_alerts';
		const t = run(
			(s, c) => {
				bad(s, c);
				delete s[ID.co];
				c.entities.nwsAlertEntity = nws;
				s[nws] = mk(nws, '1', NOW, {
					Alerts: [{ Event: 'Aviso de inundación', Severity: 'Severe', Ends: '2026-03-12T04:15:00Z' }]
				});
				setState(s, ID.frontDoor, 'on', NOW);
			},
			{ env: { language: 'es' } }
		);
		expect(t.actNow.map((i) => i.text)).toEqual([
			'Sensor de CO no encontrado: upstairs',
			'Sensor de fugas sin conexión: water meter',
			'Aviso de inundación hasta las 10:15 PM',
			'Radón elevado: 6.1 pCi/L',
			'La casa está fría: 49°F',
			'Humedad alta: 72%',
			'Calidad del aire dañina: AQI 160'
		]);
	});

	it('Spanish silent, door and singular units', () => {
		const t = run((s) => setState(s, ID.co, '0', NOW, { ageMs: hours(30) }), { env: { language: 'es' } });
		expect(t.actNow[0].text).toBe('Sensor de CO sin datos desde hace 30 horas: upstairs');
		const days = run((s) => setState(s, ID.co, '0', NOW, { ageMs: hours(24 * 3) }), {
			env: { language: 'es' }
		});
		expect(days.actNow[0].text).toBe('Sensor de CO sin datos desde hace 3 días: upstairs');
		const door = run((s) => setState(s, ID.frontDoor, 'on', NIGHT_NOW), {
			now: NIGHT_NOW,
			env: { language: 'es-MX' }
		});
		expect(door.actNow[0].text).toBe('Puerta abierta: Test Front Door');
	});

	it('language: env wins over config, config wins over the default, unknown falls back to English', () => {
		const leak = (c: Config, env: TierEnv) => {
			const states = baselineStates(NOW);
			setState(states, ID.leakGarage, 'on', NOW);
			return computeTiers(states, c, NOW, env).emergency[0].text;
		};
		const c = testConfig();
		c.language = 'es';
		expect(leak(c, {})).toBe('Fuga detectada: garage');
		expect(leak(c, { language: 'en' })).toBe('Leak detected: garage');
		c.language = null;
		expect(leak(c, {})).toBe('Leak detected: garage');
		expect(leak(c, { language: 'fr' })).toBe('Leak detected: garage');
		expect(leak(c, { language: 'ES-mx' })).toBe('Fuga detectada: garage');
	});
});

describe('purity', () => {
	it('same arguments give deep-equal results and frozen inputs are not mutated', () => {
		const states = baselineStates(NIGHT_NOW);
		const config = testConfig();
		setState(states, ID.leakGarage, 'on', NIGHT_NOW);
		setState(states, ID.co, '40', NIGHT_NOW);
		setState(states, ID.frontDoor, 'on', NIGHT_NOW);
		setState(states, ID.radon, '6.1', NIGHT_NOW);
		delete states[ID.leakMeter];
		const nwsAlerts = [{ event: 'Flood Warning', ends: '2026-03-12T10:00:00Z' }];
		const env: TierEnv = { tz: TZ, nwsAlerts };
		const before = JSON.stringify({ states, config, env });
		deepFreeze(states);
		deepFreeze(config);
		deepFreeze(env);
		const a = computeTiers(states, config, NIGHT_NOW, env);
		const b = computeTiers(states, config, NIGHT_NOW, env);
		expect(a).toEqual(b);
		expect(a).not.toBe(b);
		expect(a.emergency.length).toBeGreaterThan(0);
		expect(a.actNow.length).toBeGreaterThan(0);
		expect(JSON.stringify({ states, config, env })).toBe(before);
	});

	it('does not read the real clock: a different `now` changes the result', () => {
		const states = baselineStates(NOW);
		setState(states, ID.co, '0', NOW, { ageMs: hours(1) });
		const config = testConfig();
		const early = computeTiers(states, config, NOW, { tz: TZ });
		const late = computeTiers(states, config, new Date(NOW.getTime() + hours(10)), { tz: TZ });
		expect(early.actNow).toEqual([]);
		expect(late.actNow.map((i) => i.kind)).toEqual(['sensor_silent']);
	});
});

describe('ordering of Act now', () => {
	it('sensor health first, then warnings, radon, temp, humidity, aqi, doors', () => {
		const nws = 'sensor.test_nws_alerts';
		const t = run(
			(s, c) => {
				c.entities.nwsAlertEntity = nws;
				s[nws] = mk(nws, '1', NOW, { Alerts: [{ Event: 'Flood Warning' }] });
				setState(s, ID.radon, '6', NIGHT_NOW);
				setState(s, ID.temp, '40', NIGHT_NOW);
				setState(s, ID.humidity, '80', NIGHT_NOW);
				setState(s, ID.aqi, '170', NIGHT_NOW);
				setState(s, ID.frontDoor, 'on', NIGHT_NOW);
				setState(s, ID.co, '0', NIGHT_NOW, { ageMs: hours(40) });
				setState(s, ID.leakMeter, 'unavailable', NIGHT_NOW);
				delete s[ID.leakGarage];
			},
			{ now: NIGHT_NOW }
		);
		expect(t.actNow.map((i) => i.kind)).toEqual([
			'sensor_missing',
			'sensor_unavailable',
			'sensor_silent',
			'weather_warning',
			'radon',
			'temp_low',
			'humidity_high',
			'aqi',
			'door_open'
		]);
		const ids = t.actNow.map((i) => i.id);
		expect(new Set(ids).size).toBe(ids.length);
	});
});

describe('ha_offline item (D16)', () => {
	// 19:42Z is 1:42 PM in Denver (MDT), 13:42 on a 24 hour clock.
	const SINCE = new Date('2026-03-11T19:42:00Z');
	const SINCE_2PM = new Date('2026-03-11T20:10:00Z');

	it('is absent unless haOffline is true', () => {
		expect(run().actNow.map((i) => i.kind)).toEqual([]);
		expect(run(() => {}, { env: { haOffline: false, haOfflineSince: SINCE } }).actNow).toEqual([]);
	});

	it('is one item with no entity and no place, with the time when there is one', () => {
		const t = run(() => {}, { env: { haOffline: true, haOfflineSince: SINCE } });
		expect(t.actNow).toEqual([
			{ id: 'ha_offline', kind: 'ha_offline', text: 'Home Assistant not answering since 1:42 PM' }
		]);
		expect(t.emergency).toEqual([]);
	});

	it('has the no-time text without a time', () => {
		for (const haOfflineSince of [null, undefined]) {
			const t = run(() => {}, { env: { haOffline: true, haOfflineSince } });
			expect(t.actNow[0].text).toBe('Home Assistant not answering');
		}
	});

	it('uses the 24 hour clock when hour12 is off', () => {
		const t = run(() => {}, { env: { haOffline: true, haOfflineSince: SINCE, hour12: false } });
		expect(t.actNow[0].text).toBe('Home Assistant not answering since 13:42');
	});

	it('speaks Spanish, with la for the one o clock hour and las for the rest', () => {
		const es = (since: Date | null, hour12 = true) =>
			run(() => {}, { env: { haOffline: true, haOfflineSince: since, language: 'es-MX', hour12 } }).actNow[0].text;
		expect(es(SINCE)).toBe('Home Assistant no responde desde la 1:42 PM');
		expect(es(SINCE_2PM)).toBe('Home Assistant no responde desde las 2:10 PM');
		expect(es(SINCE, false)).toBe('Home Assistant no responde desde las 13:42');
		expect(es(null)).toBe('Home Assistant no responde');
	});

	it('goes first, before the sensor health items, and leaves every other item alone', () => {
		const t = run(
			(s) => {
				setState(s, ID.leakGarage, 'on', NOW);
				delete s[ID.co];
			},
			{ env: { haOffline: true, haOfflineSince: SINCE } }
		);
		expect(t.emergency.map((i) => i.kind)).toEqual(['leak']);
		expect(t.actNow[0].kind).toBe('ha_offline');
		expect(t.actNow.slice(1).map((i) => i.kind)).toContain('sensor_missing');
		expect(t.actNow.filter((i) => i.kind === 'ha_offline')).toHaveLength(1);
	});
});
