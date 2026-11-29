// Synthetic Home Assistant worlds for the Sideboard mock (test/mock-ha.mjs).
//
// One baseline builder plus a small override per scenario. Everything is a pure
// function of (scenario name, "now" in ms): no randomness, no clock reads, so two
// servers polling a second apart see identical data. Nothing here is real
// household data: every id starts with `test_` and every name is invented.
//
// The `given` text of each scenario in scripts/expectations.json is the spec for
// the matching override below. Scenarios that are not in that file (`parity-*`,
// `emergency-multi`, `actnow-multi`) serve the parity run and later rows.

export const TZ = 'America/Denver';
const MIN = 60000;
const HOUR = 3600000;
const DAY = 86400000;

// ------------------------------------------------------------- time helpers

const dtfCache = new Map();
function dtf(tz, opts) {
  const key = tz + JSON.stringify(opts);
  if (!dtfCache.has(key)) dtfCache.set(key, new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts }));
  return dtfCache.get(key);
}

export function tzParts(ms, tz = TZ) {
  const p = {};
  for (const { type, value } of dtf(tz, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(new Date(ms))) p[type] = value;
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour === 24 ? 0 : +p.hour, mi: +p.minute, s: +p.second };
}

/** Offset of the zone from UTC at `ms`, in minutes (west is negative). */
export function tzOffsetMin(ms, tz = TZ) {
  const part = dtf(tz, { timeZoneName: 'longOffset' }).formatToParts(new Date(ms))
    .find(x => x.type === 'timeZoneName');
  const m = part.value.match(/GMT([+-])(\d{2}):(\d{2})/);
  return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0;
}

/** Wall-clock time in `tz` to a UTC instant in ms. */
export function localToMs(y, mo, d, h, mi, tz = TZ) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let ms = guess - tzOffsetMin(guess, tz) * MIN;
  ms = guess - tzOffsetMin(ms, tz) * MIN;
  return ms;
}

const pad = n => String(n).padStart(2, '0');
export const isoHA = ms => new Date(ms).toISOString().replace('Z', '+00:00');

