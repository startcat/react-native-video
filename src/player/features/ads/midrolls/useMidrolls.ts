import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import type { OnReceiveAdEventData } from "../../../../types/events";
import { ContentEndGate } from "./contentEndGate";
import { parseCuePoints } from "./midrollEvents";
import { MidrollSession } from "./midrollSession";

/** En Android ExoPlayer elige el anuncio en el salto: JS lo dice antes. En iOS, IMA lo ofrece y JS contesta. */
const DECIDES_ON_SEEK = Platform.OS === "android";

export type UseMidrollsOptions = {
	/** `playerAds.midrolls`: sin él, IMA pone los cortes por su cuenta, como siempre. */
	midrolls?: { allowed: boolean };
	/** Contenido en curso: si IMA vuelve a pedir sus anuncios, los cortes vistos siguen vistos. */
	getContentKey: () => unknown;
	/** Punto de inicio del contenido en curso (s). */
	getStartPosition: () => number;
	/** iOS: respuesta al corte que ha ofrecido IMA. */
	resolveAdBreak: (play: boolean) => void;
};

/** Los mid-rolls del VMAP con las reglas de EITB-2119: decide los cortes y da las marcas de la barra. */
export function useMidrolls({
	midrolls,
	getContentKey,
	getStartPosition,
	resolveAdBreak,
}: UseMidrollsOptions) {
	const sessionRef = useRef<MidrollSession | null>(null);
	const contentKeyRef = useRef<unknown>(undefined);
	const endGateRef = useRef(new ContentEndGate());
	const [marks, setMarks] = useState<number[]>([]);
	const isControlled = !!midrolls;
	const allowed = midrolls?.allowed === true;

	useEffect(() => {
		const endGate = endGateRef.current;
		return () => endGate.cancel();
	}, []);

	const startSession = useCallback(
		(cuePoints: number[]) => {
			const contentKey = getContentKey();
			if (!sessionRef.current || contentKeyRef.current !== contentKey) {
				contentKeyRef.current = contentKey;
				setMarks([]);
				sessionRef.current = new MidrollSession({
					allowed,
					startPosition: getStartPosition(),
					onMarksChange: setMarks,
				});
			}
			sessionRef.current.setCuePoints(cuePoints);
		},
		[allowed, getContentKey, getStartPosition]
	);

	const onAdEvent = useCallback(
		(e: OnReceiveAdEventData) => {
			if (!isControlled) {
				return;
			}
			const data = (e.data ?? {}) as Record<string, unknown>;
			const timeOffset = Number(data.timeOffset ?? data.adBreakTime ?? 0);
			const session = sessionRef.current;
			switch (e.event) {
				case "AD_CUE_POINTS":
					startSession(parseCuePoints(data.cuePoints));
					break;
				case "AD_BREAK_READY":
					if (DECIDES_ON_SEEK) {
						session?.onBreakOffered(timeOffset);
					} else {
						resolveAdBreak(
							session?.onBreakReady(timeOffset, Number(data.contentTime ?? 0)) ??
								timeOffset <= 0
						);
					}
					break;
				case "AD_BREAK_DROPPED":
				case "AD_BREAK_FETCH_ERROR":
					session?.onBreakDropped(timeOffset);
					if (timeOffset < 0) {
						endGateRef.current.onAdsFinished();
					}
					break;
				case "STARTED":
					endGateRef.current.onAdStarted();
					session?.onBreakStarted(timeOffset);
					break;
				// Con ERROR acaba el corte, no los demás.
				case "ERROR":
				case "CONTENT_RESUME_REQUESTED":
					session?.onBreakEnded();
					endGateRef.current.onAdsFinished();
					break;
				case "ALL_ADS_COMPLETED":
					session?.onAdsGone();
					endGateRef.current.onAdsFinished();
					break;
			}
		},
		[isControlled, resolveAdBreak, startSession]
	);

	const onContentTime = useCallback((contentTime: number, rate?: number) => {
		endGateRef.current.onPosition(contentTime);
		sessionRef.current?.onContentTime(contentTime, rate);
	}, []);

	/** Corte (s) que suena con un salto a `time`, -1 si ninguno. `undefined` cuando no lo decide el salto. */
	const getSeekAdBreak = useCallback(
		(time: number): number | undefined => {
			endGateRef.current.onPosition(time);
			if (!isControlled || !DECIDES_ON_SEEK) {
				return undefined;
			}
			return sessionRef.current?.planSeek(time) ?? -1;
		},
		[isControlled]
	);

	/** Fin del contenido: en iOS llega antes del post-roll, y `run` espera a que acabe. */
	const onContentEnd = useCallback(
		(run: () => void) => {
			const isPostrollPending =
				isControlled && !DECIDES_ON_SEEK && !!sessionRef.current?.hasPostroll();
			const contentKey = getContentKey();
			endGateRef.current.hold(() => {
				// Con otro contenido ya puesto, este fin no es el suyo.
				if (getContentKey() === contentKey) {
					run();
				}
			}, isPostrollPending);
		},
		[getContentKey, isControlled]
	);

	return {
		controlAdBreaks: isControlled,
		skipMidrolls: isControlled && !allowed,
		midrollMarks: marks,
		onAdEvent,
		onContentTime,
		getSeekAdBreak,
		onContentEnd,
	};
}
