/**
 * Every label and fixed word of /setup, by language. Both tables hold the same keys: the type
 * enforces it, and `setup.test.ts` checks that no Spanish string is left in English. The
 * language follows the viewmodel locale, as /probe and /size do, and `?lang=es` or `?lang=en`
 * overrides it (a laptop is not always set up in the board's language).
 */

export type GroupId =
	| 'weather'
	| 'indoors'
	| 'air'
	| 'energy'
	| 'calendars'
	| 'safety'
	| 'doors'
	| 'commute'
	| 'markets'
	| 'news';

export interface OptionText {
	name: string;
	help: string;
}

export interface Words {
	title: string;
	intro: string;
	readOnly: string;
	exposure: string;
	statesWaiting: string;
	statesOffline: string;
	nowLabel: string;
	notSet: string;
	notChecked: string;
	none: string;
	chooseOne: string;
	otherLabel: string;
	otherHint: string;
	placeLabel: string;
	problem: string;
	problemsTitle: string;
	noProblems: string;
	working: string;
	missing: string;
	unavailable: string;
	unknown: string;
	noCandidates: string;
	settingsHeading: string;
	rangeText: string;
	blankOff: string;
	on: string;
	yamlHeading: string;
	yamlWhere: string;
	copy: string;
	copied: string;
	copyFailed: string;
	update: string;
	updateHint: string;
	yamlLabel: string;
	/** One line on the page: the editor key is set in the Configuration tab, never here. */
	editorKey: string;
	groups: Record<GroupId, string>;
	choices: Record<string, string>;
	options: Record<string, OptionText>;
}

