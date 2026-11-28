import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	adviceSentence,
	agendaToday,
	agendaTomorrow,
	alerts,
	bird,
	binsLine,
	cleanName,
	closure,
	commute,
	countdown,
	hourlyDeltas,
	nightCondition,
	overnight,
	rainToday,
	tomorrowCard
} from '#lib/server/derive.ts';
import { S, setMetaForTest } from '#lib/server/state.ts';
import { calEvent, forecast, haState, putStates, setup, teardown } from '#lib/server/test-helpers.ts';

// Wednesday 2026-03-11, 13:00 in Denver (MDT, UTC-6). Local midnight is 06:00Z.
const NOW = '2026-03-11T19:00:00Z';

afterEach(teardown);

describe('hourlyDeltas', () => {
	const midnight = new Date('2026-03-11T06:00:00Z');
	const pt = (iso: string, state: string) => ({ state, last_changed: iso });

	it('buckets a cumulative meter into per-hour deltas, null for hours without data', () => {
		const out = hourlyDeltas(
			[
				pt('2026-03-11T06:10:00Z', '1'),
				pt('2026-03-11T06:40:00Z', '3'),
				pt('2026-03-11T08:15:00Z', '4'),
				pt('2026-03-11T08:45:00Z', '7')
			],
			midnight
		);
		expect(out).toHaveLength(24);
		expect(out[0]).toBe(2);
		expect(out[1]).toBeNull();
		expect(out[2]).toBe(4); // 4 -> 7 inside the hour, plus 3 -> 4 across the gap
		expect(out[3]).toBeNull();
	});

	it('survives a meter reset inside an hour: positive diffs still count', () => {
		const out = hourlyDeltas(
			[
				pt('2026-03-11T06:10:00Z', '8'),
				pt('2026-03-11T06:50:00Z', '10'),
				pt('2026-03-11T07:10:00Z', '12'), // +2
				pt('2026-03-11T07:30:00Z', '1'), // reset: ignored
				pt('2026-03-11T07:50:00Z', '3') // +2
			],
			midnight
		);
		expect(out[0]).toBe(2);
		expect(out[1]).toBe(4);
	});

	it('ignores unavailable points and sorts by time', () => {
		const out = hourlyDeltas(
			[
				pt('2026-03-11T06:40:00Z', '5'),
				pt('2026-03-11T06:20:00Z', '2'),
				pt('2026-03-11T06:30:00Z', 'unavailable')
			],
			midnight
		);
		expect(out[0]).toBe(3);
	});

	it('accepts the `lu` key used by minimal_response rows', () => {
		const out = hourlyDeltas(
			[
				{ state: '1', lu: '2026-03-11T06:10:00Z' },
				{ state: '2', lu: '2026-03-11T06:20:00Z' }
			],
			midnight
		);
		expect(out[0]).toBe(1);
	});
});

describe('countdown', () => {
	beforeEach(() => setup({ now: NOW }));

	it('names the next timed event today and subtracts the prep buffer', () => {
		S.calToday = [
			calEvent('Test Past', '2026-03-11T17:00:00Z'),
			calEvent('Test Dentist', '2026-03-11T21:00:00Z'),
			calEvent('Test Later', '2026-03-11T23:00:00Z')
		];
		expect(countdown()).toEqual({
			label: 'NEXT OUT THE DOOR',
			clock: '2:45',
			leaveISO: '2026-03-11T20:45:00.000Z',
			name: 'Test Dentist'
		});
	});

	it('skips all day events', () => {
		S.calToday = [calEvent('Test Holiday', '2026-03-11', true)];
		expect(countdown().name).toBe('Nothing scheduled');
	});

	it('falls to the first timed event tomorrow when today is done', () => {
		S.calToday = [calEvent('Test Past', '2026-03-11T17:00:00Z')];
		S.calTomorrow = [
			calEvent('Test Holiday', '2026-03-12', true),
			calEvent('Test Early', '2026-03-12T14:30:00Z')
		];
		expect(countdown()).toEqual({
			label: 'FIRST UP TOMORROW',
			clock: '8:30',
			leaveISO: null,
			name: 'Test Early'
		});
	});

	it('says so when nothing is scheduled', () => {
		expect(countdown()).toEqual({
			label: 'TODAY',
			clock: '—',
			leaveISO: null,
			name: 'Nothing scheduled'
		});
	});
});

