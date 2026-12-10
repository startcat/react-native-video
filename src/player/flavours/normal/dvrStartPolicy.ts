/**
 * Arranque de un directo con DVR en el flavour normal (PLAYER-588).
 *
 * En la primera carga, `onSourceChanged` llama a `dvrProgressManager.reset()` antes de que el
 * `useEffect` cree el gestor, así que el goToLive diferido que arma `reset()` no existía y el
 * player se quedaba donde lo dejara el nativo. Se pide al crear el gestor (`initialGoToLive`):
 *
 *   - iOS: AVPlayer arranca a unos segundos del final del rango buscable y el goToLive lo lleva
 *     a ese final, como tras un cambio de fuente.
 *   - Android: no. ExoPlayer ya arranca en su posición por defecto del directo y el reposo que
 *     miden las apps (44–51 s en RFEF) está calibrado con ese arranque.
 */
export const shouldArmInitialGoToLive = (platformOS: string): boolean => platformOS === "ios";
