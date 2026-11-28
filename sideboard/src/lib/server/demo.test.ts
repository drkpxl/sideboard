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
		expect(d.tiers.emergency.map((i) => i.kind)).toEqual(['leak', 'co']);
		expect(d.tiers.emergency[0].text).toBe('Leak detected: garage');
		expect(d.tiers.emergency[1].text).toMatch(/^Carbon monoxide: .+, \d+ ppm$/);
		expect(d.tiers.actNow).toEqual([]);
		expect(d.emergency.classes).toMatch(/^rows-2/);
	});

	it('gives N items from 1 to 8, mixing leak, CO and smoke', () => {
		setup();
		for (let n = 1; n <= 8; n++) {
			const d = ok(`emergency=demo${n}`);
			expect(d.tiers.emergency).toHaveLength(n);
			expect(d.emergency.classes).toMatch(new RegExp(`^rows-${n}`));
		}
		const kinds = new Set(ok('emergency=demo8').tiers.emergency.map((i) => i.kind));
		expect(kinds).toEqual(new Set(['leak', 'co', 'smoke']));
	});

	it('clamps N to 1 through 8', () => {
		setup();
		expect(ok('emergency=demo0').tiers.emergency).toHaveLength(1);
		expect(ok('emergency=demo9').tiers.emergency).toHaveLength(8);
		expect(ok('emergency=demo99').tiers.emergency).toHaveLength(8);
	});

	it('uses place labels of different lengths and ids that start with demo:', () => {
		setup();
		const items = ok('emergency=demo8').tiers.emergency;
		expect(new Set(items.map((i) => i.place?.length)).size).toBeGreaterThan(4);
		expect(new Set(items.map((i) => i.id)).size).toBe(8);
		for (const i of items) expect(i.id.startsWith('demo:')).toBe(true);
	});

	it('reaches the long size classes with eight items', () => {
		setup();
		expect(ok('emergency=demo8').emergency.classes).toMatch(/^rows-8 (long|xlong)$/);
	});

	it('speaks Spanish', () => {
		setup({ config: { language: 'es' } });
		const d = ok('emergency=demo');
		expect(d.tiers.emergency[0].text).toBe('Fuga detectada: garage');
		expect(d.tiers.emergency[1].text).toMatch(/^Monóxido de carbono: /);
		expect(ok('emergency=demo3').tiers.emergency[2].text).toMatch(/^Humo detectado: /);
	});
});

describe('?actnow=demo and ?actnow=demoN', () => {
	it('gives two items for plain demo', () => {
		setup();
		const d = ok('actnow=demo');
		expect(d.tiers.actNow).toHaveLength(2);
		expect(d.tiers.emergency).toEqual([]);
		expect(d.emergency).toEqual({ classes: 'rows-0' });
		expect(d.actNow.lines).toHaveLength(2);
		expect(d.actNow.more).toBeNull();
		expect(d.actNow.classes).toMatch(/^rows-2/);
		expect(d.actNow.rows).toBe(2);
		expect(d.actNow.longest).toBe(Math.max(...d.tiers.actNow.map((i) => [...i.text].length)));
	});

	it('gives N items from 1 to 6 and clamps beyond', () => {
		setup();
		for (let n = 1; n <= 6; n++) expect(ok(`actnow=demo${n}`).tiers.actNow).toHaveLength(n);
		expect(ok('actnow=demo7').tiers.actNow).toHaveLength(6);
		expect(ok('actnow=demo0').tiers.actNow).toHaveLength(1);
	});

	it('paints with the configured maxAlerts and a ready more line', () => {
		setup({ config: { maxAlerts: 3 } });
		const d = ok('actnow=demo5');
		expect(d.tiers.actNow).toHaveLength(5);
		expect(d.actNow.lines).toHaveLength(3);
		expect(d.actNow.more).toBe('+2 more');
		expect(d.actNow.classes).toMatch(/^rows-4/);
		expect(d.actNow.rows).toBe(4);
		expect(d.actNow.longest).toBe(Math.max(...d.tiers.actNow.slice(0, 3).map((i) => [...i.text].length)));
		setup({ config: { maxAlerts: 2, language: 'es' } });
		const es = ok('actnow=demo5');
		expect(es.actNow.lines).toHaveLength(2);
		expect(es.actNow.more).toBe('+3 más');
	});

	it('uses unique ids starting with demo: and invented text in the current language', () => {
		setup();
		const en = ok('actnow=demo6').tiers.actNow;
		expect(new Set(en.map((i) => i.id)).size).toBe(6);
		for (const i of en) expect(i.id.startsWith('demo:')).toBe(true);
		expect(en[0].text).toBe('Severe Thunderstorm Warning until 9:15 PM');
		setup({ config: { language: 'es' } });
		const es = ok('actnow=demo6').tiers.actNow;
		expect(es[0].text).toBe('Severe Thunderstorm Warning hasta 9:15 PM');
		expect(es[1].text).toBe('Calidad del aire dañina: AQI 156');
	});

	it('writes the warning time in 24 hour style when the clock is 24 hour', () => {
		setup({ config: { timeFormat: '24' } });
		expect(ok('actnow=demo').tiers.actNow[0].text).toBe('Severe Thunderstorm Warning until 21:15');
	});
});

describe('?alert=demo and ?alert=demoN (the 1.x spelling)', () => {
	it('is one item for plain demo and N for demoN, like 1.x', () => {
		setup();
		expect(ok('alert=demo').tiers.actNow).toHaveLength(1);
		expect(ok('alert=demo1').tiers.actNow).toHaveLength(1);
		expect(ok('alert=demo3').tiers.actNow).toHaveLength(3);
		expect(ok('alert=demo4').tiers.actNow).toHaveLength(4);
		expect(ok('alert=demo9').tiers.actNow).toHaveLength(6);
		expect(ok('alert=demo').tiers.emergency).toEqual([]);
	});

	it('gives the same items as actnow for the same count', () => {
		setup();
		expect(ok('alert=demo3')).toEqual(ok('actnow=demo3'));
	});

	it('lets actnow win when both are present', () => {
		setup();
		expect(ok('alert=demo4&actnow=demo2').tiers.actNow).toHaveLength(2);
	});
});

describe('both tiers at once', () => {
	it('carries both when both parameters are present', () => {
		setup();
		const d = ok('emergency=demo&actnow=demo');
		expect(d.tiers.emergency).toHaveLength(2);
		expect(d.tiers.actNow).toHaveLength(2);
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
