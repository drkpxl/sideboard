/**
 * Stage scaling: the fit factor for the fixed 1280 by 800 design stage (the Credenza frames are
 * drawn in CSS pixels on it), using the 1.x `viewportSize()` logic.
 *
 * The fit is `min(w / 1280, h / 800)`, rounded down to a grid of 1/160 device pixel per stage pixel.
 * On that grid the scaled stage is a whole number of device pixels in both directions (1280 and 800
 * are both multiples of 160 / 160), and the stage is placed on a whole device pixel too. A stage
 * edge that falls inside a device pixel is anti-aliased twice, once per layer, and the walnut under
 * the seam shows through in the margin. The step costs at most 0.6 percent of the size.
 *
 * `stage.fit`, `stage.x` and `stage.y` (the stage's offset in CSS pixels) are null on the server and
 * until mount. The stage CSS has defaults that are exact for the 1280 by 800 target, so nothing jumps.
 *
 * `start()` computes on mount and on `resize`, `orientationchange` and
 * `visualViewport` resize; the layout also calls `update()` on every clock
 * tick, because some kiosk WebViews never fire resize. `start()` returns a
 * function that removes every listener.
 */
const W = 1280;
const H = 800;
/** Device pixels per stage pixel move in steps of 1 / GRID. */
const GRID = 160;

function viewportSize(): { w: number; h: number } {
	// Kiosk WebViews can disagree between layout viewport, visual viewport and
	// window size. Trust the smallest credible answer.
	const candidates: [number | undefined, number | undefined][] = [
		[document.documentElement.clientWidth, document.documentElement.clientHeight],
		[window.visualViewport?.width, window.visualViewport?.height],
		[window.innerWidth, window.innerHeight]
	];
	let w = Infinity;
	let h = Infinity;
	for (const [cw, ch] of candidates) {
		if (cw !== undefined && cw > 0) w = Math.min(w, cw);
		if (ch !== undefined && ch > 0) h = Math.min(h, ch);
	}
	return Number.isFinite(w) && Number.isFinite(h) ? { w, h } : { w: W, h: H };
}

class Stage {
	fit = $state<number | null>(null);
	x = $state<number | null>(null);
	y = $state<number | null>(null);
	#last = '';

	update = (): void => {
		const { w, h } = viewportSize();
		const dpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
		const exact = Math.min((w * dpr) / W, (h * dpr) / H);
		// Device pixels per stage pixel, on the grid. Below one grid step there is nothing to snap to.
		const stepped = Math.floor(exact * GRID + 1e-6) / GRID;
		const k = stepped > 0 ? stepped : exact;
		const fit = k / dpr;
		const x = Math.round((w * dpr - W * k) / 2) / dpr;
		const y = Math.round((h * dpr - H * k) / 2) / dpr;
		// Avoid re-rendering for sub-pixel noise. `#last` is plain so this never reads state.
		const key = `${fit.toFixed(6)} ${x.toFixed(4)} ${y.toFixed(4)}`;
		if (key !== this.#last) {
			this.#last = key;
			this.fit = fit;
			this.x = x;
			this.y = y;
		}
	};

	start(): () => void {
		this.update();
		window.addEventListener('resize', this.update);
		window.addEventListener('orientationchange', this.update);
		const vv = window.visualViewport ?? null;
		vv?.addEventListener('resize', this.update);
		return () => {
			window.removeEventListener('resize', this.update);
			window.removeEventListener('orientationchange', this.update);
			vv?.removeEventListener('resize', this.update);
		};
	}
}

export const stage = new Stage();
