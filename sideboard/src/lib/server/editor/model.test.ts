import { describe, expect, it, vi } from 'vitest';
import { TIMEOUT_MS, chat, requestBody } from '#lib/server/editor/model.ts';
import { BAD_KEY, errorText, scrub } from '#lib/server/editor/scrub.ts';

const KEY = 'sk-test-0123456789abcdef';
const messages = [
	{ role: 'system' as const, content: 'S' },
	{ role: 'user' as const, content: 'U' }
];
const settings = { url: 'http://127.0.0.1:9/api/chat', key: KEY, model: 'test-model' };
const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));

describe('scrub', () => {
	it('replaces the key, the header built from it, a JSON escaped form and a percent encoded form', () => {
		expect(scrub(`got ${KEY} here`, KEY)).toBe('got *** here');
		expect(scrub(`Authorization: Bearer ${KEY}`, KEY)).toBe('Authorization: Bearer ***');
		const odd = 'ab"cd\\ef gh';
		expect(scrub(`json ${JSON.stringify(odd)}`, odd)).not.toContain('cd\\\\ef');
		expect(scrub(`url ?k=${encodeURIComponent(odd)}`, odd)).toBe('url ?k=***');
	});

	it('leaves a message alone when there is no key, and every occurrence goes', () => {
		expect(scrub('plain', '')).toBe('plain');
		expect(scrub(`${KEY} and ${KEY}`, KEY)).toBe('*** and ***');
	});

	it('makes a single line text, scrubbed and short', () => {
		const t = errorText(new Error(`line one\nBearer ${KEY}\n${'x'.repeat(500)}`), KEY, 100);
		expect(t).not.toContain(KEY);
		expect(t).not.toContain('\n');
		expect(Array.from(t)).toHaveLength(100);
		expect(errorText('plain string', KEY)).toBe('plain string');
	});

	it('rejects a key with a control or non-ASCII character, as the token is rejected', () => {
		for (const bad of ['a\nb', 'a\tb', 'a\u0000b', 'caf\u00e9', 'a\u007fb', 'a\r']) expect(BAD_KEY.test(bad), JSON.stringify(bad)).toBe(true);
		for (const good of [KEY, 'abc.def-ghi_jkl', 'A1b2', 'a b']) expect(BAD_KEY.test(good), good).toBe(false);
	});
});

describe('chat', () => {
	it('posts the Ollama chat shape and returns message.content', async () => {
		const f = reply({ message: { role: 'assistant', content: '{"pick": null}' } });
		const out = await chat(settings, messages, f as unknown as typeof fetch);
		expect(out).toBe('{"pick": null}');
		const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe(settings.url);
		expect(init.method).toBe('POST');
		expect(JSON.parse(String(init.body))).toEqual({ model: 'test-model', stream: false, messages, options: { temperature: 0.2 } });
		expect(JSON.parse(String(init.body))).not.toHaveProperty('format');
		expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
		expect(init.body).toBe(requestBody('test-model', messages));
	});

	it('sends no Authorization header without a key', async () => {
		const f = reply({ message: { content: 'x' } });
		await chat({ ...settings, key: '' }, messages, f as unknown as typeof fetch);
		expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers).not.toHaveProperty('Authorization');
	});

	it('has a 45 second limit by default and a signal on every call', async () => {
		expect(TIMEOUT_MS).toBe(45_000);
		const f = reply({ message: { content: 'x' } });
		await chat(settings, messages, f as unknown as typeof fetch);
		expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].signal).toBeInstanceOf(AbortSignal);
	});

	it('scrubs the key from a status error that quotes it', async () => {
		const f = reply({ error: `bad credentials "Bearer ${KEY}"` }, 401);
		const err = await chat(settings, messages, f as unknown as typeof fetch).catch((e: Error) => e);
		expect((err as Error).message).toMatch(/^Model answered 401/);
		expect((err as Error).message).not.toContain(KEY);
		expect((err as Error).message).toContain('***');
	});

	it('scrubs the key from a network error message', async () => {
		const f = vi.fn(async () => {
			throw new TypeError(`fetch failed: header Authorization: Bearer ${KEY}`);
		});
		const err = await chat(settings, messages, f as unknown as typeof fetch).catch((e: Error) => e);
		expect((err as Error).message).toMatch(/^Model request failed/);
		expect((err as Error).message).not.toContain(KEY);
	});

	it('names a timeout', async () => {
		const f = vi.fn(async (_u: unknown, init?: RequestInit) => {
			await new Promise((_r, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
			return new Response('');
		});
		const err = await chat({ ...settings, timeoutMs: 50 }, messages, f as unknown as typeof fetch).catch((e: Error) => e);
		expect((err as Error).message).toBe('Model request timed out after 0 s');
	});

	it('rejects an answer that is not JSON or has no content', async () => {
		await expect(chat(settings, messages, reply('<html>no</html>') as unknown as typeof fetch)).rejects.toThrow(/not JSON/);
		await expect(chat(settings, messages, reply({ message: {} }) as unknown as typeof fetch)).rejects.toThrow(/no message\.content/);
		await expect(chat(settings, messages, reply({ message: { content: 4 } }) as unknown as typeof fetch)).rejects.toThrow(/no message\.content/);
		await expect(chat(settings, messages, reply(null as unknown as string) as unknown as typeof fetch)).rejects.toThrow();
	});
});