const EN: Words = {
	title: 'Setup: pick your entities',
	intro:
		'Pick the Home Assistant entities the board uses and set the rest of the options. Each list shows only the entities that fit that option.',
	readOnly:
		'This page only reads: it changes nothing in Home Assistant, in this add-on or on disk. Copy the YAML at the bottom.',
	exposure:
		'Anyone who can reach this add-on on your home network can see these entity names and states. Set the option setup_page to false to turn this page off.',
	statesWaiting:
		'Home Assistant has not answered yet, so entity states are not known. Reload this page in a minute.',
	statesOffline: 'Home Assistant is not answering. The states shown are from its last answer.',
	nowLabel: 'Now',
	notSet: 'not set',
	notChecked: 'not checked yet',
	none: 'None',
	chooseOne: 'Choose one',
	otherLabel: 'Other entity id',
	otherHint: 'For an entity that is not in the list. In a dropdown it replaces the choice; in a list it is added (separate several with spaces).',
	placeLabel: 'Place',
	problem: 'Problem',
	problemsTitle: 'Configured entities with a problem: {n}',
	noProblems: 'Every configured entity answers.',
	working: 'Working',
	missing: 'Not found in Home Assistant',
	unavailable: 'Unavailable',
	unknown: 'Unknown',
	noCandidates: 'No matching entities found. Use the other field.',
	settingsHeading: 'Other settings',
	rangeText: 'From {min} to {max}.',
	blankOff: 'Leave blank to turn this off.',
	on: 'On',
	yamlHeading: 'Options to paste',
	yamlWhere:
		'Paste this into the add-on\u2019s Configuration tab in Home Assistant (open the three dots menu and choose Edit in YAML), then Save: the add-on restarts when saved.',
	copy: 'Copy',
	copied: 'Copied',
	copyFailed: 'Copy failed: select the text and copy it by hand.',
	update: 'Update the YAML',
	updateHint: 'Without JavaScript, press this to refresh the YAML from your choices.',
	yamlLabel: 'Options as YAML',
	editorKey:
		'The editor\u2019s key (editor_api_key) is a secret: it is set in the add-on\u2019s Configuration tab, and this page never shows it or writes it into the YAML.',
	groups: {
		weather: 'Weather and outdoors',
		indoors: 'Indoors',
		air: 'Air',
		energy: 'Energy and water',
		calendars: 'Calendars',
		safety: 'Safety sensors',
		doors: 'Doors',
		commute: 'Commute',
		markets: 'Markets',
		news: 'News'
	},
	choices: {
		off: 'Off',
		shadow: 'Shadow: runs and logs, the board does not change',
		live: 'Live: also shows the line it picks',
		morning: 'Morning',
		evening: 'Evening',
		night: 'Night',
		ambient: 'Ambient',
		auto: 'Automatic',
		'12': '12 hour',
		'24': '24 hour'
	},
	options: {
		weather_entity: {
			name: 'Weather',
			help: 'The forecast: today\u2019s conditions, the hourly rain chance and the days ahead.'
		},
		outdoor_weather_entity: {
			name: 'Nearby weather station',
			help: 'Live outside temperature and conditions, used before the forecast entity.'
		},
		outdoor_temp_entity: {
			name: 'Outdoor temperature',
			help: 'A temperature sensor outside, used before the weather entities.'
		},
		outdoor_humidity_entity: {
			name: 'Outdoor humidity',
			help: 'A humidity sensor outside, used before the weather entities.'
		},
		outdoor_wind_entity: {
			name: 'Outdoor wind speed',
			help: 'A wind speed sensor, used before the weather entities.'
		},
		nws_alert_entity: {
			name: 'Weather warnings',
			help: 'A sensor that lists active warnings. Left empty, the board asks the National Weather Service itself if that is on.'
		},
		birdnet_sensor: {
			name: 'Latest bird',
			help: 'The bird sensor whose newest detection shows on the night screen.'
		},
		indoor_temp_entity: {
			name: 'Indoor temperature',
			help: 'The temperature inside, also used for the cold house check.'
		},
		indoor_humidity_entity: {
			name: 'Indoor humidity',
			help: 'The humidity inside, also used for the damp house check.'
		},
		outdoor_aqi_entity: {
			name: 'Outdoor air quality',
			help: 'The air quality index outside. An Act now line appears above the AQI threshold.'
		},
		indoor_aqi_entity: {
			name: 'Indoor air quality',
			help: 'The air quality index inside, shown beside the outside one.'
		},
		radon_sensor: {
			name: 'Radon',
			help: 'An Act now line appears when the reading reaches the radon threshold. Reads pCi/L or Bq/m\u00b3.'
		},
		energy_today_entity: {
			name: 'Energy today',
			help: 'A meter that counts up through the day. The board shows today\u2019s use and an hourly chart.'
		},
		water_today_entity: {
			name: 'Water today',
			help: 'A meter that counts up through the day. The board shows today\u2019s use and an hourly chart.'
		},
		gas_total_entity: {
			name: 'Gas total',
			help: 'A running gas meter. The board shows today\u2019s use, and converts cubic feet to therms.'
		},
		family_calendar: {
			name: 'Family calendar',
			help: 'Its events today and tomorrow fill the agenda.'
		},
		bins_source: {
			name: 'Bins reminder',
			help: 'A calendar or to-do list whose items mention trash, recycling or compost.'
		},
		leak_sensors: {
			name: 'Leak sensors',
			help: 'An emergency while any of them is wet.'
		},
		co_sensors: {
			name: 'Carbon monoxide sensors',
			help: 'An emergency when a detector trips, or a ppm reading reaches the CO threshold.'
		},
		smoke_sensors: {
			name: 'Smoke sensors',
			help: 'An emergency while any of them detects smoke.'
		},
		door_sensors: {
			name: 'Door and window sensors',
			help: 'At night, an Act now line for each one that is open.'
		},
		garage_doors: {
			name: 'Garage doors',
			help: 'At night, an Act now line for each one that is not closed.'
		},
		commute_sensor: {
			name: 'Commute time',
			help: 'Minutes to the destination, shown on workdays when someone is home.'
		},
		workday_sensor: {
			name: 'Workday sensor',
			help: 'When set, the commute shows only while this is on.'
		},
		commute_presence: {
			name: 'Who commutes',
			help: 'When set, the commute shows only while this person is home.'
		},
		market_entities: {
			name: 'Markets to show',
			help: 'Stock or index sensors from Home Assistant, like the Yahoo Finance ones: a compact strip on the evening screen with the price and the day change. Remove them all to hide the strip.'
		},
		morning_start: { name: 'Morning starts', help: 'When the morning screen begins.' },
		morning_end: { name: 'Morning ends', help: 'When the morning screen ends.' },
		evening_start: { name: 'Evening starts', help: 'When the evening screen begins.' },
		evening_end: { name: 'Evening ends', help: 'When the evening screen ends. Night follows.' },
		day_shows: {
			name: 'Screen between morning and evening',
			help: 'What the board shows in the middle of the day.'
		},
		prep_buffer_min: {
			name: 'Leave early by (minutes)',
			help: 'How long before an event the board says it is time to leave.'
		},
		aqi_alert_threshold: {
			name: 'Air quality alert at',
			help: 'The AQI at which the board raises an Act now line.'
		},
		co_alert_ppm: {
			name: 'Carbon monoxide alert at (ppm)',
			help: 'A ppm reading at or above this is an emergency.'
		},
		radon_alert_pci_l: {
			name: 'Radon alert at (pCi/L)',
			help: 'The EPA action level is 4.'
		},
		indoor_humidity_high: {
			name: 'Indoor humidity high (%)',
			help: 'An Act now line when the indoor humidity reaches this.'
		},
		indoor_temp_low: {
			name: 'Indoor temperature low',
			help: 'An Act now line when the indoor temperature falls to this, in Home Assistant\u2019s unit.'
		},
		sensor_silent_hours: {
			name: 'Sensor silent after (hours)',
			help: 'An Act now line for a safety sensor that has not reported for this long.'
		},
		max_alerts: {
			name: 'Most Act now lines',
			help: 'More than this collapses into a \u201c+N more\u201d line.'
		},
		bird_max_age_hours: {
			name: 'Latest bird, oldest to show (hours)',
			help: 'An older detection is not shown.'
		},
		rain_prob_threshold: {
			name: 'Rain likely at (%)',
			help: 'The chance of rain at which the board mentions an umbrella.'
		},
		gas_therms_per_ft3: {
			name: 'Therms per cubic foot',
			help: 'Used to convert a gas meter that counts cubic feet.'
		},
		ui_scale: {
			name: 'Board size',
			help: 'Scales the whole board. 1 is the design size.'
		},
		language: {
			name: 'Language',
			help: 'A code such as en or es. Blank follows Home Assistant\u2019s language.'
		},
		time_format: { name: 'Clock', help: 'Automatic follows the language.' },
		nws_alerts: {
			name: 'Ask the National Weather Service for warnings',
			help: 'Used only when no warnings sensor is chosen above.'
		},
		nws_user_agent: {
			name: 'Contact for the National Weather Service',
			help: 'Sent with each request. Put an email address or a web page here.'
		},
		editor_mode: {
			name: 'Editor mode',
			help: 'Once in a while the editor may pick one line for the board from the weather, calendar, headlines and house readings. Shadow only logs its picks, see the /review page.'
		},
		news_feeds: {
			name: 'News feeds',
			help: 'Entities that carry headlines, like a feedreader event or a sensor with a list of titles. The editor uses up to eight.'
		},
		editor_url: {
			name: 'Editor model address',
			help: 'An Ollama chat endpoint. Blank means Ollama\u2019s cloud.'
		},
		editor_model: {
			name: 'Editor model',
			help: 'One model name. Blank keeps the editor off.'
		},
		editor_minutes: {
			name: 'Minutes between editor runs',
			help: 'How often the editor looks.'
		}
	}
};

