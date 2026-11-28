/**
 * Add-on options mapper. Ported from `optionsToConfig` in `legacy/server.js`:
 * `/data/options.json` is flat snake_case (see `config.yaml`) and is mapped to
 * the nested config shape. Row R10 extends this with the v2 keys.
 */

import type { AddonOptions, RawConfig, Screen } from '#lib/types.ts';

export function optionsToConfig(o: AddonOptions): RawConfig {
	const s = (v: unknown): string | null =>
		typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
	return {
		port: o.port ?? 8090,
		haUrl: null,
		entities: {
			weather: s(o.weather_entity),
			outdoorWeather: s(o.outdoor_weather_entity),
			sun: 'sun.sun',
			indoorTemp: s(o.indoor_temp_entity),
			outdoorAqi: s(o.outdoor_aqi_entity),
			indoorAqi: s(o.indoor_aqi_entity),
			energyToday: s(o.energy_today_entity),
			waterToday: s(o.water_today_entity),
			gasTotal: s(o.gas_total_entity),
			familyCalendar: s(o.family_calendar),
			binsSource: s(o.bins_source),
			nwsAlertEntity: s(o.nws_alert_entity),
			leakSensors: (o.leak_sensors || []).map(s).filter(Boolean),
			coSensors: (o.co_sensors || []).map(s).filter(Boolean),
			radonSensor: s(o.radon_sensor),
			doorSensors: (o.door_sensors || []).map(s).filter(Boolean),
			garageDoors: (o.garage_doors || []).map(s).filter(Boolean),
			birdnetSensor: s(o.birdnet_sensor),
			commuteSensor: s(o.commute_sensor),
			workdaySensor: s(o.workday_sensor),
			commutePresence: s(o.commute_presence)
		},
		dayparts: {
			morningStart: o.morning_start ?? '05:30',
			morningEnd: o.morning_end ?? '09:30',
			eveningStart: o.evening_start ?? '16:30',
			eveningEnd: o.evening_end ?? '22:30',
			// 1.x default, kept for add-on installs. The v2 default for JSON configs is 'ambient'.
			dayShows: (o.day_shows ?? 'evening') as Screen
		},
		prepBufferMin: o.prep_buffer_min ?? 15,
		aqiAlertThreshold: o.aqi_alert_threshold ?? 125,
		coAlertPpm: o.co_alert_ppm ?? 9,
		radonAlertPciL: o.radon_alert_pci_l ?? 4,
		maxAlerts: o.max_alerts ?? 3,
		birdMaxAgeHours: o.bird_max_age_hours ?? 12,
		rainProbThreshold: o.rain_prob_threshold ?? 40,
		gasThermsPerFt3: o.gas_therms_per_ft3 ?? 0.01037,
		language: s(o.language),
		timeFormat: String(o.time_format ?? 'auto'),
		nws: { enabled: o.nws_alerts ?? true, userAgent: o.nws_user_agent ?? 'day-board-addon' }
	};
}