describe('agendaToday and agendaTomorrow', () => {
	beforeEach(() => setup({ now: NOW }));

	it('lists all day events and future events, hides past ones, at most four rows', () => {
		S.calToday = [
			calEvent('Test Holiday', '2026-03-11', true),
			calEvent('Test Past', '2026-03-11T17:00:00Z'),
			calEvent('Test A', '2026-03-11T21:00:00Z'),
			calEvent('Test B', '2026-03-11T22:00:00Z'),
			calEvent('Test C', '2026-03-11T23:00:00Z'),
			calEvent('Test D', '2026-03-12T00:00:00Z')
		];
		expect(agendaToday()).toEqual([
			{ time: 'all day', name: 'Test Holiday' },
			{ time: '3:00', name: 'Test A' },
			{ time: '4:00', name: 'Test B' },
			{ time: '5:00', name: 'Test C' }
		]);
	});

	it('leaves out the countdown event when it would be the first row', () => {
		S.calToday = [calEvent('Test A', '2026-03-11T21:00:00Z'), calEvent('Test B', '2026-03-11T22:00:00Z')];
		expect(agendaToday('Test A')).toEqual([{ time: '4:00', name: 'Test B' }]);
	});

	it('keeps the countdown event when an all day row already leads (1.x quirk)', () => {
		S.calToday = [calEvent('Test Holiday', '2026-03-11', true), calEvent('Test A', '2026-03-11T21:00:00Z')];
		expect(agendaToday('Test A').map((r) => r.name)).toEqual(['Test Holiday', 'Test A']);
	});

	it('agendaTomorrow lists everything tomorrow, capped at four', () => {
		S.calTomorrow = [
			calEvent('Test Holiday', '2026-03-12', true),
			calEvent('Test A', '2026-03-12T14:30:00Z'),
			calEvent('Test B', '2026-03-12T15:30:00Z'),
			calEvent('Test C', '2026-03-12T16:30:00Z'),
			calEvent('Test D', '2026-03-12T17:30:00Z')
		];
		const rows = agendaTomorrow();
		expect(rows).toHaveLength(4);
		expect(rows[0]).toEqual({ time: 'all day', name: 'Test Holiday' });
		expect(rows[1]).toEqual({ time: '8:30', name: 'Test A' });
	});
});

describe('adviceSentence bands', () => {
	const WEATHER = 'weather.test_home';
	const STATION = 'weather.test_station';

	function tempIs(t: number, condition = 'sunny', hi?: number) {
		putStates(haState(WEATHER, condition, { temperature: t }));
		S.daily =
			hi === undefined ? [] : [forecast('2026-03-11T18:00:00Z', { temperature: hi, templow: 30 })];
	}

	beforeEach(() => setup({ now: NOW }));

	it('picks the coat by temperature (°F)', () => {
		tempIs(30);
		expect(adviceSentence()).toBe("Big coat — it's 30° out.");
		tempIs(34.6); // rounds to 35: not freezing
		expect(adviceSentence()).toBe("Warm coat — it's 35° out.");
		tempIs(49);
		expect(adviceSentence()).toBe("Warm coat — it's 49° out.");
		tempIs(55);
		expect(adviceSentence()).toBe("Jacket — it's 55° out.");
		tempIs(65);
		expect(adviceSentence()).toBe('Light layer — 65° out.');
		tempIs(65, 'sunny', 72);
		expect(adviceSentence()).toBe('Light layer — 65° now, high of 72°.');
		tempIs(75);
		expect(adviceSentence()).toBe('No jacket needed — 75° out.');
		tempIs(75, 'sunny', 95);
		expect(adviceSentence()).toBe("It's warm — heading to 95°.");
	});

	it('converts the thresholds when HA is metric', () => {
		setMetaForTest({ isMetric: true });
		tempIs(1);
		expect(adviceSentence()).toBe("Big coat — it's 1° out."); // T(35) = 2
		tempIs(2);
		expect(adviceSentence()).toBe("Warm coat — it's 2° out.");
	});

	it('prefers the live station observation over the forecast integration', () => {
		putStates(haState(STATION, 'cloudy', { temperature: 20 }), haState(WEATHER, 'sunny', { temperature: 75 }));
		expect(adviceSentence()).toBe("Big coat — it's 20° out.");
		putStates(haState(STATION, 'unavailable', { temperature: 20 }));
		expect(adviceSentence()).toBe('No jacket needed — 75° out.');
	});

	it('adds an umbrella line when it is raining, or rain is likely', () => {
		tempIs(75, 'rainy');
		expect(adviceSentence()).toBe('No jacket needed — 75° out.\nUmbrella — raining now.');
		tempIs(75);
		S.hourly = [forecast('2026-03-11T21:00:00Z', { precipitation_probability: 60 })];
		expect(adviceSentence()).toBe('No jacket needed — 75° out.\nUmbrella too, rain from 3.');
	});

	it('is empty with no outdoor temperature', () => {
		expect(adviceSentence()).toBe('');
	});

	it('speaks Spanish', () => {
		setup({ now: NOW, config: { language: 'es' } });
		tempIs(30);
		expect(adviceSentence()).toBe('Abrigo grueso — hace 30° afuera.');
	});
});

