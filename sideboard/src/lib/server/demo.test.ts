import { afterEach, describe, expect, it } from 'vitest';
import { demoOverlay } from '#lib/server/demo.ts';
import { S } from '#lib/server/state.ts';
import { setup, teardown } from '#lib/server/test-helpers.ts';
import type { DemoOverlay } from '#lib/types.ts';

afterEach(teardown);

const demo = (query: string): DemoOverlay | null => demoOverlay(new URLSearchParams(query));
const ok = (query: string): DemoOverlay => {
	const d = demo(query);
	if (!d) throw new Error(`no overlay for ${query}`);
	return d;
};
const em = (query: string) => ok(query).emergency!.items;
const act = (query: string) => ok(query).actNow!.items;

describe('demoOverlay without a demo parameter', () => {
	it('is null for no parameters and for unrelated or malformed ones', () => {
		setup();
		for (const q of ['', 'screen=morning', 'emergency=on', 'emergency=demox', 'actnow=1', 'alert=', 'emergency=Demo', 'alert=demo-2']) {
			expect(demo(q)).toBeNull();
		}
	});
});

describe('?emergency=demo and ?emergency=demoN', () => {
	it('gives two items, a leak and a CO reading, for plain demo', () => {
		setup();
		const d = ok('emergency=demo');
		expect(d.emergency!.items.map((i) => i.kind)).toEqual(['leak', 'co']);
		expect(d.emergency!.items[0].text).toBe('Leak detected: garage');
		expect(d.emergency!.items[1].text).toMatch(/^Carbon monoxide: .+, \d+ ppm$/);
		expect(d.actNow).toBeNull();
		expect(d.emergency!.paint.classes).toMatch(/^rows-2/);
	});

	it('gives N items from 1 to 8, mixing leak, CO and smoke', () => {
		setup();
		for (let n = 1; n <= 8; n++) {
			const d = ok(`emergency=demo${n}`);
			expect(d.emergency!.items).toHaveLength(n);
			expect(d.emergency!.paint.classes).toMatch(new RegExp(`^rows-${n}`));
		}
		const kinds = new Set(em('emergency=demo8').map((i) => i.kind));
		expect(kinds).toEqual(new Set(['leak', 'co', 'smoke']));
	});

	it('clamps N to 1 through 8', () => {
		setup();
		expect(em('emergency=demo0')).toHaveLength(1);
		expect(em('emergency=demo9')).toHaveLength(8);
		expect(em('emergency=demo99')).toHaveLength(8);
	});

	it('uses place labels of different lengths and ids that start with demo:', () => {
		setup();
		const items = em('emergency=demo8');
		expect(new Set(items.map((i) => i.place?.length)).size).toBeGreaterThan(4);
		expect(new Set(items.map((i) => i.id)).size).toBe(8);
		for (const i of items) expect(i.id.startsWith('demo:')).toBe(true);
	});

	it('reaches the long size classes with eight items', () => {
		setup();
		expect(ok('emergency=demo8').emergency!.paint.classes).toMatch(/^rows-8 (long|xlong)$/);
	});

	it('speaks Spanish', () => {
		setup({ config: { language: 'es' } });
		const d = ok('emergency=demo');
		expect(d.emergency!.items[0].text).toBe('Fuga detectada: garaje');
		expect(d.emergency!.items[1].text).toMatch(/^Monóxido de carbono: /);
		expect(em('emergency=demo3')[2].text).toMatch(/^Humo detectado: /);
	});
});

