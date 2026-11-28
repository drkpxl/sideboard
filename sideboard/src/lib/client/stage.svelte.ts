/**
 * Stage scaling: the fit factor `min(w / 1920, h / 1200)` for the fixed
 * 1920 by 1200 design stage, using the 1.x `viewportSize()` logic.
 *
 * `stage.fit` is null on the server and until mount. The stage CSS has a
 * default that is exact for the 1280 by 800 target, so nothing jumps.
 *
 * `start()` computes on mount and on `resize`, `orientationchange` and
 * `visualViewport` resize; the layout also calls `update()` on every clock
 * tick, because some kiosk WebViews never fire resize. `start()` returns a
 * function that removes every listener.
 */
const W = 1920;
const H = 1200;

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
	#last: number | null = null;

	update = (): void => {
		const { w, h } = viewportSize();
		const next = Math.min(w / W, h / H);
		// Avoid re-rendering for sub-pixel noise. `#last` is plain so this never reads state.
		if (this.#last === null || Math.abs(this.#last - next) > 1e-6) {
			this.#last = next;
			this.fit = next;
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