describe('rainToday', () => {
	beforeEach(() => setup({ now: NOW }));

	it('takes the peak of the remaining hours today and names its hour', () => {
		S.hourly = [
			forecast('2026-03-11T15:00:00Z', { precipitation_probability: 90 }), // already past
			forecast('2026-03-11T18:00:00Z', { precipitation_probability: 10 }),
			forecast('2026-03-11T21:00:00Z', { precipitation_probability: 60.4 }),
			forecast('2026-03-12T18:00:00Z', { precipitation_probability: 100 }) // tomorrow
		];
		expect(rainToday()).toEqual({ prob: 60, peak: '3pm' });
	});

	it('names no hour for a peak under 15 percent', () => {
		S.hourly = [forecast('2026-03-11T21:00:00Z', { precipitation_probability: 10 })];
		expect(rainToday()).toEqual({ prob: 10, peak: null });
	});

	it('falls back to the daily forecast when no hours remain', () => {
		S.daily = [forecast('2026-03-11T18:00:00Z', { precipitation_probability: 35 })];
		expect(rainToday()).toEqual({ prob: 35, peak: null });
	});

	it('is zero with no forecast at all', () => {
		expect(rainToday()).toEqual({ prob: 0, peak: null });
	});
});

describe('binsLine', () => {
	beforeEach(() => setup({ now: NOW }));

	it('names the pickup due tonight or early tomorrow', () => {
		S.binsEvents = [{ when: '2026-03-12T06:00:00.000Z', kind: 'trash & recycling' }];
		expect(binsLine()).toBe('Bins out tonight — trash & recycling');
	});

	it('uses the first pickup by time', () => {
		S.binsEvents = [
			{ when: '2026-03-12T10:00:00.000Z', kind: 'compost' },
			{ when: '2026-03-12T06:00:00.000Z', kind: 'trash' }
		];
		expect(binsLine()).toBe('Bins out tonight — trash');
	});

	it('ignores a pickup later than tomorrow 10am, and earlier than today', () => {
		S.binsEvents = [
			{ when: '2026-03-12T17:00:00.000Z', kind: 'trash' },
			{ when: '2026-03-10T17:00:00.000Z', kind: 'trash' }
		];
		expect(binsLine()).toBeNull();
	});

	it('is null with no events', () => {
		expect(binsLine()).toBeNull();
	});

	it('joins the kinds in Spanish', () => {
		setup({ now: NOW, config: { language: 'es' } });
		S.binsEvents = [{ when: '2026-03-12T06:00:00.000Z', kind: 'trash & recycling' }];
		expect(binsLine()).toBe('Sacar esta noche — basura y reciclaje');
	});
});

