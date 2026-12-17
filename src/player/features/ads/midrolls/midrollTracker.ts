/**
 * Qué mid-roll de un VMAP puede sonar (EITB-2119). Puerto literal del `ImaMidrollTracker` de la web
 * de EITB (`ott/eitb/monorepo`, EITB-1940), con las reglas acordadas con el cliente: si aquí cambia
 * una regla, tiene que cambiar también allí. El algoritmo y sus tests son los mismos a propósito.
 *
 * El fork añade tres opciones, marcadas con «EITB-2119»; sin ellas se comporta como la web. El avance que cuenta
 * como salto depende de la velocidad, dos avances seguidos no pierden el corte del primero, y al sonar un corte se
 * olvida el que ganó otro salto mientras el primero arrancaba.
 *
 * En un salto, IMA va a por el último corte sin ver antes del destino, en los dos sentidos, y un
 * corte descartado se da por gastado. Un corte suena cuando la reproducción llega a él, cuando es el
 * último que se salta un avance, o cuando un retroceso va a por él y no queda otro pendiente a un
 * minuto o menos por delante.
 */

export type MidrollTrackerHooks = {
	/** VMAP cue points in IMA's timeline (0 preroll, -1 postroll). */
	getCuePoints(): number[];
	/** Whether this session would play a mid-roll at that cue (flag, device, start position). */
	isPlayable(cue: number): boolean;
	/**
	 * Forward move that counts as a seek. The web reads several times a second and uses the default; the fork reads
	 * once a second, so at 2x a plain read already moves 2 s (EITB-2119).
	 */
	getSeekJumpSeconds?(): number;
	/** A second forward seek that skips no cue keeps the break the first one earned; the web loses it (EITB-2119). */
	keepsDueAcrossSeeks?: boolean;
	/**
	 * A break that starts drops the one a second seek earned while the first was loading; the web would play both in a
	 * row (EITB-2119).
	 */
	clearsDueOnBreak?: boolean;
	/** Playback went through cues for the first time: IMA is done with them, so their marks go. */
	onCuesPassed?(): void;
};

// A forward move larger than this between two IMA polls is a seek, not playback (IMA polls several times a second).
const SEEK_JUMP_SECONDS = 2;

// In playback a cue is due a little before the read that reaches it: IMA may start its break on that same poll.
const PLAYBACK_LOOKAHEAD_SECONDS = 0.5;

// A seek back landing this close before a pending cue waits for it: the cue IMA goes for behind the landing is dropped.
const NEAR_CUE_SECONDS = 60;

export class MidrollTracker {
	private lastPlayhead: number | null = null;

	// Cues whose break played: never due again.
	private readonly playedCues = new Set<number>();

	// Cues IMA fired, so never fires again: playback went through them (with a break or no fill), or IMA went for
	// them out of turn and the break was dropped (measured 10/11/2026). A cue a seek only skipped stays pending.
	private readonly firedCues = new Set<number>();

	// Cues IMA may play now: reached by playback, the latest a forward seek skipped, or the one a seek back goes for.
	private readonly dueCues = new Set<number>();

	// A mid-roll played and the content has not moved on since: a seek now is the same trip, with no second break.
	private isTripBreakPlayed = false;

	constructor(private readonly hooks: MidrollTrackerHooks) {}

	/** IMA reads the real content time: this only notes the cues playback and seeks reach on the way. */
	public playhead(contentTime: number): number {
		const previous = this.lastPlayhead;
		this.lastPlayhead = contentTime;
		if (previous !== null) {
			this.noteMove(previous, contentTime);
		}
		return contentTime;
	}

	/** Whether the break IMA starts at `cue` may play. Any other is IMA going back for a cue nobody has watched. */
	public isDue(cue: number): boolean {
		// Before IMA's first read there is nothing to judge by: better an ad than a dropped one.
		return this.lastPlayhead === null || this.dueCues.has(cue);
	}