export function localISO(ms, tz = TZ) {
  const p = tzParts(ms, tz);
  const off = tzOffsetMin(ms, tz);
  const sign = off < 0 ? '-' : '+';
  const a = Math.abs(off);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

/** { y, mo, d } of the local calendar date, shifted by `n` days. */
function localDate(ms, n = 0, tz = TZ) {
  const { y, mo, d } = tzParts(ms, tz);
  const t = new Date(Date.UTC(y, mo - 1, d + n));
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
const dateStr = ({ y, mo, d }) => `${y}-${pad(mo)}-${pad(d)}`;
const atLocal = (date, hhmm) => {
  const [h, mi] = hhmm.split(':').map(Number);
  return localToMs(date.y, date.mo, date.d, h, mi);
};
export const localMidnightMs = (ms, tz = TZ) => atLocal(localDate(ms, 0, tz), '00:00');

// ------------------------------------------------------------ world builder

function entity(w, id, state, attributes = {}, age = {}) {
  const now = w.nowMs;
  const changed = age.changed ?? 40 * MIN;
  const updated = age.updated ?? 4 * MIN;
  const reported = age.reported ?? updated;
  w.entities[id] = {
    state: String(state),
    attributes,
    last_changed: isoHA(now - changed),
    last_updated: isoHA(now - updated),
    last_reported: isoHA(now - reported),
  };
}
/** All three timestamps the same, in minutes before now. */
const allAgo = min => ({ changed: min * MIN, updated: min * MIN, reported: min * MIN });

function setState(w, id, state, age) {
  const e = w.entities[id];
  if (!e) throw new Error(`scenario bug: no entity ${id}`);
  e.state = String(state);
  if (age) {
    e.last_changed = isoHA(w.nowMs - age.changed);
    e.last_updated = isoHA(w.nowMs - age.updated);
    e.last_reported = isoHA(w.nowMs - age.reported);
  }
}
function remove(w, id) {
  if (!w.entities[id]) throw new Error(`scenario bug: no entity ${id}`);
  delete w.entities[id];
}

function timed(summary, startMs, minutes = 60) {
  return { summary, startMs, endMs: startMs + minutes * MIN };
}
function allDay(summary, date) {
  return { summary, allDay: true, date: dateStr(date), startMs: atLocal(date, '00:00'), endMs: atLocal(localDate(atLocal(date, '12:00'), 1), '00:00') };
}

// Cumulative meters, from local midnight to now. Piecewise rates by local hour.
const METERS = {
  energy: { step: 5 * MIN, base: 0, rate: lh => (lh >= 6 && lh < 9 ? 1.4 : lh >= 17 && lh < 22 ? 2.1 : 0.35), digits: 3 },
  water: { step: 15 * MIN, base: 0, rate: lh => (lh >= 6 && lh < 9 ? 0.9 : lh >= 18 && lh < 21 ? 1.2 : 0.05), digits: 1, perStep: true },
  gas: { step: 30 * MIN, base: 48210, rate: lh => (lh < 7 || lh >= 18 ? 0.9 : 0.3), digits: 1, perStep: true },
};
function meterSeries(w, kind, sinceMs = -Infinity) {
  const m = METERS[kind];
  const mid = localMidnightMs(w.nowMs);
  const out = [];
  let v = m.base;
  out.push({ t: mid, v });
  for (let t = mid + m.step, i = 1; t <= w.nowMs; t += m.step, i++) {
    const lh = tzParts(t - m.step).h;
    const wobble = (i % 3) * 0.05;
    // energy rate is kW (per hour), the others are units per step
    v += m.perStep ? m.rate(lh) + wobble : (m.rate(lh) + wobble) * (m.step / HOUR);
    v = +v.toFixed(m.digits + 1);
    out.push({ t, v });
  }
  return out.filter(p => p.t >= sinceMs).map(p => ({ t: p.t, v: +p.v.toFixed(m.digits) }));
}

const E = {
  weather: 'weather.test_home',
  station: 'weather.test_station',
  sun: 'sun.sun',
  kitchenTemp: 'sensor.test_kitchen_temperature',
  kitchenHum: 'sensor.test_kitchen_humidity',
  outTemp: 'sensor.test_outdoor_temperature',
  outHum: 'sensor.test_outdoor_humidity',
  outWind: 'sensor.test_outdoor_wind',
  outAqi: 'sensor.test_outdoor_aqi',
  inAqi: 'sensor.test_kitchen_aqi',
  energy: 'sensor.test_energy_today',
  water: 'sensor.test_water_today',
  gas: 'sensor.test_gas_total',
  family: 'calendar.test_family',
  bins: 'calendar.test_bins',
  leakGarage: 'binary_sensor.test_leak_garage',
  leakMeter: 'binary_sensor.test_leak_meter',
  co: 'sensor.test_co_upstairs',
  radon: 'sensor.test_radon',
  door: 'binary_sensor.test_front_door',
  garage: 'cover.test_garage_door',
  bird: 'sensor.test_birdnet',
  commute: 'sensor.test_commute',
  workday: 'binary_sensor.test_workday',
  presence: 'person.test_person',
  nws: 'sensor.test_nws_alerts',
};
export const ENTITY_IDS = E;

export function baselineWorld(nowMs) {
  const w = { nowMs, tz: TZ, entities: {}, calendars: {}, todos: {}, hooks: {} };
  const D = 24 * 60; // minutes in a day

  // Weather. Attributes deliberately differ from the outdoor sensors (57 F, 38 %,
  // 5 mph) and from each other, so a test can tell which source the app used.
  const wx = (t, h, ws, gust) => ({
    temperature: t, temperature_unit: '°F', humidity: h, pressure: 29.9, pressure_unit: 'inHg',
    wind_speed: ws, wind_speed_unit: 'mph', wind_gust_speed: gust, wind_bearing: 220,
    visibility: 10, visibility_unit: 'mi', attribution: 'Synthetic test data', supported_features: 7,
  });
  entity(w, E.weather, 'partlycloudy', { ...wx(61, 44, 9, 12), friendly_name: 'Test Home' }, allAgo(7));
  entity(w, E.station, 'sunny', { ...wx(60, 43, 8, 14), friendly_name: 'Test Station' }, allAgo(9));

  // Sun: sunrise 06:30 and sunset 18:20 local, every day.
  const today = localDate(nowMs);
  const rises = [0, 1].map(n => atLocal(localDate(nowMs, n), '06:30'));
  const sets = [0, 1].map(n => atLocal(localDate(nowMs, n), '18:20'));
  const rise = rises.find(t => t > nowMs);
  const set = sets.find(t => t > nowMs);
  entity(w, E.sun, rises[0] <= nowMs && nowMs < sets[0] ? 'above_horizon' : 'below_horizon', {
    next_dawn: isoHA(rise - 30 * MIN), next_dusk: isoHA(set + 30 * MIN),
    next_midnight: isoHA(atLocal(localDate(nowMs, 1), '00:00')), next_noon: isoHA(atLocal(localDate(nowMs, 1), '12:00')),
    next_rising: isoHA(rise), next_setting: isoHA(set), elevation: 20.5, azimuth: 190.2, rising: false,
    friendly_name: 'Sun',
  }, allAgo(1));

  // Indoor and outdoor sensors.
  const sensor = (id, state, unit, dc, name, age, extra = {}) => entity(w, id, state, {
    ...(unit ? { unit_of_measurement: unit } : {}),
    ...(dc ? { device_class: dc } : {}),
    state_class: 'measurement', friendly_name: name, ...extra,
  }, age);
  sensor(E.kitchenTemp, 68, '°F', 'temperature', 'Test Kitchen Temperature', { changed: 25 * MIN, updated: 3 * MIN });
  sensor(E.kitchenHum, 35, '%', 'humidity', 'Test Kitchen Humidity', { changed: 25 * MIN, updated: 3 * MIN });
  sensor(E.outTemp, 57, '°F', 'temperature', 'Test Outdoor Temperature', { changed: 12 * MIN, updated: 2 * MIN });
  sensor(E.outHum, 38, '%', 'humidity', 'Test Outdoor Humidity', { changed: 12 * MIN, updated: 2 * MIN });
  sensor(E.outWind, 5, 'mph', 'wind_speed', 'Test Outdoor Wind', { changed: 8 * MIN, updated: 2 * MIN });
  sensor(E.outAqi, 40, null, 'aqi', 'Test Outdoor AQI', { changed: 55 * MIN, updated: 5 * MIN });
  sensor(E.inAqi, 12, null, 'aqi', 'Test Kitchen AQI', { changed: 55 * MIN, updated: 5 * MIN });

  // Safety sensors. Binary sensors report only on change, so theirs are old.
  const binary = (id, state, dc, name, min) => entity(w, id, state, { device_class: dc, friendly_name: name }, allAgo(min));
  binary(E.leakGarage, 'off', 'moisture', 'Test Leak Garage', 3 * D);
  binary(E.leakMeter, 'off', 'moisture', 'Test Leak Meter', 5 * D);
  entity(w, E.co, 0, {
    unit_of_measurement: 'ppm', device_class: 'carbon_monoxide', state_class: 'measurement',
    friendly_name: 'Test CO Upstairs',
  }, allAgo(5));
  sensor(E.radon, 1.2, 'pCi/L', null, 'Test Radon', { changed: 30 * MIN, updated: 30 * MIN });
  binary(E.door, 'off', 'door', 'Test Front Door', 2 * 60);
  entity(w, E.garage, 'closed', { device_class: 'garage', friendly_name: 'Test Garage Door', supported_features: 3 }, allAgo(4 * 60));

  // Meters (their history comes from meterSeries, so states and history agree).
  const last = kind => { const s = meterSeries(w, kind); return s[s.length - 1]; };
  for (const [id, kind, unit, dc, name] of [
    [E.energy, 'energy', 'kWh', 'energy', 'Test Energy Today'],
    [E.water, 'water', 'gal', 'water', 'Test Water Today'],
    [E.gas, 'gas', 'ft³', 'gas', 'Test Gas Total'],
  ]) {
    const p = last(kind);
    entity(w, id, p.v, {
      unit_of_measurement: unit, device_class: dc, state_class: 'total_increasing', friendly_name: name,
    }, { changed: w.nowMs - p.t, updated: w.nowMs - p.t, reported: w.nowMs - p.t });
  }

  // Calendars: one event later today (next half hour that is 2.5 h or more away),
  // and a bins collection tomorrow morning whose summary says recycling.
  const later = Math.ceil((nowMs + 150 * MIN) / (30 * MIN)) * 30 * MIN;
  w.calendars[E.family] = [timed('Team practice', later)];
  w.calendars[E.bins] = [timed('Recycling collection', atLocal(localDate(nowMs, 1), '06:30'))];
  for (const id of [E.family, E.bins]) {
    entity(w, id, 'off', { message: '', all_day: false, friendly_name: id === E.family ? 'Test Family' : 'Test Bins', offset_reached: false }, allAgo(6 * 60));
  }
  w.todos['todo.test_bins'] = [{ summary: 'Put bins out: recycling', uid: 'test-todo-1', status: 'needs_action', due: dateStr(localDate(nowMs, 1)) }];
  entity(w, 'todo.test_bins', 1, { friendly_name: 'Test Bins To Do', supported_features: 15 }, allAgo(24 * 60));

  // Entities nobody configured: the app must ignore them.
  entity(w, 'light.test_lamp', 'on', { friendly_name: 'Test Lamp', brightness: 128 }, allAgo(90));
  entity(w, 'sensor.test_unrelated_power', 123, { unit_of_measurement: 'W', device_class: 'power', friendly_name: 'Test Unrelated Power' }, allAgo(1));

  return w;
}

// ---------------------------------------------------------------- scenarios

const aqiBad = w => setState(w, E.outAqi, 160);
const radonHigh = w => setState(w, E.radon, 6.1);
const leakOn = (id, min = 3) => w => setState(w, id, 'on', { changed: min * MIN, updated: min * MIN, reported: min * MIN });

/** Tonight's rain and thunderstorm for the rich scenario, by local hour of day. */
function richHourly(entry, lh) {
  if (lh === 20 || lh === 21 || lh === 2) Object.assign(entry, { condition: 'rainy', precipitation_probability: 70, precipitation: 1.2 });
  if (lh === 22 || lh === 23 || lh === 0 || lh === 1) Object.assign(entry, { condition: 'lightning-rainy', precipitation_probability: 85, precipitation: 2.4 });
}

// A 1x1 PNG as a data URI: a bird image that really loads with no network.
const TEST_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** The night lines other than Act now: an open door, tonight's rain, an event tomorrow and the latest bird. */
function nightWithBird(w) {
  const n = w.nowMs;
  setState(w, E.door, 'on');
  w.hooks.hourly = richHourly;
  w.calendars[E.family] = [timed('Soccer match', atLocal(localDate(n, 1), '10:30'), 90)];
  entity(w, E.bird, isoHA(n - 30 * MIN), {
    CommonName: 'House Finch', ScientificName: 'Haemorhous mexicanus', Confidence: 0.87,
    sourceName: 'test yard mic', BirdImage: { URL: TEST_PNG },
    friendly_name: 'Test Birdnet',
  }, allAgo(30));
}

export const SCENARIOS = {
  baseline: { apply() {} },
  'leak-on': { apply: leakOn(E.leakGarage) },
  'co-high': { apply: w => setState(w, E.co, 35, allAgo(1)) },
  'leak-entity-missing': { apply: w => remove(w, E.leakGarage) },
  'leak-entity-unavailable': { apply: w => setState(w, E.leakGarage, 'unavailable') },
  'co-unknown': { apply: w => setState(w, E.co, 'unknown') },
  'co-silent': { apply: w => setState(w, E.co, 0, allAgo(30 * 60)) },
  'leak-binary-quiet': {
    apply: w => { for (const id of [E.leakGarage, E.leakMeter]) setState(w, id, 'off', allAgo(60 * 24 * 60)); },
  },
  'radon-high': { apply: radonHigh },
  'humidity-high': { apply: w => setState(w, E.kitchenHum, 72) },
  'house-cold': { apply: w => setState(w, E.kitchenTemp, 49) },
  'aqi-bad': { apply: aqiBad },
  'door-open-night': { apply: w => setState(w, E.door, 'on') },
  'door-open-day': { apply: w => setState(w, E.door, 'on') },
  'morning-screen': { apply() {} },
  'evening-screen': { apply() {} },

  // Not in expectations.json.
  'parity-rich': {
    apply(w) {
      const n = w.nowMs;
      setState(w, E.co, 35, allAgo(1));
      leakOn(E.leakGarage)(w);
      radonHigh(w);
      aqiBad(w);
      setState(w, E.door, 'on');
      setState(w, E.garage, 'open');
      w.hooks.hourly = richHourly;
      w.hooks.daily = (entry, k) => {
        if (k === 1) Object.assign(entry, { condition: 'rainy', precipitation_probability: 60 });
      };
      w.entities[E.weather].attributes.wind_gust_speed = 35;
      const today = localDate(n), tomorrow = localDate(n, 1);
      w.calendars[E.family] = [
        timed('Dentist appointment', atLocal(today, '10:00')),
        timed('Team practice', atLocal(today, '17:30')),
        allDay('School holiday', today),
        timed('Library visit', atLocal(tomorrow, '08:30')),
        timed('Soccer match', atLocal(tomorrow, '16:00'), 90),
      ];
      // Entities that only the rich config points at.
      entity(w, E.bird, isoHA(n - 30 * MIN), {
        CommonName: 'House Finch', ScientificName: 'Haemorhous mexicanus', Confidence: 0.87,
        sourceName: 'test yard mic', BirdImage: { URL: 'https://example.test/birds/house-finch.jpg' },
        friendly_name: 'Test Birdnet',
      }, allAgo(30));
      entity(w, E.commute, 23, {
        unit_of_measurement: 'min', icon: 'mdi:briefcase', route: 'Test Parkway', friendly_name: 'Test office',
      }, { changed: 10 * MIN, updated: 10 * MIN });
      entity(w, E.workday, 'on', { friendly_name: 'Test Workday' }, allAgo(8 * 60));
      entity(w, E.presence, 'home', { friendly_name: 'Test Person', source_type: 'gps' }, allAgo(3 * 60));
      entity(w, E.nws, 2, {
        Alerts: [
          { Event: 'Wind Warning', Severity: 'Severe', Status: 'Actual', Headline: 'Wind Warning in effect', Ends: isoHA(n + 6 * HOUR), Expires: isoHA(n + 6 * HOUR) },
          { Event: 'Frost Advisory', Severity: 'Minor', Status: 'Actual', Headline: 'Frost Advisory in effect', Ends: isoHA(n + 12 * HOUR), Expires: isoHA(n + 12 * HOUR) },
        ],
        friendly_name: 'Test NWS Alerts',
      }, allAgo(15));
    },
  },
  'emergency-multi': {
    apply(w) {
      setState(w, E.co, 35, allAgo(1));
      leakOn(E.leakGarage, 2)(w);
      leakOn(E.leakMeter, 1)(w);
    },
  },
  'actnow-multi': {
    apply(w) {
      radonHigh(w);
      setState(w, E.kitchenHum, 72);
      aqiBad(w);
      setState(w, E.kitchenTemp, 49);
      setState(w, E.leakMeter, 'unavailable');
    },
  },
  // Act now with every other night line present: the latest bird (with an image; needs
  // config-rich.json, which names the bird sensor), an open door, tonight's rain for the
  // condition line and an event tomorrow for the first-up footer.
  'actnow-bird': {
    apply(w) {
      radonHigh(w);
      setState(w, E.kitchenHum, 72);
      aqiBad(w);
      setState(w, E.kitchenTemp, 49);
      setState(w, E.leakMeter, 'unavailable');
      nightWithBird(w);
    },
  },
  // The same night lines and the bird with nothing for Act now and no emergency.
  'bird-night': { apply: nightWithBird },

  // For the editor: both headline shapes (a feedreader event with one title, a sensor with a list
  // of titles, one of them over 140 characters and one that holds a link), events today and
  // tomorrow, rain tonight, and two weather alerts on the alerts sensor (a warning that earns an
  // Act now line and an advisory that does not). Needs a config that names the alerts sensor
  // (`nwsAlertEntity`) and the two feeds (`newsFeeds`).
  'editor-feeds': {
    apply(w) {
      const n = w.nowMs;
      const today = localDate(n), tomorrow = localDate(n, 1);
      w.hooks.hourly = richHourly;
      w.calendars[E.family] = [
        timed('Dentist appointment', atLocal(today, '15:30')),
        timed('Team practice', atLocal(today, '17:30')),
        timed('Library visit', atLocal(tomorrow, '08:30')),
      ];
      entity(w, 'event.test_headlines', isoHA(n - 20 * MIN), {
        title: 'Test town council approves new library hours',
        description: 'Synthetic description of the latest item.',
        link: 'https://example.test/news/library-hours',
        event_type: 'feedreader',
        friendly_name: 'Test Headlines',
      }, allAgo(20));
      entity(w, 'sensor.test_news_titles', 3, {
        titles: [
          'Test road work closes Main Street on Friday',
          `Test long headline ${'about the harvest festival '.repeat(8)}`,
          'Test story at https://example.test/x about the new bus route',
        ],
        friendly_name: 'Test News Titles',
      }, allAgo(10));
      entity(w, E.nws, 2, {
        Alerts: [
          { Event: 'Wind Warning', Severity: 'Severe', Status: 'Actual', Headline: 'Wind Warning in effect', Ends: isoHA(n + 6 * HOUR), Expires: isoHA(n + 6 * HOUR) },
          { Event: 'Frost Advisory', Severity: 'Minor', Status: 'Actual', Headline: 'Frost Advisory in effect', Ends: isoHA(n + 12 * HOUR), Expires: isoHA(n + 12 * HOUR) },
        ],
        friendly_name: 'Test NWS Alerts',
      }, allAgo(15));
    },
  },

  // For the /setup page: a wide spread of synthetic entities (several that fit each option and
  // a near miss for most), and three configured ones in trouble: the outdoor humidity sensor is
  // unavailable, the radon sensor is unknown, the garage door cover is gone. Needs config.json.
  'setup-wide': {
    apply(w) {
      setState(w, E.outHum, 'unavailable');
      setState(w, E.radon, 'unknown');
      remove(w, E.garage);
      const num = (id, state, unit, dc, name, min = 5) => entity(w, id, state, {
        ...(unit ? { unit_of_measurement: unit } : {}), ...(dc ? { device_class: dc } : {}),
        state_class: 'measurement', friendly_name: name,
      }, allAgo(min));
      const bin = (id, state, dc, name) => entity(w, id, state, {
        ...(dc ? { device_class: dc } : {}), friendly_name: name,
      }, allAgo(120));
      // Temperature, humidity, wind, air quality, meters: more of each, and wrong-class near misses.
      num('sensor.test_garage_temperature', 61, '°F', 'temperature', 'Test Garage Temperature');
      num('sensor.test_attic_temperature', 'unavailable', '°F', 'temperature', 'Test Attic Temperature');
      num('sensor.test_bedroom_humidity', 41, '%', 'humidity', 'Test Bedroom Humidity');
      num('sensor.test_roof_wind', 7, 'mph', 'wind_speed', 'Test Roof Wind');
      num('sensor.test_indoor_aqi_upstairs', 9, null, 'aqi', 'Test Upstairs AQI');
      num('sensor.test_energy_yesterday', 18.4, 'kWh', 'energy', 'Test Energy Yesterday');
      num('sensor.test_water_main', 212, 'gal', 'water', 'Test Water Main');
      num('sensor.test_gas_main', 480, 'ft³', 'gas', 'Test Gas Main');
      num('sensor.test_phone_battery', 83, '%', 'battery', 'Test Phone Battery');
      num('sensor.test_server_power', 40, 'W', 'power', 'Test Server Power');
      // Radon in both units, and a duration in minutes and one in hours.
      num('sensor.test_radon_basement', 55, 'Bq/m³', null, 'Test Radon Basement');
      num('sensor.test_commute_alt', 31, 'min', 'duration', 'Test Commute Alternate');
      num('sensor.test_travel_hours', 2, 'h', 'duration', 'Test Travel Hours');
      // Weather, calendars, a to-do list and people.
      entity(w, 'weather.test_cabin', 'cloudy', { temperature: 48, temperature_unit: '°F', friendly_name: 'Test Cabin' }, allAgo(10));
      entity(w, 'calendar.test_holidays', 'off', { message: '', friendly_name: 'Test Holidays' }, allAgo(600));
      entity(w, 'todo.test_chores', 2, { friendly_name: 'Test Chores' }, allAgo(600));
      entity(w, 'person.test_guest', 'not_home', { friendly_name: 'Test Guest', source_type: 'gps' }, allAgo(90));
      entity(w, 'device_tracker.test_phone', 'home', { friendly_name: 'Test Phone', source_type: 'router' }, allAgo(30));
      // Safety sensors and openings.
      bin('binary_sensor.test_leak_basement', 'off', 'moisture', 'Test Leak Basement');
      bin('binary_sensor.test_leak_laundry', 'unavailable', 'moisture', 'Test Leak Laundry');
      bin('binary_sensor.test_motion_hall', 'off', 'motion', 'Test Motion Hall');
      bin('binary_sensor.test_smoke_hall', 'off', 'smoke', 'Test Smoke Hall');
      bin('binary_sensor.test_smoke_kitchen', 'off', 'smoke', 'Test Smoke Kitchen');
      bin('binary_sensor.test_co_hall', 'off', 'carbon_monoxide', 'Test CO Hall');
      bin('binary_sensor.test_back_door', 'off', 'door', 'Test Back Door');
      bin('binary_sensor.test_office_window', 'off', 'window', 'Test Office Window');
      bin('binary_sensor.test_patio_opening', 'off', 'opening', 'Test Patio Opening');
      bin('binary_sensor.test_side_garage_door', 'off', 'garage_door', 'Test Side Garage Door');
      bin('binary_sensor.test_occupancy_office', 'on', 'occupancy', 'Test Office Occupancy');
      bin('binary_sensor.test_workday_school', 'on', null, 'Test School Day');
      entity(w, 'cover.test_second_garage', 'closed', { device_class: 'garage', friendly_name: 'Test Second Garage' }, allAgo(300));
      entity(w, 'cover.test_driveway_gate', 'closed', { device_class: 'gate', friendly_name: 'Test Driveway Gate' }, allAgo(300));
      entity(w, 'cover.test_living_blinds', 'open', { device_class: 'blind', friendly_name: 'Test Living Blinds' }, allAgo(300));
      // The two sensors the app reads by attribute.
      entity(w, 'sensor.test_nws_alerts', 0, { Alerts: [], friendly_name: 'Test NWS Alerts' }, allAgo(15));
      entity(w, 'sensor.test_birdnet_yard', isoHA(w.nowMs - 30 * MIN), { CommonName: 'House Finch', friendly_name: 'Test Birdnet Yard' }, allAgo(30));
    },
  },
};
export const SCENARIO_NAMES = Object.keys(SCENARIOS);

export function buildWorld(name, nowMs) {
  const sc = SCENARIOS[name];
  if (!sc) throw new Error(`unknown scenario "${name}"`);
  const w = baselineWorld(nowMs);
  sc.apply(w);
  return w;
}

// ------------------------------------------------------- response renderers

export function apiConfig() {
  return {
    latitude: 39.5, longitude: -105.0, elevation: 1600, time_zone: TZ, language: 'en',
    location_name: 'Test Home', country: 'US', currency: 'USD', version: '2026.3.0', state: 'RUNNING',
    unit_system: {
      length: 'mi', mass: 'lb', pressure: 'psi', temperature: '°F', volume: 'gal',
      wind_speed: 'mph', accumulated_precipitation: 'in',
    },
  };
}

export function renderStates(w) {
  return Object.keys(w.entities).sort().map(id => {
    const e = w.entities[id];
    return {
      entity_id: id, state: e.state, attributes: e.attributes,
      last_changed: e.last_changed, last_updated: e.last_updated, last_reported: e.last_reported,
      context: { id: 'TEST' + id.length, parent_id: null, user_id: null },
    };
  });
}

/** Events overlapping [startMs, endMs), in HA's calendar shape. Null for an unknown calendar. */
export function calendarEvents(w, id, startMs, endMs) {
  const list = w.calendars[id];
  if (!list) return null;
  return list
    .filter(e => e.startMs < endMs && e.endMs > startMs)
    .sort((a, b) => a.startMs - b.startMs)
    .map(e => (e.allDay
      ? { summary: e.summary, start: { date: e.date }, end: { date: dateStr(localDate(e.startMs + 12 * HOUR, 1)) }, description: '', location: '' }
      : { summary: e.summary, start: { dateTime: localISO(e.startMs) }, end: { dateTime: localISO(e.endMs) }, description: '', location: '' }));
}

/** `hourly`: from the top of the current hour, 72 entries. `daily`: 7 days from today. */
export function forecast(w, type) {
  const out = [];
  if (type === 'hourly') {
    const start = Math.floor(w.nowMs / HOUR) * HOUR;
    for (let i = 0; i < 72; i++) {
      const t = start + i * HOUR;
      const lh = tzParts(t).h;
      const day = lh >= 7 && lh < 19;
      const entry = {
        datetime: isoHA(t),
        condition: day ? 'sunny' : 'clear-night',
        temperature: Math.round(52 + 11 * Math.sin(((lh - 9) / 24) * 2 * Math.PI)),
        precipitation_probability: 5,
        precipitation: 0,
        humidity: 40 + (lh % 6),
        wind_speed: 6 + (lh % 4),
        uv_index: day ? Math.round(5 * Math.sin(((lh - 7) / 12) * Math.PI)) : 0,
        is_daytime: day,
      };
      w.hooks.hourly?.(entry, lh);
      out.push(entry);
    }
  } else if (type === 'daily') {
    for (let k = 0; k < 7; k++) {
      const t = atLocal(localDate(w.nowMs, k), '00:00');
      const entry = {
        datetime: isoHA(t),
        condition: 'sunny',
        temperature: 64 + (k % 3) * 2,
        templow: 38 + (k % 4),
        precipitation_probability: 10,
        precipitation: 0,
        uv_index: 5,
        wind_speed: 8,
      };
      w.hooks.daily?.(entry, k);
      out.push(entry);
    }
  } else return null;
  return out;
}

export function todoItems(w, id, status) {
  const list = w.todos[id];
  if (!list) return null;
  return status ? list.filter(i => i.status === status) : list;
}

/** `[ [ { state, last_changed } ... ] ]`, or `[]` when HA has no history for the entity. */
export function historyFor(w, id, sinceMs) {
  const kinds = { [E.energy]: 'energy', [E.water]: 'water', [E.gas]: 'gas' };
  if (kinds[id]) {
    const pts = meterSeries(w, kinds[id], sinceMs).map(p => ({ state: String(p.v), last_changed: isoHA(p.t) }));
    return [pts];
  }
  const e = w.entities[id];
  if (!e) return [];
  return [[{ state: e.state, last_changed: e.last_changed }]];
}

// ------------------------------------------------------------- description

const agoText = ms => {
  const m = Math.round(ms / MIN);
  return m >= 2880 ? `${Math.round(m / 1440)}d` : m >= 180 ? `${Math.round(m / 60)}h` : `${m}m`;
};
/** One line naming what a scenario changes relative to baseline. */
export function describeScenario(name, nowMs) {
  const base = buildWorld('baseline', nowMs);
  const w = buildWorld(name, nowMs);
  const bits = [];
  const age = (e, k) => nowMs - Date.parse(e[k]);
  for (const id of Object.keys({ ...base.entities, ...w.entities })) {
    const a = base.entities[id], b = w.entities[id];
    if (a && !b) bits.push(`${id} missing from /api/states`);
    else if (!a && b) bits.push(`${id} added (${b.state})`);
    else {
      const d = [];
      if (a.state !== b.state) d.push(`${a.state} -> ${b.state}`);
      if (JSON.stringify(a.attributes) !== JSON.stringify(b.attributes)) d.push('attributes differ');
      const ages = ['last_changed', 'last_updated', 'last_reported'].map(k => age(b, k));
      const baseAges = ['last_changed', 'last_updated', 'last_reported'].map(k => age(a, k));
      if (ages.join() !== baseAges.join()) {
        d.push(ages.every(x => x === ages[0]) ? `timestamps ${agoText(ages[0])} ago` : `timestamps reported ${agoText(ages[2])} ago`);
      }
      if (d.length) bits.push(`${id} ${d.join(', ')}`);
    }
  }
  const sig = x => JSON.stringify(x);
  for (const id of Object.keys(w.calendars)) {
    if (sig(base.calendars[id]) !== sig(w.calendars[id])) bits.push(`${id} has ${w.calendars[id].length} events`);
  }
  for (const t of ['hourly', 'daily']) {
    if (sig(forecast(base, t)) !== sig(forecast(w, t))) bits.push(`${t} forecast differs`);
  }
  return bits.length ? bits.join('; ') : 'no override (same as baseline)';
}