describe('overnight', () => {
	beforeEach(() => setup({ now: NOW }));
	const TOM = '2026-03-12T18:00:00Z';
	const TODAY = '2026-03-11T18:00:00Z';

	it('storms flag the alert and tell the household to close the windows', () => {
		S.daily = [forecast(TOM, { templow: 38.4 })];
		S.hourly = [forecast('2026-03-12T03:00:00Z', { condition: 'lightning-rainy' })];
		expect(overnight()).toEqual({ main: 'Storms passing through, low 38°', sub: 'close the windows', alert: true });
	});

	it('rain closes the windows without the alert', () => {
		S.daily = [forecast(TOM, { templow: 45 })];
		S.hourly = [forecast('2026-03-12T03:00:00Z', { condition: 'rainy' })];
		expect(overnight()).toEqual({ main: 'Rain, low 45°', sub: 'close the windows', alert: false });
	});

	it('snow outranks rain in the wording', () => {
		S.daily = [forecast(TOM, { templow: 20 })];
		S.hourly = [forecast('2026-03-12T03:00:00Z', { condition: 'snowy' })];
		expect(overnight().main).toBe('Snow, low 20°');
	});

	it('sub line by the overnight low', () => {
		S.daily = [forecast(TODAY, { condition: 'sunny' }), forecast(TOM, { templow: 60 })];
		expect(overnight()).toEqual({ main: 'Sunny, low 60°', sub: 'windows can stay open', alert: false });
		S.daily = [forecast(TODAY, { condition: 'sunny' }), forecast(TOM, { templow: 40 })];
		expect(overnight().sub).toBe('cold night');
		S.daily = [forecast(TODAY, { condition: 'sunny' }), forecast(TOM, { templow: 72 })];
		expect(overnight().sub).toBe('warm night');
		S.daily = [forecast(TODAY, { condition: 'sunny' }), forecast(TOM, { templow: 50 })];
		expect(overnight().sub).toBe('');
	});

	it('uses the first night hour for the condition word when it is dry', () => {
		S.daily = [forecast(TOM, { templow: 50 })];
		S.hourly = [forecast('2026-03-12T03:00:00Z', { condition: 'partlycloudy' })];
		expect(overnight().main).toBe('Partly cloudy, low 50°');
	});

	it('shows the condition alone when there is no low, and a dash with nothing at all', () => {
		S.daily = [forecast(TODAY, { condition: 'fog' })];
		expect(overnight().main).toBe('Foggy');
		S.daily = [];
		expect(overnight().main).toBe('—');
	});
});

describe('tomorrowCard', () => {
	beforeEach(() => setup({ now: NOW }));
	const TOM = '2026-03-12T18:00:00Z';

	it('rounds the range and adds the rain chance from 20 percent', () => {
		S.daily = [forecast(TOM, { templow: 41.2, temperature: 63.4, precipitation_probability: 30, condition: 'rainy' })];
		expect(tomorrowCard()).toEqual({ main: '41° → 63°', sub: 'rain · 30% rain' });
	});

	it('shows the UV index when rain is unlikely', () => {
		S.daily = [forecast(TOM, { templow: 41, temperature: 63, precipitation_probability: 10, uv_index: 6.4, condition: 'sunny' })];
		expect(tomorrowCard()).toEqual({ main: '41° → 63°', sub: 'sunny · UV 6' });
	});

	it('shows a dash for a missing bound, and for no forecast', () => {
		S.daily = [forecast(TOM, { temperature: 63, condition: 'sunny' })];
		expect(tomorrowCard().main).toBe('—');
		S.daily = [];
		expect(tomorrowCard()).toEqual({ main: '—', sub: '' });
	});
});

