import type { OnReceiveAdEventData } from "../../../../types/events";

export type AdOverlayState = {
	/** Posición del anuncio en su corte, desde 1. */
	position?: number;
	/** Anuncios del corte. */
	total?: number;
	remainingSeconds?: number;
};

const toNumber = (value: unknown): number | undefined => {
	const number = value === undefined || value === null || value === "" ? NaN : Number(value);
	return Number.isFinite(number) ? number : undefined;
};

/** Segundos que le quedan al anuncio: iOS manda `currentTime` en segundos y Android `position` en milisegundos. */
function getRemainingSeconds(data: Record<string, unknown>): number | undefined {
	const duration = toNumber(data.duration);
	const seconds = toNumber(data.currentTime);
	const millis = toNumber(data.position);
	if (duration === undefined) {
		return undefined;
	}
	if (seconds !== undefined) {
		return Math.max(0, Math.ceil(duration - seconds));
	}
	return millis !== undefined ? Math.max(0, Math.ceil((duration - millis) / 1000)) : undefined;
}

/** Lo que enseña `components.adOverlay` tras un evento de IMA; null si no hay anuncio (EITB-2119). */
export function nextAdOverlayState(
	state: AdOverlayState | null,
	{ event, data }: OnReceiveAdEventData
): AdOverlayState | null {
	const values = (data ?? {}) as Record<string, unknown>;
	switch (event) {
		case "STARTED": {
			const duration = toNumber(values.duration);
			return {
				position: toNumber(values.adPosition),
				total: toNumber(values.totalAds),
				remainingSeconds: duration !== undefined ? Math.ceil(duration) : undefined,
			};
		}
		case "AD_PROGRESS": {
			const remainingSeconds = getRemainingSeconds(values);
			if (!state || remainingSeconds === undefined) {
				return state;
			}
			return remainingSeconds === state.remainingSeconds
				? state
				: { ...state, remainingSeconds };
		}
		case "CONTENT_RESUME_REQUESTED":
		case "ALL_ADS_COMPLETED":
		case "ERROR":
			return null;
		default:
			return state;
	}
}
