// Synthetic, fully populated viewmodels for the R5 scratch harness.
// Nothing here is real household data. Deleted with the fixture route.
import type { ActNowItem, ActNowPaint, AgendaItem, Bird, EmergencyItem, PaintRow, TierPaint, Viewmodel } from '#lib/types.ts';

const STRINGS: Record<string, string> = {
	locale: 'en-US',
	nextOut: 'NEXT OUT THE DOOR',
	firstUpTomorrow: 'FIRST UP TOMORROW',
	today: 'TODAY',
	thenToday: 'THEN TODAY',
	takeWithYou: 'TAKE WITH YOU',
	tomorrow: 'TOMORROW',
	overnight: 'OVERNIGHT',
	powerToday: 'POWER TODAY',
	waterToday: 'WATER TODAY',
	gasToday: 'GAS TODAY',
	rainToday: 'RAIN TODAY',
	temperature: 'TEMPERATURE',
	airQuality: 'AIR QUALITY',
	outside: 'outside',
	inside: 'inside',
	sunrise: 'SUNRISE',
	sunset: 'SUNSET',
	railIn: 'IN',
	railOut: 'OUT',
	allDay: 'ALL DAY',
	firstUp: 'FIRST UP',
	now: 'NOW',
	insideWord: 'INSIDE',
	outsideWord: 'OUTSIDE',
	nothingElse: 'Nothing else today',
	nothingScheduled: 'Nothing scheduled',
	nothingPlanned: 'Nothing scheduled',
	chanceOfRain: 'chance of rain',
	peaks: 'peaks',
	inMinTpl: 'in {m} min',
	inHmTpl: 'in {h} h {m} min',
	dataOldTpl: 'data {m} min old',
	moreAlertsTpl: '+{n} more',
	latestBird: 'LATEST BIRD',
	beforeBed: 'BEFORE BED'
};

const TZ = 'America/Denver';

/** Percent bar heights, the 1.x rule (6 to 100), so the fixture draws what the server would. */
function pct(values: number[]): number[] {
	const max = Math.max(...values, 0.001);
	return values.map((v) => Math.max(6, Math.round((v / max) * 100)));
}

/** What the server's `layout.*.agenda` holds: the clock, or the localised all-day word with the flag. */
function paintRows(rows: AgendaItem[]): PaintRow[] {
	return rows.map((r) =>
		r.time === 'all day'
			? { time: STRINGS.allDay, name: r.name, allDay: true }
			: { time: r.time, name: r.name, allDay: false }
	);
}

function sizeSuffix(longest: number, long: number, xlong: number): string {
	return longest > xlong ? ' xlong' : longest > long ? ' long' : '';
}

/** `layout.emergency` by the type comment: rows-N (N capped at 8), long over 26 characters, xlong over 40. */
function emergencyPaint(items: EmergencyItem[]): TierPaint {
	const longest = Math.max(0, ...items.map((i) => i.text.length));
	return { classes: `rows-${Math.min(items.length, 8)}${sizeSuffix(longest, 26, 40)}` };
}

/** `layout.actNow` by the type comment: the first `maxAlerts` lines, a "+N more" line, rows-N, long over 30, xlong over 46. */
function actNowPaint(items: ActNowItem[], maxAlerts: number, moreTpl: string): ActNowPaint {
	const lines = items.slice(0, maxAlerts).map((i) => ({ id: i.id, text: i.text }));
	const left = items.length - lines.length;
	const more = left > 0 ? moreTpl.replace('{n}', String(left)) : null;
	const longest = Math.max(0, ...lines.map((l) => l.text.length));
	return {
		lines,
		more,
		classes: `rows-${lines.length + (more ? 1 : 0)}${sizeSuffix(longest, 30, 46)}`
	};
}

const NBSP_DOT = '\u00a0·\u00a0';

const POWER = [0.3, 0.3, 0.3, 0.3, 0.4, 0.9, 1.6, 2.4, 1.4, 1.1, 0.8, 0.7, 0.9, 1.4];
const WATER = [0, 0, 0, 1, 0, 6, 22, 31, 12, 4, 3, 5, 9, 7];

