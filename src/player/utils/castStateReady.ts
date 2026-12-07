/**
 * Decide si el Player ya puede elegir flavour (Cast o normal).
 *
 * `useCastState` de react-native-google-cast vale `undefined` hasta que resuelve
 * `CastContext.getCastState()` (o `null` si el contexto de Cast aún no existe). Antes el Player
 * esperaba siempre `DEFAULT_CAST_CONFIG.initializationDelay` (200 ms) antes de montar nada, aunque
 * el estado llegara a los pocos milisegundos: ese tiempo se sumaba al arranque de cada reproducción
 * (CXF-1529). Ahora monta en cuanto conoce el estado, y el temporizador queda como red por si el
 * estado no llega nunca.
 *
 * @param timerElapsed - si ya ha vencido `initializationDelay`
 * @param castState - el valor actual de `useCastState()`
 */
export function isCastStateReady(timerElapsed: boolean, castState: string | null | undefined): boolean {
	return timerElapsed || (typeof castState === "string" && castState.length > 0);
}