const ES: Words = {
	title: 'Configuración: elige tus entidades',
	intro:
		'Elige las entidades de Home Assistant que usa el tablero y ajusta las demás opciones. Cada lista muestra solo las entidades que encajan con esa opción.',
	readOnly:
		'Esta página solo lee: no cambia nada en Home Assistant, en este complemento ni en el disco. Copia el YAML del final.',
	exposure:
		'Cualquiera que llegue a este complemento desde tu red doméstica puede ver estos nombres y estados. Pon la opción setup_page en false para apagar esta página.',
	statesWaiting:
		'Home Assistant todavía no ha respondido, así que no se conocen los estados. Recarga esta página en un minuto.',
	statesOffline:
		'Home Assistant no responde. Los estados que se muestran son de su última respuesta.',
	nowLabel: 'Ahora',
	notSet: 'sin definir',
	notChecked: 'sin comprobar todavía',
	none: 'Ninguna',
	chooseOne: 'Elige una',
	otherLabel: 'Otro id de entidad',
	otherHint: 'Para una entidad que no está en la lista. En un menú reemplaza la opción; en una lista se agrega (separa varias con espacios).',
	placeLabel: 'Lugar',
	problem: 'Problema',
	problemsTitle: 'Entidades configuradas con un problema: {n}',
	noProblems: 'Todas las entidades configuradas responden.',
	working: 'Funciona',
	missing: 'No existe en Home Assistant',
	unavailable: 'No disponible',
	unknown: 'Desconocido',
	noCandidates: 'No hay entidades que encajen. Usa el otro campo.',
	settingsHeading: 'Otros ajustes',
	rangeText: 'De {min} a {max}.',
	blankOff: 'Déjalo en blanco para apagarlo.',
	on: 'Activado',
	yamlHeading: 'Opciones para pegar',
	yamlWhere:
		'Pega esto en la pestaña Configuración del complemento en Home Assistant (abre el menú de tres puntos y elige Editar en YAML) y guarda: el complemento se reinicia al guardar.',
	copy: 'Copiar',
	copied: 'Copiado',
	copyFailed: 'No se pudo copiar: selecciona el texto y cópialo a mano.',
	update: 'Actualizar el YAML',
	updateHint: 'Sin JavaScript, pulsa esto para actualizar el YAML con tus elecciones.',
	yamlLabel: 'Opciones en YAML',
	editorKey:
		'La clave del editor (editor_api_key) es un secreto: se pone en la pestaña Configuración del complemento, y esta página nunca la muestra ni la escribe en el YAML.',
	groups: {
		weather: 'Clima y exterior',
		indoors: 'Interior',
		air: 'Aire',
		energy: 'Energía y agua',
		calendars: 'Calendarios',
		safety: 'Sensores de seguridad',
		doors: 'Puertas',
		commute: 'Trayecto',
		markets: 'Mercados',
		news: 'Noticias'
	},
	choices: {
		off: 'Apagado',
		shadow: 'Sombra: consulta y registra, el tablero no cambia',
		live: 'En vivo: también muestra la línea que elige',
		morning: 'Mañana',
		evening: 'Tarde',
		night: 'Noche',
		ambient: 'Ambiente',
		auto: 'Automático',
		'12': '12 horas',
		'24': '24 horas'
	},
	options: {
		weather_entity: {
			name: 'Clima',
			help: 'El pronóstico: las condiciones de hoy, la probabilidad de lluvia por hora y los días siguientes.'
		},
		outdoor_weather_entity: {
			name: 'Estación meteorológica cercana',
			help: 'Temperatura y condiciones reales afuera, que se usan antes que el pronóstico.'
		},
		outdoor_temp_entity: {
			name: 'Temperatura exterior',
			help: 'Un sensor de temperatura afuera, que se usa antes que las entidades de clima.'
		},
		outdoor_humidity_entity: {
			name: 'Humedad exterior',
			help: 'Un sensor de humedad afuera, que se usa antes que las entidades de clima.'
		},
		outdoor_wind_entity: {
			name: 'Velocidad del viento exterior',
			help: 'Un sensor de velocidad del viento, que se usa antes que las entidades de clima.'
		},
		nws_alert_entity: {
			name: 'Avisos del clima',
			help: 'Un sensor que lista los avisos activos. Si se deja vacío, el tablero consulta al Servicio Meteorológico Nacional, si está activado.'
		},
		birdnet_sensor: {
			name: 'Última ave',
			help: 'El sensor de aves cuya detección más reciente se muestra en la pantalla de noche.'
		},
		indoor_temp_entity: {
			name: 'Temperatura interior',
			help: 'La temperatura dentro de casa, que también sirve para el aviso de casa fría.'
		},
		indoor_humidity_entity: {
			name: 'Humedad interior',
			help: 'La humedad dentro de casa, que también sirve para el aviso de casa húmeda.'
		},
		outdoor_aqi_entity: {
			name: 'Calidad del aire exterior',
			help: 'El índice de calidad del aire afuera. Sobre el umbral aparece una línea de Actúa ahora.'
		},
		indoor_aqi_entity: {
			name: 'Calidad del aire interior',
			help: 'El índice de calidad del aire dentro, junto al de afuera.'
		},
		radon_sensor: {
			name: 'Radón',
			help: 'Aparece una línea de Actúa ahora cuando la lectura llega al umbral de radón. Lee pCi/L o Bq/m\u00b3.'
		},
		energy_today_entity: {
			name: 'Energía de hoy',
			help: 'Un medidor que sube a lo largo del día. El tablero muestra el uso de hoy y una gráfica por hora.'
		},
		water_today_entity: {
			name: 'Agua de hoy',
			help: 'Un medidor que sube a lo largo del día. El tablero muestra el uso de hoy y una gráfica por hora.'
		},
		gas_total_entity: {
			name: 'Gas acumulado',
			help: 'Un medidor de gas acumulado. El tablero muestra el uso de hoy y convierte pies cúbicos a termias.'
		},
		family_calendar: {
			name: 'Calendario familiar',
			help: 'Sus eventos de hoy y de mañana llenan la agenda.'
		},
		bins_source: {
			name: 'Recordatorio de botes',
			help: 'Un calendario o lista de tareas cuyos elementos mencionan basura, reciclaje o composta.'
		},
		leak_sensors: {
			name: 'Sensores de fuga',
			help: 'Una emergencia mientras alguno esté mojado.'
		},
		co_sensors: {
			name: 'Sensores de monóxido de carbono',
			help: 'Una emergencia cuando se activa un detector o una lectura en ppm llega al umbral de CO.'
		},
		smoke_sensors: {
			name: 'Sensores de humo',
			help: 'Una emergencia mientras alguno detecte humo.'
		},
		door_sensors: {
			name: 'Sensores de puertas y ventanas',
			help: 'De noche, una línea de Actúa ahora por cada uno que esté abierto.'
		},
		garage_doors: {
			name: 'Puertas de cochera',
			help: 'De noche, una línea de Actúa ahora por cada una que no esté cerrada.'
		},
		commute_sensor: {
			name: 'Tiempo de trayecto',
			help: 'Minutos al destino, que se muestran en días laborales si hay alguien en casa.'
		},
		workday_sensor: {
			name: 'Sensor de día laboral',
			help: 'Si se define, el trayecto solo se muestra mientras esté activado.'
		},
		commute_presence: {
			name: 'Quién hace el trayecto',
			help: 'Si se define, el trayecto solo se muestra mientras esa persona esté en casa.'
		},
		market_entities: {
			name: 'Mercados que mostrar',
			help: 'Sensores de activos o índices de Home Assistant, como los de Yahoo Finance: una tira compacta en la pantalla de la tarde con el precio y el cambio del día. Quita todos para ocultar la tira.'
		},
		morning_start: { name: 'La mañana empieza', help: 'Cuándo empieza la pantalla de mañana.' },
		morning_end: { name: 'La mañana termina', help: 'Cuándo termina la pantalla de mañana.' },
		evening_start: { name: 'La tarde empieza', help: 'Cuándo empieza la pantalla de tarde.' },
		evening_end: {
			name: 'La tarde termina',
			help: 'Cuándo termina la pantalla de tarde. Sigue la noche.'
		},
		day_shows: {
			name: 'Pantalla entre la mañana y la tarde',
			help: 'Lo que muestra el tablero a mitad del día.'
		},
		prep_buffer_min: {
			name: 'Salir con anticipación (minutos)',
			help: 'Cuánto antes de un evento avisa el tablero que es hora de salir.'
		},
		aqi_alert_threshold: {
			name: 'Aviso de calidad del aire en',
			help: 'El AQI a partir del cual el tablero muestra una línea de Actúa ahora.'
		},
		co_alert_ppm: {
			name: 'Aviso de monóxido de carbono en (ppm)',
			help: 'Una lectura en ppm igual o mayor que esto es una emergencia.'
		},
		radon_alert_pci_l: {
			name: 'Aviso de radón en (pCi/L)',
			help: 'El nivel de acción de la EPA es 4.'
		},
		indoor_humidity_high: {
			name: 'Humedad interior alta (%)',
			help: 'Una línea de Actúa ahora cuando la humedad interior llega a esto.'
		},
		indoor_temp_low: {
			name: 'Temperatura interior baja',
			help: 'Una línea de Actúa ahora cuando la temperatura interior baja a esto, en la unidad de Home Assistant.'
		},
		sensor_silent_hours: {
			name: 'Sensor en silencio después de (horas)',
			help: 'Una línea de Actúa ahora para un sensor de seguridad que no ha informado en este tiempo.'
		},
		max_alerts: {
			name: 'Máximo de líneas de Actúa ahora',
			help: 'Las que pasen de esto se juntan en una línea \u201c+N más\u201d.'
		},
		bird_max_age_hours: {
			name: 'Última ave, antigüedad máxima (horas)',
			help: 'Una detección más antigua no se muestra.'
		},
		rain_prob_threshold: {
			name: 'Lluvia probable en (%)',
			help: 'La probabilidad de lluvia a partir de la cual el tablero menciona un paraguas.'
		},
		gas_therms_per_ft3: {
			name: 'Termias por pie cúbico',
			help: 'Sirve para convertir un medidor de gas que cuenta pies cúbicos.'
		},
		ui_scale: {
			name: 'Tamaño del tablero',
			help: 'Escala todo el tablero. 1 es el tamaño de diseño.'
		},
		language: {
			name: 'Idioma',
			help: 'Un código como en o es. En blanco sigue el idioma de Home Assistant.'
		},
		time_format: { name: 'Reloj', help: 'Automático sigue el idioma.' },
		nws_alerts: {
			name: 'Consultar avisos al Servicio Meteorológico Nacional',
			help: 'Solo se usa si no se eligió un sensor de avisos arriba.'
		},
		nws_user_agent: {
			name: 'Contacto para el Servicio Meteorológico Nacional',
			help: 'Se envía con cada consulta. Pon aquí un correo o una página web.'
		},
		editor_mode: {
			name: 'Modo del editor',
			help: 'De vez en cuando el editor puede elegir una línea para el tablero entre el clima, el calendario, los titulares y las lecturas de la casa. Sombra solo registra lo que elige: mira la página /review.'
		},
		news_feeds: {
			name: 'Fuentes de noticias',
			help: 'Entidades que traen titulares, como un evento de feedreader o un sensor con una lista de títulos. El editor usa hasta ocho.'
		},
		editor_url: {
			name: 'Dirección del modelo del editor',
			help: 'Un servidor de chat de Ollama. En blanco es la nube de Ollama.'
		},
		editor_model: {
			name: 'Modelo del editor',
			help: 'Un solo nombre de modelo. En blanco el editor sigue apagado.'
		},
		editor_minutes: {
			name: 'Minutos entre rondas del editor',
			help: 'Cada cuánto mira el editor.'
		}
	}
};

export const WORDS: { en: Words; es: Words } = { en: EN, es: ES };

/** The language to use: `?lang=` when it names one we have, else the viewmodel locale. */
export function pickLang(override: string | null, locale: string): 'en' | 'es' {
	const o = (override ?? '').toLowerCase().slice(0, 2);
	if (o === 'en' || o === 'es') return o;
	return locale.toLowerCase().startsWith('es') ? 'es' : 'en';
}
