/** Lo que se espera a que IMA empiece el post-roll antes de dar el contenido por acabado. */
const POSTROLL_START_TIMEOUT_MS = 8000;

/**
 * El fin del contenido, retenido hasta que acaba el post-roll (EITB-2119). En iOS el reproductor avisa del fin
 * antes de que IMA ponga el post-roll, y la app pasaría al siguiente capítulo sin él. En Android ya llega después.
 */
export class ContentEndGate {
	private run: (() => void) | null = null;
	private timer: ReturnType<typeof setTimeout> | null = null;

	hold(run: () => void, waitForPostroll: boolean) {
		this.cancel();
		if (!waitForPostroll) {
			run();
			return;
		}
		this.run = run;
		this.timer = setTimeout(() => this.release(), POSTROLL_START_TIMEOUT_MS);
	}

	onAdStarted() {
		this.clearTimer();
	}

	onAdsFinished() {
		this.release();
	}

	cancel() {
		this.clearTimer();
		this.run = null;
	}

	private release() {
		const run = this.run;
		this.cancel();
		run?.();
	}

	private clearTimer() {
		if (this.timer) {
			clearTimeout(this.timer);
		}
		this.timer = null;
	}
}
