/**
 * Home Assistant client. Same auth rules as 1.x:
 *  - a Supervisor token (`SUPERVISOR_TOKEN`, `HASSIO_TOKEN` or `APP_TOKEN`)
 *    means the add-on proxy `http://supervisor/core/api`;
 *  - otherwise `HA_LL_ACCESS_TOKEN` with `(HA_URL || config.haUrl) + '/api'`.
 * Empty env values count as unset. No `.env` file is read: the process
 * environment is the only source, read once on first use.
 *
 * With no token the client does not exit the process: `haRequest` rejects, the
 * pollers fail and log, `haOk` stays false and the board keeps serving.
 */

import { getConfig } from '#lib/server/config.ts';

interface HaAuth {
	token: string | null;
	base: string | null;
}

let auth: HaAuth | null = null;

function env(name: string): string | undefined {
	const v = process.env[name];
	return v ? v : undefined;
}

function resolveAuth(): HaAuth {
	const supervisor = env('SUPERVISOR_TOKEN') || env('HASSIO_TOKEN') || env('APP_TOKEN') || null;
	const token = supervisor || env('HA_LL_ACCESS_TOKEN') || null;
	let base: string | null = null;
	if (supervisor) base = 'http://supervisor/core/api';
	else {
		const url = env('HA_URL') || getConfig().haUrl;
		if (url) base = url + '/api';
	}
	return { token, base };
}

/** Read the environment (once) and log, once, why HA is unreachable when it cannot be. */
export function initHa(): HaAuth {
	if (auth) return auth;
	auth = resolveAuth();
	if (!auth.token) {
		console.error(
			'No auth available: need a Supervisor token (add-on) or HA_LL_ACCESS_TOKEN (dev). Serving the board without Home Assistant.'
		);
	} else if (!auth.base) {
		console.error('No Home Assistant URL: set HA_URL or haUrl in the config. Serving the board without Home Assistant.');
	}
	return auth;
}

/** True when a token and a base URL are both available. */
export function haConfigured(): boolean {
	const a = initHa();
	return Boolean(a.token && a.base);
}

/** The API base URL (ends in `/api`), or null. */
export function haBase(): string | null {
	return initHa().base;
}

/** Forget the cached auth so the next call re-reads the environment (tests). */
export function resetHa(): void {
	auth = null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function ha(pathname: string, opts: RequestInit = {}): Promise<any> {
	const a = initHa();
	if (!a.token || !a.base) throw new Error('HA not configured');
	const res = await fetch(a.base + pathname.replace(/^\/api/, ''), {
		...opts,
		headers: {
			Authorization: `Bearer ${a.token}`,
			'Content-Type': 'application/json',
			...(opts.headers as Record<string, string> | undefined)
		},
		signal: AbortSignal.timeout(15000)
	});
	if (!res.ok) throw new Error(`HA ${pathname} -> ${res.status}`);
	return res.json();
}