const BIRD: Bird = {
	name: 'Mountain Chickadee',
	sci: 'Poecile gambeli',
	when: '6:12 AM',
	source: 'Backyard feeder',
	image: null,
	confidence: 88
};

function base(): Viewmodel {
	const now = new Date();
	const dateLine = new Intl.DateTimeFormat('en-US', {
		timeZone: TZ,
		weekday: 'long',
		day: 'numeric',
		month: 'long'
	})
		.format(now)
		.replace(/,/g, '')
		.toUpperCase();
	return {
		generatedAt: now.toISOString(),
		tz: TZ,
		haOk: true,
		locale: 'en-US',
		hour12: true,
		strings: { ...STRINGS },
		dayparts: {
			morningStart: '05:30',
			morningEnd: '09:30',
			eveningStart: '16:30',
			eveningEnd: '22:30',
			dayShows: 'ambient'
		},
		alerts: [],
		maxAlerts: 3,
		rail: { sunrise: '6:14', sunset: '8:21', tempIn: 71, tempOut: 63 },
		morning: {
			countdown: {
				label: 'NEXT OUT THE DOOR',
				clock: '7:40',
				leaveISO: new Date(now.getTime() + 48 * 60000).toISOString(),
				name: 'Alex — school run'
			},
			agenda: [
				{ time: 'all day', name: 'Test Holiday' },
				{ time: '8:30', name: 'Standup' },
				{ time: '1:00', name: 'Dentist — Alex' },
				{ time: '6:15', name: 'Soccer pickup' }
			],
			advice: "Jacket — it's 54° out.\nUmbrella too, rain from 3.",
			temperature: { out: 54, in: 68 },
			aqi: { out: 42, in: 18 },
			rain: { prob: 70, peak: '3pm' },
			power: { total: 5.6, unit: 'kWh', nowKw: 1.4, hours: POWER },
			bins: 'Bins out tonight: trash & recycling',
			commute: { text: '23 min to work', route: 'via Main St', icon: 'car' },
			bird: BIRD
		},
		evening: {
			tomorrowName: 'TUESDAY',
			agenda: [
				{ time: '7:15', name: 'Swim — Alex' },
				{ time: '9:00', name: 'Quarterly review' },
				{ time: '12:30', name: 'Lunch w/ Robin' },
				{ time: '5:45', name: 'Piano' }
			],
			prep: 'Early start — swim bag by the door.\nBins go out tonight.',
			bird: BIRD,
			overnight: { main: 'Clear, low 58°', sub: 'windows can stay open', alert: false },
			tomorrow: { main: '61° → 79°', sub: 'AQI 38 · pollen moderate' },
			power: { total: 18.4, unit: 'kWh', hours: POWER },
			water: { total: 112, unit: 'gal', hours: WATER },
			gas: { value: 0.4, unit: 'therm' }
		},
		night: {
			tempIn: 71,
			tempOut: 58,
			condition: 'Storms passing through until 2',
			closure: { text: 'All doors closed', open: false, names: null },
			bird: BIRD,
			firstUp: 'FIRST UP 6:45 · SWIM'
		},
		ambient: {
			tempOut: 54,
			humidity: 41,
			windSpeed: 7,
			windUnit: 'mph',
			tempUnit: '°F',
			tempIn: 68,
			condition: 'Partly cloudy',
			next: { text: '8:30 AM · Standup', start: now.toISOString(), allDay: false }
		},
		tiers: { emergency: [], actNow: [] },
		screen: 'morning',
		layout: {
			compact: 0,
			classes: 'screen',
			uiScale: 1,
			dateLine,
			morning: {
				powerBars: pct(POWER),
				powerTotal: '5.6',
				powerNow: 'NOW 1.4 KW',
				axisStart: '12A',
				commuteIconPath: 'M5 11L6.5 6.5H17.5L19 11M17.5 16A1.5 1.5 0 0 1 16 14.5A1.5 1.5 0 0 1 17.5 13A1.5 1.5 0 0 1 19 14.5A1.5 1.5 0 0 1 17.5 16M6.5 16A1.5 1.5 0 0 1 5 14.5A1.5 1.5 0 0 1 6.5 13A1.5 1.5 0 0 1 8 14.5A1.5 1.5 0 0 1 6.5 16M18.92 6C18.72 5.42 18.16 5 17.5 5H6.5C5.84 5 5.28 5.42 5.08 6L3 12V20A1 1 0 0 0 4 21H5A1 1 0 0 0 6 20V19H18V20A1 1 0 0 0 19 21H20A1 1 0 0 0 21 20V12L18.92 6Z',
				tempAlerting: false,
				aqiAlerting: false,
				tempOut: '54°',
				tempIn: '68°',
				aqiOut: '42',
				aqiIn: '18',
				rainProb: '70%',
				rainCaption: 'peaks 3pm',
				railParts: ['SUNRISE 6:14', 'SUNSET 8:21'],
				agenda: []
			},
			evening: {
				powerBars: pct(POWER),
				waterBars: pct(WATER),
				powerTotal: '18.4',
				waterTotal: '112',
				gasTotal: '0.4',
				axisStart: '12A',
				axisEnd: '1P',
				overnightAlerting: false,
				railParts: ['71° IN', '63° OUT'],
				heading: 'TOMORROW · TUESDAY',
				agenda: [],
				overnightSize: ''
			},
			night: { tempsLine: `71° INSIDE${NBSP_DOT}58° OUTSIDE` },
			ambient: {
				temp: '54°',
				tempSize: '',
				wind: '7 mph',
				windLabel: 'WIND',
				humidity: '41%',
				humidityLabel: 'HUMIDITY',
				inside: '68° inside',
				condition: 'Partly cloudy',
				nextLabel: 'NEXT',
				next: '8:30 AM · Standup',
				railParts: ['SUNRISE 6:14', 'SUNSET 8:21']
			},
			emergency: { classes: 'rows-0' },
			actNow: { lines: [], more: null, classes: 'rows-0' }
		}
	};
}

