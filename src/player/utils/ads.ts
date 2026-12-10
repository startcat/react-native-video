import { OnReceiveAdEventData } from "react-native-video";

export const onAdStarted = (e: OnReceiveAdEventData) => {
	// require('~/api/analytics').log('ad_served', {
	//     ad_id: Number(e.ad_id) || '',
	//     creative_id: e.creative_id || '',
	//     skippable: !!e.skippable || false,
	//     duration: e.duration || 0,
	//     title: e.title || ''
	// });
};

/**
 * PLAYER-584: pasa un tiempo de IMA de `playerAds` (en ms) a su prop nativa.
 * Solo vale un número finito mayor que 0, redondeado a ms enteros (mínimo 1);
 * cualquier otro valor da `undefined` y el nativo se queda con el tiempo de IMA.
 */
export const toAdTimeoutMs = (value?: number | null): number | undefined =>
	typeof value === "number" && Number.isFinite(value) && value > 0
		? Math.max(1, Math.round(value))
		: undefined;

/**
 * PLAYER-584: `adTagUrl` para el receptor de Cast. Un VAST/VMAP en línea (`data:`)
 * no se manda: iría entero en el LOAD (límite de 64 KB) y en el log de depuración.
 * Con él, Cast reproduce sin anuncios.
 */
export const toCastAdTagUrl = (adTagUrl?: string | null): string | undefined =>
	typeof adTagUrl === "string" && adTagUrl.length > 0 && !/^data:/i.test(adTagUrl)
		? adTagUrl
		: undefined;