describe('nightCondition', () => {
	beforeEach(() => setup({ now: NOW }));

	it('names a run that has started and when it ends', () => {
		S.hourly = [
			forecast('2026-03-11T19:00:00Z', { condition: 'rainy' }),
			forecast('2026-03-11T20:00:00Z', { condition: 'rainy' }),
			forecast('2026-03-11T21:00:00Z', { condition: 'sunny' })
		];
		expect(nightCondition()).toBe('Rain until 3');
	});

	it('says "later tonight" when the run has not started', () => {
		S.hourly = [
			forecast('2026-03-11T19:00:00Z', { condition: 'sunny' }),
			forecast('2026-03-11T22:00:00Z', { condition: 'lightning' }),
			forecast('2026-03-11T23:00:00Z', { condition: 'lightning' })
		];
		expect(nightCondition()).toBe('Storms passing through later tonight');
	});

	it('ignores weather more than eight hours out', () => {
		S.hourly = [forecast('2026-03-12T06:00:00Z', { condition: 'rainy' })];
		expect(nightCondition()).toBeNull();
	});

	it('warns about gusts at the limit for the HA wind unit', () => {
		putStates(haState('weather.test_home', 'sunny', { wind_gust_speed: 35 }));
		expect(nightCondition()).toBe('Windy — gusts to 35');
		putStates(haState('weather.test_home', 'sunny', { wind_gust_speed: 25 }));
		expect(nightCondition()).toBeNull();
		setMetaForTest({ windUnit: 'm/s' });
		putStates(haState('weather.test_home', 'sunny', { wind_gust_speed: 13 }));
		expect(nightCondition()).toBe('Windy — gusts to 13');
		setMetaForTest({ windUnit: 'km/h' });
		putStates(haState('weather.test_home', 'sunny', { wind_gust_speed: 47 }));
		expect(nightCondition()).toBeNull();
	});

	it('uses 24 hour phrasing when hour12 is off', () => {
		setup({ now: NOW, config: { timeFormat: '24' } });
		S.hourly = [
			forecast('2026-03-11T19:00:00Z', { condition: 'snowy' }),
			forecast('2026-03-11T20:00:00Z', { condition: 'sunny' })
		];
		expect(nightCondition()).toBe('Snow until 14');
	});
});

