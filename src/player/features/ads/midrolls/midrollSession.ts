import { MidrollTracker } from "./midrollTracker";

/** Un corte hasta este margen (s) después del punto de inicio no suena, como en la web. */
const START_POSITION_TOLERANCE_SECONDS = 1;

/** El progreso nativo llega una vez por segundo: cada lectura avanza `rate` segundos, más el retraso del evento. */
const READ_JITTER_SECONDS = 1;

/** Tras un salto pedido con `planSeek`, lo que se espera a que el reproductor llegue a su destino. */
const SEEK_SETTLE_MS = 3000;

export type MidrollSessionOptions = {
	/** Si esta reproducción lleva mid-rolls. Si no, IMA los ofrece igual y se descartan. */
	allowed: boolean;
	/** Punto de inicio del contenido (s): ni un corte en él ni antes. */
	startPosition: number;
	/** Cortes pendientes (s) para la barra, solo cuando cambian. */
	onMarksChange?: (marks: number[]) => void;
};

/**
 * Los mid-rolls de una reproducción (EITB-2119), con las reglas de `MidrollTracker`. Lleva también la lista de
 * cortes pendientes para las marcas de la barra.
 *
 * - iOS: IMA ofrece cada corte y `onBreakReady` decide si suena.
 * - Android: ExoPlayer elige el anuncio en el propio salto, así que `planSeek` dice antes cuál toca.
 */
export class MidrollSession {
	private cuePoints: number[] = [];
	private marks: number[] = [];
	private rate = 1;
	private hasRead = false;
	/** Destino del último `planSeek` mientras el reproductor no llega a él. */
	private pendingSeek: { to: number; expiresAt: number } | null = null;
	/** Corte aceptado que aún no ha empezado. */
	private openBreak: number | null = null;
	private readonly tracker: MidrollTracker;

	constructor(private readonly options: MidrollSessionOptions) {
		this.tracker = new MidrollTracker({
			getCuePoints: () => this.cuePoints,
			isPlayable: cue => this.isPlayable(cue),
			getSeekJumpSeconds: () => this.seekJumpSeconds(),
			keepsDueAcrossSeeks: true,
			clearsDueOnBreak: true,
			onCuesPassed: () => this.publishMarks(),
		});
	}

	/** Cortes del VMAP en segundos de contenido: 0 pre-roll, -1 post-roll. */
	setCuePoints(cuePoints: readonly number[]) {
		this.cuePoints = cuePoints.filter(cue => Number.isFinite(cue));
		this.publishMarks();
	}

	/** Posición del contenido. No se llama durante un anuncio. */
	onContentTime(contentTime: number, rate = 1, now = Date.now()) {
		this.rate = rate;
		if (this.pendingSeek) {
			const { to, expiresAt } = this.pendingSeek;
			const isSettled = Math.abs(contentTime - to) <= this.seekJumpSeconds();
			// Lecturas de antes del salto que llegan después de pedirlo: no son un retroceso.
			if (!isSettled && now < expiresAt) {
				return;
			}
			this.pendingSeek = null;
			if (isSettled && contentTime < to) {
				return;
			}
		}
		this.hasRead = true;
		this.tracker.playhead(contentTime);
	}

	/** Android: se va a saltar a `to`. Devuelve el corte (s) que suena con el salto, o null. */
	planSeek(to: number, now = Date.now()): number | null {
		if (!this.hasRead) {
			this.hasRead = true;
			this.tracker.playhead(this.options.startPosition);
		}
		this.tracker.playhead(to);
		this.pendingSeek = { to, expiresAt: now + SEEK_SETTLE_MS };
		const due = this.cuePoints.filter(
			cue => cue <= to && this.isPlayable(cue) && this.tracker.isDue(cue)
		);
		return due.length ? Math.max(...due) : null;
	}

	/** iOS: IMA ofrece el corte de `timeOffset` con el contenido en `contentTime`: si suena o no. */
	onBreakReady(timeOffset: number, contentTime: number): boolean {
		if (timeOffset <= 0) {
			return true;
		}
		// El progreso llega cada segundo e IMA puede ofrecer el corte antes de la lectura que lo alcanza.
		this.hasRead = true;
		this.tracker.playhead(contentTime);
		if (this.isPlayable(timeOffset) && this.tracker.isDue(timeOffset)) {
			this.onBreakOffered(timeOffset);
			return true;
		}
		this.onBreakDropped(timeOffset);
		return false;
	}

	/** El corte va a empezar. Si acaba sin haber sonado, se da por gastado. */
	onBreakOffered(timeOffset: number) {
		this.openBreak = timeOffset > 0 ? timeOffset : null;
	}

	onBreakStarted(timeOffset: number) {
		this.openBreak = null;
		if (timeOffset <= 0) {
			return;
		}
		this.tracker.markPlayed(timeOffset);
		this.publishMarks();
	}

	/** Fin del corte. Si no llegó a sonar ningún anuncio (vacío o roto), IMA no lo vuelve a ofrecer. */
	onBreakEnded() {
		if (this.openBreak !== null) {
			this.onBreakDropped(this.openBreak);
		}
	}

	/** IMA ya no va a ofrecer ese corte. */
	onBreakDropped(timeOffset: number) {
		if (this.openBreak === timeOffset) {
			this.openBreak = null;
		}
		if (timeOffset <= 0) {
			return;
		}
		this.tracker.markDropped(timeOffset);
		this.publishMarks();
	}

	/** IMA no va a poner más cortes en esta reproducción (fallo de carga, o ya los ha puesto todos). */
	onAdsGone() {
		this.setCuePoints([]);
	}

	hasPostroll(): boolean {
		return this.cuePoints.includes(-1);
	}

	getMarks(): number[] {
		return this.marks;
	}

	private seekJumpSeconds(): number {
		return Math.max(2, this.rate + READ_JITTER_SECONDS);
	}

	private isPlayable(cue: number): boolean {
		return (
			this.options.allowed &&
			cue > 0 &&
			cue > this.options.startPosition + START_POSITION_TOLERANCE_SECONDS
		);
	}

	private publishMarks() {
		const pending = this.cuePoints.filter(
			cue => this.isPlayable(cue) && !this.tracker.isPassed(cue)
		);
		const marks = Array.from(new Set(pending)).sort((a, b) => a - b);
		if (
			marks.length === this.marks.length &&
			marks.every((mark, i) => mark === this.marks[i])
		) {
			return;
		}
		this.marks = marks;
		this.options.onMarksChange?.(marks);
	}
}
