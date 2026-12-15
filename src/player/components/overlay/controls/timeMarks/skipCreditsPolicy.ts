import { CONTROL_ACTION } from "../../../../types/enums";
import type { ITimeMarkers } from "../../../../types";

export interface SkipCreditsAction {
	id: CONTROL_ACTION;
	value?: number;
}

/**
 * Qué hace el botón de saltar créditos (PLAYER-604).
 *
 * Si la app pasa `events.onNext`, va al siguiente vídeo. Si no, `NEXT` no haría nada: salta al
 * final de los créditos, o al del vídeo si la marca no lo trae, y el contenido acaba como siempre
 * (post-roll, `onEnd`).
 */
export const skipCreditsAction = (
	marker: Pick<ITimeMarkers, "end"> | undefined,
	duration: number | undefined,
	canGoNext: boolean
): SkipCreditsAction => {
	const end = marker?.end ?? duration;

	if (canGoNext || !end) {
		return { id: CONTROL_ACTION.NEXT };
	}

	return { id: CONTROL_ACTION.SEEK, value: end };
};