describe('alerts', () => {
	beforeEach(() => setup({ now: NOW }));

	it('raises carbon monoxide at the threshold with a bucketed id', () => {
		putStates(haState('sensor.test_co_upstairs', '42.4', { friendly_name: 'Upstairs Co Co' }));
		expect(alerts()).toEqual([
			{ text: 'Carbon monoxide — Upstairs Co 42 ppm', tile: null, id: 'co:sensor.test_co_upstairs:4' }
		]);
		putStates(haState('sensor.test_co_upstairs', '8.9'));
		expect(alerts()).toEqual([]);
		putStates(haState('sensor.test_co_upstairs', '9'));
		expect(alerts()).toHaveLength(1);
		putStates(haState('sensor.test_co_upstairs', 'unavailable'));
		expect(alerts()).toEqual([]);
	});

	it('raises a water leak when a leak sensor is on', () => {
		putStates(haState('binary_sensor.test_leak_garage', 'on', { friendly_name: 'Garage Leak Sensor' }));
		putStates(haState('binary_sensor.test_leak_meter', 'off'));
		expect(alerts()).toEqual([
			{ text: 'Water leak — Garage Leak Sensor', tile: null, id: 'leak:binary_sensor.test_leak_garage' }
		]);
	});

	it('falls back to the entity id when there is no friendly name', () => {
		putStates(haState('binary_sensor.test_leak_garage', 'on'));
		expect(alerts()[0].text).toBe('Water leak — binary_sensor.test_leak_garage');
	});

	it('reads warnings from the NWS entity: warnings and Severe only, Actual only', () => {
		setup({ now: NOW, config: { entities: { nwsAlertEntity: 'sensor.test_nws' } } });
		putStates(
			haState('sensor.test_nws', '3', {
				Alerts: [
					{ Event: 'Winter Storm Warning', Status: 'Actual', Severity: 'Moderate', Ends: '2026-03-12T03:15:00Z' },
					{ Event: 'Wind Advisory', Status: 'Actual', Severity: 'Moderate' },
					{ Event: 'Flood Watch', Status: 'Actual', Severity: 'Severe' },
					{ Event: 'Tornado Warning', Status: 'Test', Severity: 'Extreme' }
				]
			})
		);
		expect(alerts()).toEqual([
			{
				text: 'Winter Storm Warning until 9:15 PM',
				tile: 'temperature',
				id: 'nws:Winter Storm Warning:2026-03-12T03:15:00Z'
			},
			{ text: 'Flood Watch', tile: null, id: 'nws:Flood Watch:' }
		]);
	});

	it('reads the direct-poll alerts when no NWS entity is configured', () => {
		S.nwsAlerts = [{ event: 'Heat Warning', ends: '2026-03-12T01:00:00Z', severity: 'Severe' }];
		expect(alerts()).toEqual([
			{ text: 'Heat Warning until 7:00 PM', tile: 'temperature', id: 'nws:Heat Warning:2026-03-12T01:00:00Z' }
		]);
	});

	it('an NWS entity with no Alerts list gives nothing', () => {
		setup({ now: NOW, config: { entities: { nwsAlertEntity: 'sensor.test_nws' } } });
		S.nwsAlerts = [{ event: 'Heat Warning' }]; // ignored: the entity is the source of truth
		putStates(haState('sensor.test_nws', '0', {}));
		expect(alerts()).toEqual([]);
	});

	it('normalises radon in Bq/m³ and pCi/L against the pCi/L threshold', () => {
		putStates(haState('sensor.test_radon', '185', { unit_of_measurement: 'Bq/m³' }));
		expect(alerts()).toEqual([{ text: 'Radon elevated — 5.0 pCi/L', tile: null, id: 'radon:5' }]);
		putStates(haState('sensor.test_radon', '4.26', { unit_of_measurement: 'pCi/L' }));
		expect(alerts()).toEqual([{ text: 'Radon elevated — 4.3 pCi/L', tile: null, id: 'radon:4' }]);
		putStates(haState('sensor.test_radon', '100', { unit_of_measurement: 'Bq/m³' })); // 2.7 pCi/L
		expect(alerts()).toEqual([]);
		putStates(haState('sensor.test_radon', '3.9', { unit_of_measurement: 'pCi/L' }));
		expect(alerts()).toEqual([]);
	});

	it('names the AQI band', () => {
		const aqi = (v: string) => putStates(haState('sensor.test_outdoor_aqi', v));
		aqi('124');
		expect(alerts()).toEqual([]);
		aqi('130');
		expect(alerts()).toEqual([{ text: 'Air quality poor — AQI 130', tile: 'aqi', id: 'aqi:5' }]);
		aqi('150');
		expect(alerts()[0].text).toBe('Air quality unhealthy — AQI 150');
		aqi('199.6');
		expect(alerts()[0].text).toBe('Air quality unhealthy — AQI 200');
		aqi('200');
		expect(alerts()[0]).toEqual({ text: 'Air quality very unhealthy — AQI 200', tile: 'aqi', id: 'aqi:8' });
	});

	it('stacks several alerts, life safety first', () => {
		putStates(
			haState('sensor.test_co_upstairs', '30'),
			haState('binary_sensor.test_leak_garage', 'on'),
			haState('sensor.test_outdoor_aqi', '160')
		);
		expect(alerts().map((a) => a.id.split(':')[0])).toEqual(['co', 'leak', 'aqi']);
	});
});

describe('closure', () => {
	beforeEach(() => setup({ now: NOW }));
	const FRONT = 'binary_sensor.test_front_door';
	const GARAGE = 'cover.test_garage_door';

	it('is null when no door reports', () => {
		expect(closure()).toBeNull();
	});

	it('says all closed', () => {
		putStates(haState(FRONT, 'off'), haState(GARAGE, 'closed'));
		expect(closure()).toEqual({ text: 'All doors closed', open: false, names: null });
	});

	it('lists open doors, and counts a cover mid-travel as open', () => {
		putStates(
			haState(FRONT, 'on', { friendly_name: 'Front Door Door' }),
			haState(GARAGE, 'opening', { friendly_name: 'Garage Door' })
		);
		expect(closure()).toEqual({
			text: 'Front Door and Garage Door still open',
			open: true,
			names: 'Front Door and Garage Door'
		});
	});

	it('treats unavailable as closed (skipped)', () => {
		putStates(haState(FRONT, 'unavailable'), haState(GARAGE, 'closed'));
		expect(closure()).toEqual({ text: 'All doors closed', open: false, names: null });
		putStates(haState(FRONT, 'unavailable'), haState(GARAGE, 'unknown'));
		expect(closure()).toBeNull();
	});
});