/** Fill the agenda paint rows from the agenda arrays, as the server does. Call after the agendas are final. */
function paintAgendas(vm: Viewmodel): void {
	vm.layout.morning.agenda = paintRows(vm.morning.agenda);
	vm.layout.evening.agenda = paintRows(vm.evening.agenda);
}

const LONG = 'Extraordinarily long synthetic event name that keeps going well past any sensible width ';

export function buildFixture(variant: string | null): Viewmodel {
	const vm = base();
	if (variant === 'empty') {
		vm.haOk = false;
		vm.rail = { sunrise: null, sunset: null, tempIn: null, tempOut: null };
		vm.morning = {
			countdown: { label: 'TODAY', clock: '—', leaveISO: null, name: '' },
			agenda: [],
			advice: '',
			temperature: { out: null, in: null },
			aqi: { out: null, in: null },
			rain: { prob: 0, peak: null },
			power: { total: null, unit: 'kWh', nowKw: null, hours: [] },
			bins: null,
			commute: null,
			bird: null
		};
		vm.evening = {
			tomorrowName: '',
			agenda: [],
			prep: null,
			bird: null,
			overnight: { main: '', sub: '', alert: false },
			tomorrow: { main: '—', sub: '' },
			power: { total: null, unit: 'kWh', hours: [] },
			water: { total: null, unit: 'gal', hours: [] },
			gas: null
		};
		vm.night = { tempIn: null, tempOut: null, condition: null, closure: null, bird: null, firstUp: null };
		vm.ambient = {
			tempOut: null,
			humidity: null,
			windSpeed: null,
			windUnit: 'mph',
			tempUnit: '°F',
			tempIn: null,
			condition: null,
			next: null
		};
		vm.layout.morning = {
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
			rainProb: '—',
			rainCaption: 'chance of rain',
			railParts: [],
			agenda: []
		};
		vm.layout.evening = {
			powerBars: [],
			waterBars: [],
			powerTotal: '—',
			waterTotal: '—',
			gasTotal: null,
			axisStart: '12A',
			axisEnd: '12A',
			overnightAlerting: false,
			railParts: [],
			heading: 'TOMORROW',
			agenda: [],
			overnightSize: ''
		};
		vm.layout.night = { tempsLine: '' };
		vm.layout.ambient = {
			temp: '—',
			tempSize: '',
			wind: '—',
			windLabel: 'WIND',
			humidity: '—',
			humidityLabel: 'HUMIDITY',
			inside: null,
			condition: null,
			nextLabel: 'NEXT',
			next: null,
			railParts: []
		};
	} else if (variant === 'actnow') {
		vm.tiers.actNow = [
			{ id: 'a1', kind: 'sensor_unavailable', text: 'Sensor unavailable: garage leak', entity: 'binary_sensor.test_garage_leak', place: 'garage' },
			{ id: 'a2', kind: 'radon', text: 'Radon elevated: 4.6 pCi/L' },
			{ id: 'a3', kind: 'humidity_high', text: 'Humidity high: basement 71%', place: 'basement' },
			{ id: 'a4', kind: 'aqi', text: 'Air quality poor: AQI 156' }
		];
		vm.layout.actNow = actNowPaint(vm.tiers.actNow, vm.maxAlerts, vm.strings.moreAlertsTpl);
		vm.layout.morning.aqiAlerting = true;
		vm.layout.evening.overnightAlerting = true;
		vm.evening.overnight.alert = true;
		vm.night.closure = { text: 'Garage still open', open: true, names: 'Garage' };
	} else if (variant === 'actnow1') {
		vm.tiers.actNow = [{ id: 'a1', kind: 'radon', text: 'Radon elevated: 4.6 pCi/L' }];
		vm.layout.actNow = actNowPaint(vm.tiers.actNow, vm.maxAlerts, vm.strings.moreAlertsTpl);
	} else if (variant === 'emergency') {
		vm.tiers.emergency = [
			{ id: 'e1', kind: 'leak', text: 'Leak detected: garage', entity: 'binary_sensor.test_garage_leak', place: 'garage' },
			{ id: 'e2', kind: 'smoke', text: 'Smoke detected: kitchen', entity: 'binary_sensor.test_kitchen_smoke', place: 'kitchen' }
		];
		vm.layout.emergency = emergencyPaint(vm.tiers.emergency);
	} else if (variant === 'emergency8') {
		vm.tiers.emergency = [
			{ id: 'e1', kind: 'leak', text: 'Leak detected: garage', entity: 'binary_sensor.test_leak_garage', place: 'garage' },
			{ id: 'e2', kind: 'leak', text: 'Leak detected: water meter', entity: 'binary_sensor.test_leak_meter', place: 'water meter' },
			{ id: 'e3', kind: 'co', text: 'Carbon monoxide 31 ppm: upstairs', entity: 'sensor.test_co_upstairs', place: 'upstairs' },
			{ id: 'e4', kind: 'smoke', text: 'Smoke detected: kitchen', entity: 'binary_sensor.test_smoke_kitchen', place: 'kitchen' },
			{ id: 'e5', kind: 'smoke', text: 'Smoke detected: hallway outside the main bedroom', entity: 'binary_sensor.test_smoke_hall', place: 'hallway outside the main bedroom' },
			{ id: 'e6', kind: 'leak', text: 'Leak detected: laundry room washing machine drain pan', entity: 'binary_sensor.test_leak_laundry', place: 'laundry room washing machine drain pan' },
			{ id: 'e7', kind: 'co', text: 'Carbon monoxide 44 ppm: basement', entity: 'sensor.test_co_basement', place: 'basement' },
			{ id: 'e8', kind: 'smoke', text: 'Smoke detected: attic', entity: 'binary_sensor.test_smoke_attic', place: 'attic' }
		];
		vm.layout.emergency = emergencyPaint(vm.tiers.emergency);
	} else if (variant === 'long') {
		vm.morning.countdown.name = `Alex — ${LONG}`;
		vm.morning.agenda = [
			{ time: '8:30', name: LONG },
			{ time: '12:30', name: LONG },
			{ time: 'all day', name: LONG },
			{ time: '11:45', name: LONG }
		];
		vm.morning.advice = `Heavy winter coat and gloves, ${LONG.slice(0, 30)}\nUmbrella too, rain likely from late afternoon until well after dark`;
		vm.morning.bins = `Bins out tonight: ${LONG}`;
		vm.morning.commute = { text: `${LONG}`, route: 'via a very long synthetic route name', icon: 'car' };
		vm.morning.power.total = 1234.5;
		vm.morning.bird = { ...BIRD, name: `${BIRD.name} ${LONG}`, image: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' };
		vm.layout.morning.powerTotal = '1235';
		vm.layout.morning.powerBars = pct(Array.from({ length: 24 }, (_, i) => (i % 5) + 1));
		vm.layout.morning.powerNow = 'NOW 12.3 KW';
		vm.evening.tomorrowName = 'WEDNESDAY AFTERNOON';
		vm.evening.agenda = [
			{ time: '12:30', name: LONG },
			{ time: '10:45', name: LONG },
			{ time: 'all day', name: LONG },
			{ time: '11:15', name: LONG }
		];
		vm.evening.prep = `${LONG}\n${LONG}`;
		vm.evening.overnight = { main: 'Thunderstorms, low 58° and gusty', sub: LONG, alert: false };
		vm.evening.tomorrow = { main: '-12° → 104°', sub: LONG };
		vm.evening.gas = { value: 12.34, unit: 'therm' };
		vm.layout.evening.powerBars = pct(Array.from({ length: 24 }, (_, i) => (i % 7) + 1));
		vm.layout.evening.waterBars = pct(Array.from({ length: 24 }, (_, i) => (i % 3) + 1));
		vm.layout.evening.powerTotal = '1235';
		vm.layout.evening.waterTotal = '1234';
		vm.layout.evening.gasTotal = '12.3';
		vm.night.condition = LONG;
		vm.night.closure = { text: `Still open: ${LONG}`, open: true, names: LONG };
		vm.night.firstUp = `FIRST UP 6:45 · ${LONG}`;
		vm.night.bird = { ...BIRD, name: `${BIRD.name} ${LONG}` };
		vm.ambient.tempOut = -12;
		vm.ambient.next = { text: `8:30 AM · ${LONG}`, start: vm.generatedAt, allDay: false };

		// Paint strings: very long in every field.
		const L = vm.layout;
		L.morning.tempOut = '-12°';
		L.morning.tempIn = '104°';
		L.morning.aqiOut = '999';
		L.morning.aqiIn = '1234';
		L.morning.rainProb = '100%';
		L.morning.rainCaption = 'peaks 11pm and keeps going well past any sensible width';
		L.morning.railParts = ['SUNRISE 10:59 AM and then some', 'SUNSET 12:59 PM and then some'];
		L.evening.railParts = ['-12° INSIDE the very long synthetic room', '104° OUT in the very long synthetic yard'];
		L.evening.heading = 'TOMORROW · WEDNESDAY AFTERNOON';
		L.evening.overnightSize = 'xlong';
		L.night.tempsLine = `-12° INSIDE${NBSP_DOT}104° OUTSIDE${NBSP_DOT}AND STILL GOING WELL PAST ANY SENSIBLE WIDTH`;
		L.ambient = {
			temp: '-12°',
			tempSize: 'wide',
			wind: '104 mph',
			windLabel: 'WIND',
			humidity: '100%',
			humidityLabel: 'HUMIDITY',
			inside: '-12° inside',
			condition: 'Thunderstorms with heavy rain and gusty winds',
			nextLabel: 'NEXT',
			next: vm.ambient.next.text,
			railParts: ['SUNRISE 10:59 AM and then some', 'SUNSET 12:59 PM and then some']
		};
	}
	paintAgendas(vm);
	return vm;
}
