/**
 * Keeping the model key out of every message, as `ha.ts` does for the Home Assistant token.
 * The key is only ever read to build one `Authorization` header. Nothing here prints it.
 */

/** Anything that cannot sit in an HTTP header value: control characters (a wrapped paste) and non-ASCII. */
// eslint-disable-next-line no-control-regex
export const BAD_KEY = /[\u0000-\u001f\u007f-\uffff]/;

/**
 * `msg` with every occurrence of the key (and the header built from it) replaced, also when a server
 * quotes it back inside JSON (escaped) or inside a URL (percent encoded).
 */
export function scrub(msg: string, key: string): string {
	if (!key) return msg;
	let out = msg.split(`Bearer ${key}`).join('Bearer ***');
	const forms = new Set([key, JSON.stringify(key).slice(1, -1), encodeURIComponent(key)]);
	for (const f of forms) if (f) out = out.split(f).join('***');
	return out;
}

/** A short, scrubbed, single line text of an error, safe to log and to store. */
export function errorText(err: unknown, key: string, max = 300): string {
	const raw = err instanceof Error ? err.message : String(err);
	const one = scrub(raw, key).replace(/\s+/g, ' ').trim();
	return [...one].slice(0, max).join('');
}
