/**
 * Every string the editor owns, in English and Spanish: the board label, the two starter files
 * the household edits, and the /review page words. Plain text, no em dashes, no en dashes.
 */

import { getLang } from '#lib/server/i18n.ts';

export type EditorLang = 'en' | 'es';

/** The household's language: the one the board speaks. */
export function editorLang(): EditorLang {
	const primary = String(getLang().locale).toLowerCase().split(/[-_]/)[0];
	return primary === 'es' ? 'es' : 'en';
}

/** The two word label of the board's note. */
export const NOTABLE_LABEL: Record<EditorLang, string> = {
	en: 'Worth knowing',
	es: 'Para saber'
};

export const INTERESTS_TEMPLATE: Record<EditorLang, string> = {
	en: `# Interests

This file tells the editor what this household cares about. A language model reads it on every run to decide whether anything is worth one line on the kitchen wall. Edit it in plain words, one idea per line. Only the first 2000 characters are read.

- We care about heavy rain, snow and freezing nights.
- Anything that changes the school run or the drive to work is worth a line.
- A headline about our town is worth a look. National politics is not.
- Ignore sports scores and celebrity news.
`,
	es: `# Intereses

Este archivo le dice al editor lo que le importa a esta casa. Un modelo de lenguaje lo lee en cada ronda para decidir si algo merece una línea en la pared de la cocina. Edítalo con palabras sencillas, una idea por línea. Solo se leen los primeros 2000 caracteres.

- Nos importan la lluvia fuerte, la nieve y las noches de helada.
- Todo lo que cambie el camino a la escuela o al trabajo merece una línea.
- Un titular sobre nuestra ciudad vale la pena. La política nacional no.
- Ignora los resultados deportivos y las noticias de famosos.
`
};

export const POLICY_TEMPLATE: Record<EditorLang, string> = {
	en: `# Policy

These are the rules the editor follows when it picks the one line for the kitchen wall. A language model reads this file on every run. Only the first 2000 characters are read.

- The bar is high. Most runs should pick nothing.
- Never repeat what an alert on the board already says.
- Prefer what changes what someone does today.
- Write one line of at most 60 characters.
`,
	es: `# Política

Estas son las reglas que sigue el editor al elegir la línea de la pared de la cocina. Un modelo de lenguaje lee este archivo en cada ronda. Solo se leen los primeros 2000 caracteres.

- El listón es alto. En la mayoría de las rondas no se elige nada.
- Nunca repitas lo que ya dice una alerta del tablero.
- Prefiere lo que cambia lo que alguien hace hoy.
- Escribe una sola línea de 60 caracteres como máximo.
`
};