describe('?actnow=demo and ?actnow=demoN', () => {
	it('gives two items for plain demo', () => {
		setup();
		const d = ok('actnow=demo');
		expect(d.actNow!.items).toHaveLength(2);
		expect(d.emergency).toBeNull();
		expect(d.actNow!.paint.lines).toHaveLength(2);
		expect(d.actNow!.paint.more).toBeNull();
		expect(d.actNow!.paint.classes).toMatch(/^rows-2/);
		expect(d.actNow!.paint.rows).toBe(2);
		expect(d.actNow!.paint.longest).toBe(Math.max(...d.actNow!.items.map((i) => [...i.text].length)));
	});

	it('gives N items from 1 to 6 and clamps beyond', () => {
		setup();
		for (let n = 1; n <= 6; n++) expect(act(`actnow=demo${n}`)).toHaveLength(n);
		expect(act('actnow=demo7')).toHaveLength(6);
		expect(act('actnow=demo0')).toHaveLength(1);
	});

	it('paints with the configured maxAlerts and a ready more line', () => {
		setup({ config: { maxAlerts: 3 } });
		const d = ok('actnow=demo5');
		expect(d.actNow!.items).toHaveLength(5);
		expect(d.actNow!.paint.lines).toHaveLength(3);
		expect(d.actNow!.paint.more).toBe('+2 more');
		expect(d.actNow!.paint.classes).toMatch(/^rows-4/);
		expect(d.actNow!.paint.rows).toBe(4);
		expect(d.actNow!.paint.longest).toBe(Math.max(...d.actNow!.items.slice(0, 3).map((i) => [...i.text].length)));
		setup({ config: { maxAlerts: 2, language: 'es' } });
		const es = ok('actnow=demo5');
		expect(es.actNow!.paint.lines).toHaveLength(2);
		expect(es.actNow!.paint.more).toBe('+3 más');
	});

	it('uses unique ids starting with demo: and invented text in the current language', () => {
		setup();
		const en = act('actnow=demo6');
		expect(new Set(en.map((i) => i.id)).size).toBe(6);
		for (const i of en) expect(i.id.startsWith('demo:')).toBe(true);
		expect(en[0].text).toBe('Severe Thunderstorm Warning until 9:15 PM');
		setup({ config: { language: 'es' } });
		const es = act('actnow=demo6');
		expect(es[0].text).toBe('Severe Thunderstorm Warning hasta las 9:15 PM');
		expect(es[1].text).toBe('Calidad del aire dañina: AQI 156');
	});

	it('writes the warning time in 24 hour style when the clock is 24 hour', () => {
		setup({ config: { timeFormat: '24' } });
		expect(act('actnow=demo')[0].text).toBe('Severe Thunderstorm Warning until 21:15');
	});
});

describe('?alert=demo and ?alert=demoN (the 1.x spelling)', () => {
	it('is one item for plain demo and N for demoN, like 1.x', () => {
		setup();
		expect(act('alert=demo')).toHaveLength(1);
		expect(act('alert=demo1')).toHaveLength(1);
		expect(act('alert=demo3')).toHaveLength(3);
		expect(act('alert=demo4')).toHaveLength(4);
		expect(act('alert=demo9')).toHaveLength(6);
		expect(ok('alert=demo').emergency).toBeNull();
	});

	it('gives the same items as actnow for the same count', () => {
		setup();
		expect(ok('alert=demo3')).toEqual(ok('actnow=demo3'));
	});

	it('lets actnow win when both are present', () => {
		setup();
		expect(act('alert=demo4&actnow=demo2')).toHaveLength(2);
	});
});

describe('both tiers at once', () => {
	it('carries both when both parameters are present', () => {
		setup();
		const d = ok('emergency=demo&actnow=demo');
		expect(d.emergency!.items).toHaveLength(2);
		expect(d.actNow!.items).toHaveLength(2);
	});
});

describe('the demo never touches the live state', () => {
	it('changes nothing in the server state', () => {
		setup();
		const before = JSON.stringify(S);
		ok('emergency=demo8&actnow=demo6');
		expect(JSON.stringify(S)).toBe(before);
	});
});

describe('R11 S8: a demo replaces only the tier the URL names', () => {
	it('?actnow=demo and ?alert=demo leave the emergency part null', () => {
		setup();
		for (const q of ['actnow=demo', 'actnow=demo3', 'alert=demo', 'alert=demo2']) {
			const d = ok(q);
			expect(d.emergency).toBeNull();
			expect(d.actNow!.items.length).toBeGreaterThan(0);
		}
	});

	it('?emergency=demo leaves the Act now part null', () => {
		setup();
		for (const q of ['emergency=demo', 'emergency=demo5']) {
			const d = ok(q);
			expect(d.actNow).toBeNull();
			expect(d.emergency!.items.length).toBeGreaterThan(0);
		}
	});

	it('?emergency=demo&actnow=demo sets both', () => {
		setup();
		const d = ok('emergency=demo&actnow=demo');
		expect(d.emergency).not.toBeNull();
		expect(d.actNow).not.toBeNull();
	});
});

describe('R11 S14: Spanish demo place labels', () => {
	it('uses Spanish labels in Spanish and English ones in English', () => {
		setup({ config: { language: 'es' } });
		const places = em('emergency=demo8').map((i) => i.place);
		expect(places).toContain('garaje');
		expect(places).toContain('cocina');
		expect(places.some((p) => p?.includes('sótano'))).toBe(true);
		expect(places).not.toContain('garage');
		expect(places).not.toContain('kitchen');
		expect(new Set(places.map((p) => p?.length)).size).toBeGreaterThan(4);
		expect(act('actnow=demo6').some((i) => /garage|kitchen|basement|laundry|attic/.test(i.text))).toBe(false);
		setup();
		expect(em('emergency=demo8').map((i) => i.place)).toContain('garage');
	});
});
