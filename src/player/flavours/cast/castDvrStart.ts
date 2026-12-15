/**
 * Dónde empieza un directo con DVR en la tele (PLAYER-600).
 *
 * El receptor puede empezar al inicio de la ventana (horas atrás), y el gestor
 * de DVR lo lleva al directo con el salto que deja armado `reset()`. Fallaba en
 * dos casos:
 *
 * - Al unirse a lo que ya suena no hay carga: la posición es la que eligió el
 *   usuario. Si la app lo pide (`playerProgress.keepCastPosition`), o si este
 *   player vuelve a la tele tras perder la conexión, sigue donde está.
 * - Ese salto se puede perder: `onLoad` lo cancela si llega antes que el primer
 *   progreso, o la tele no le hace caso porque aún está cargando. Si una vez
 *   cargado sigue al inicio de la ventana, se vuelve a pedir una vez.
 *
 * Aun así, al inicio de la ventana también se salta: es una carga
 * que aún no había llegado al directo, no un sitio elegido por el usuario.
 */

/** Segundos desde el inicio de la ventana que cuentan como recién cargado. */
export const WINDOW_START_SECONDS = 30;
/** Ventanas más cortas no se tocan: su inicio ya está junto al directo. */
export const MIN_WINDOW_SECONDS = 60;
/** Tiempo desde la carga en el que se mira si está al inicio. */
export const START_CHECK_MS = 10_000;
/** Lo que se espera a un salto al directo ya pedido antes de repetirlo. */
export const SEEK_WAIT_MS = 2_500;

export interface CastDvrProgress {
	currentTime?: number | null;
	seekableDuration: number;
}

export class CastDvrStart {
	private started = false;
	private loadedAt: number | null = null;
	private settled = false;
	private kept = false;

	constructor(private readonly now: () => number = Date.now) {}

	/** Contenido nuevo: se decide otra vez. */
	reset(): void {
		this.started = false;
		this.loadedAt = null;
		this.settled = false;
		this.kept = false;
	}

	/** Nada de saltos iniciales: la tele sigue donde estaba, o aún no se sabe. */
	holdsPosition(keepRequested?: boolean): boolean {
		return this.kept || (!this.started && !!keepRequested);
	}

	/**
	 * Al unirse, el primer progreso puede traer la duración y un 0 que aún no es
	 * la posición de la tele: con él no se decide nada.
	 */
	waitsForPosition({ currentTime }: CastDvrProgress, keepRequested?: boolean): boolean {
		return !this.started && !!keepRequested && !currentTime;
	}

	/**
	 * Antes de dar el progreso al gestor de DVR. `true` (una sola vez): hay que
	 * cancelar su salto al directo.
	 */
	shouldKeep(
		{ currentTime, seekableDuration }: CastDvrProgress,
		keepRequested?: boolean
	): boolean {
		if (this.started || seekableDuration <= 0) return false;
		this.started = true;
		if (!keepRequested || (currentTime ?? 0) <= WINDOW_START_SECONDS) return false;
		this.kept = true;
		this.settled = true;
		return true;
	}

	/**
	 * Después de dárselo, con el contenido ya cargado. `true` (una sola vez): la
	 * tele se ha quedado al inicio de la ventana y hay que llevarla al directo.
	 *
	 * - `seeking`: ya hay un salto al directo pedido; se le da un tiempo.
	 * - `guarded`: el salto llegó y el vigilante del flavour aún corrige si la
	 *   tele vuelve atrás.
	 * - `handled`: el usuario ha movido la barra, hay un salto tras un anuncio o
	 *   se quiere ver el programa desde el principio.
	 */
	shouldGoLive(
		{ currentTime, seekableDuration }: CastDvrProgress,
		{ seeking, guarded, handled }: { seeking: boolean; guarded: boolean; handled: boolean }
	): boolean {
		if (this.settled || !this.started) return false;
		this.loadedAt ??= this.now();
		const elapsed = this.now() - this.loadedAt;
		if (handled || elapsed > START_CHECK_MS) {
			this.settled = true;
			return false;
		}
		if (
			guarded ||
			(seeking && elapsed < SEEK_WAIT_MS) ||
			seekableDuration < MIN_WINDOW_SECONDS ||
			(currentTime ?? 0) > WINDOW_START_SECONDS
		)
			return false;
		this.settled = true;
		return true;
	}
}
