/**
 * One POST to an Ollama chat endpoint. The shape is `{ model, stream: false, messages, options }`;
 * the answer is at `message.content`. Ollama's cloud does not enforce a JSON schema, so no `format`
 * is sent. The key goes in one `Authorization` header and nowhere else: every error message is
 * scrubbed of it, as `ha.ts` scrubs the Home Assistant token.
 */

import { scrub } from '#lib/server/editor/scrub.ts';
import type { ChatMessage } from '#lib/server/editor/prompt.ts';

/** How long the call may take. */
export const TIMEOUT_MS = 45_000;

export interface ModelSettings {
	url: string;
	/** Empty means no `Authorization` header. */
	key: string;
	model: string;
	timeoutMs?: number;
}

/** The request body, exactly as it is sent. Exported so a test can check what leaves the process. */
export function requestBody(model: string, messages: readonly ChatMessage[]): string {
	return JSON.stringify({ model, stream: false, messages, options: { temperature: 0.2 } });
}

function timedOut(err: unknown): boolean {
	const name = (err as Error | undefined)?.name;
	return name === 'TimeoutError' || name === 'AbortError';
}

/**
 * Ask the model and return `message.content`. Rejects with a scrubbed, single line error: a failed
 * connection, a timeout, a status that is not 2xx (with a short, scrubbed piece of the body), or an
 * answer with no content.
 */
export async function chat(
	s: ModelSettings,
	messages: readonly ChatMessage[],
	doFetch: typeof fetch = fetch
): Promise<string> {
	const timeout = s.timeoutMs ?? TIMEOUT_MS;
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (s.key) headers.Authorization = `Bearer ${s.key}`;
	const slow = `Model request timed out after ${Math.round(timeout / 1000)} s`;
	let res: Response;
	try {
		res = await doFetch(s.url, {
			method: 'POST',
			headers,
			body: requestBody(s.model, messages),
			signal: AbortSignal.timeout(timeout)
		});
	} catch (err) {
		if (timedOut(err)) throw new Error(slow);
		// `fetch` can quote the whole header in its message: never pass that on.
		throw new Error(`Model request failed: ${scrub(err instanceof Error ? err.message : String(err), s.key)}`);
	}
	let text: string;
	try {
		text = await res.text();
	} catch (err) {
		if (timedOut(err)) throw new Error(slow);
		throw new Error(`Model answer could not be read: ${scrub(err instanceof Error ? err.message : String(err), s.key)}`);
	}
	if (!res.ok) {
		const piece = scrub(text, s.key).replace(/\s+/g, ' ').trim().slice(0, 200);
		throw new Error(`Model answered ${res.status}${piece ? `: ${piece}` : ''}`);
	}
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		throw new Error('Model answer is not JSON');
	}
	const content = (body as { message?: { content?: unknown } } | null)?.message?.content;
	if (typeof content !== 'string') throw new Error('Model answer has no message.content');
	return content;
}