	/** Whether `cue` lies ahead of the playhead: IMA loads a break seconds before playback reaches it. */
	public isAhead(cue: number): boolean {
		return this.lastPlayhead !== null && cue > this.lastPlayhead;
	}

	/** IMA went for the cue out of turn and its break was dropped: IMA counts it as spent and never fires it again. */
	public markDropped(cue: number) {
		this.dueCues.delete(cue);
		this.firedCues.add(cue);
	}

	/** The cue's break played: it never plays again, and until the content moves on no seek earns another one. */
	public markPlayed(cue: number) {
		if (this.hooks.clearsDueOnBreak) {
			this.dueCues.clear();
		}
		this.dueCues.delete(cue);
		this.playedCues.add(cue);
		this.isTripBreakPlayed = true;
	}

	/** Whether `cue` will not play any more, for the progress-bar marks: its break played, or IMA already fired it. */
	public isPassed(cue: number): boolean {
		return this.playedCues.has(cue) || this.firedCues.has(cue);
	}

	private noteMove(previous: number, contentTime: number) {
		const cuePoints = this.hooks.getCuePoints();
		if (contentTime < previous) {
			this.noteSeekBack(contentTime, cuePoints);
			return;
		}
		if (contentTime - previous <= (this.hooks.getSeekJumpSeconds?.() ?? SEEK_JUMP_SECONDS)) {
			this.notePlayback(previous, contentTime, cuePoints);
			return;
		}
		// A forward seek: the latest playable cue it skipped that IMA never fired may play, as IMA picks it, unless this
		// trip already had its break. The other cues it skipped stay pending until playback reaches them.
		const skipped = this.isTripBreakPlayed
			? []
			: cuePoints.filter(
					cue =>
						cue > previous &&
						cue <= contentTime &&
						this.isPending(cue) &&
						this.hooks.isPlayable(cue)
				);
		if (this.hooks.keepsDueAcrossSeeks && !skipped.length && !this.isTripBreakPlayed) {
			this.dueCues.forEach(cue => {
				if (!this.isPending(cue)) {
					this.dueCues.delete(cue);
				}
			});
			return;
		}
		this.dueCues.clear();
		if (skipped.length) {
			this.dueCues.add(Math.max(...skipped));
		}
	}

	/**
	 * IMA goes for the latest pending cue behind the landing, and dropping it would spend it for good: it plays, unless
	 * the trip already had its break or a pending cue comes within a minute (then that one plays and this one is lost).
	 */
	private noteSeekBack(landing: number, cuePoints: number[]) {
		this.dueCues.clear();
		const behind = cuePoints.filter(cue => cue > 0 && cue <= landing && this.isPending(cue));
		if (this.isTripBreakPlayed || !behind.length) {
			return;
		}
		const target = Math.max(...behind);
		const hasNearCue = cuePoints.some(
			cue =>
				cue > landing &&
				cue - landing <= NEAR_CUE_SECONDS &&
				this.isPending(cue) &&
				this.hooks.isPlayable(cue)
		);
		if (!hasNearCue && this.hooks.isPlayable(target)) {
			this.dueCues.add(target);
		}
	}

	private notePlayback(previous: number, contentTime: number, cuePoints: number[]) {
		if (contentTime > previous) {
			this.isTripBreakPlayed = false; // the content moved on: the next seek is a trip of its own
		}
		cuePoints
			.filter(
				cue =>
					cue > previous &&
					cue <= contentTime + PLAYBACK_LOOKAHEAD_SECONDS &&
					!this.playedCues.has(cue)
			)
			.forEach(cue => this.dueCues.add(cue));
		const crossed = cuePoints.filter(
			cue => cue > previous && cue <= contentTime && !this.firedCues.has(cue)
		);
		crossed.forEach(cue => this.firedCues.add(cue));
		if (crossed.length) {
			this.hooks.onCuesPassed?.();
		}
	}

	private isPending(cue: number): boolean {
		return !this.playedCues.has(cue) && !this.firedCues.has(cue);
	}
}