describe('commute', () => {
	const cfg = {
		entities: {
			commuteSensor: 'sensor.test_commute',
			workdaySensor: 'binary_sensor.test_workday',
			commutePresence: 'person.test_one'
		}
	};
	beforeEach(() => setup({ now: NOW, config: cfg }));

	function put(workday: string, presence: string, min = '22.6') {
		putStates(
			haState('sensor.test_commute', min, {
				friendly_name: 'Test Office',
				icon: 'mdi:briefcase',
				route: 'Test Road'
			}),
			haState('binary_sensor.test_workday', workday),
			haState('person.test_one', presence)
		);
	}

	it('reports minutes, route and icon on a workday with someone home', () => {
		put('on', 'home');
		expect(commute()).toEqual({ text: '23 min to Test Office', route: 'Test Road', icon: 'briefcase' });
	});

	it('is null off a workday, when nobody is home, or without a reading', () => {
		put('off', 'home');
		expect(commute()).toBeNull();
		put('on', 'not_home');
		expect(commute()).toBeNull();
		put('on', 'home', 'unavailable');
		expect(commute()).toBeNull();
	});

	it('works without the workday and presence sensors configured', () => {
		setup({ now: NOW, config: { entities: { commuteSensor: 'sensor.test_commute' } } });
		putStates(haState('sensor.test_commute', '10', { friendly_name: 'Test School' }));
		expect(commute()).toEqual({ text: '10 min to Test School', route: null, icon: null });
	});
});

describe('bird', () => {
	const ID = 'sensor.test_bird';
	beforeEach(() => setup({ now: NOW, config: { entities: { birdnetSensor: ID } } }));

	function put(state: string, attrs: Record<string, unknown> = {}) {
		putStates(
			haState(ID, state, {
				CommonName: 'Test Wren',
				ScientificName: 'Testus wrenus',
				Confidence: 0.874,
				sourceName: 'Back Yard Back',
				BirdImage: { URL: 'http://127.0.0.1/test-wren.jpg' },
				...attrs
			})
		);
	}

	it('builds the card with a 12 hour time and a percent confidence', () => {
		put('2026-03-11T18:30:00Z');
		expect(bird()).toEqual({
			name: 'Test Wren',
			sci: 'Testus wrenus',
			when: '12:30 PM',
			source: 'Back Yard',
			image: 'http://127.0.0.1/test-wren.jpg',
			confidence: 87
		});
	});

	it('takes a percent confidence as is', () => {
		put('2026-03-11T18:30:00Z', { Confidence: 87.4 });
		expect(bird()?.confidence).toBe(87);
		put('2026-03-11T18:30:00Z', { Confidence: undefined });
		expect(bird()?.confidence).toBeNull();
	});

	it('drops a stale bird, a bird from the future, and an unnamed one', () => {
		put('2026-03-11T06:30:00Z'); // 12.5 hours old
		expect(bird()).toBeNull();
		put('2026-03-11T21:30:00Z'); // 2.5 hours ahead
		expect(bird()).toBeNull();
		put('2026-03-11T18:30:00Z', { CommonName: '' });
		expect(bird()).toBeNull();
		put('unknown');
		expect(bird()).toBeNull();
	});

	it('is null with no sensor', () => {
		setup({ now: NOW });
		expect(bird()).toBeNull();
	});
});

describe('cleanName', () => {
	it('drops repeated words', () => {
		expect(cleanName('Side Door Door')).toBe('Side Door');
		expect(cleanName('Garage Door Opener Garage')).toBe('Garage Door Opener');
		expect(cleanName('')).toBe('');
	});
});
