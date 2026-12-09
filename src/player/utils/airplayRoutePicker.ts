import { NativeModules, Platform } from "react-native";

export type AirplayRoutePickerOptions = {
	/** Pone primero los dispositivos de vídeo (Apple TV) en la lista. Por defecto, false. */
	prioritizesVideoDevices?: boolean;
};

type AirplayRoutePickerModule = {
	show: (options: Required<AirplayRoutePickerOptions>) => Promise<void>;
};

/**
 * Abre el selector de AirPlay del sistema.
 *
 * Sustituye a `showRoutePicker` de `react-airplay` (1.2 y 2.0), que simula un toque en un
 * `AVRoutePickerView` sin añadirlo a ninguna ventana: desde iOS 27.2, con el ciclo de vida
 * UIScene, eso no abre nada. El módulo nativo del player lo cuelga de la ventana de la escena
 * activa. Fuera de iOS no hace nada.
 */
export function showAirplayRoutePicker(options: AirplayRoutePickerOptions = {}): Promise<void> {
	if (Platform.OS !== "ios") {
		return Promise.resolve();
	}

	const native = NativeModules.RNVAirplayRoutePicker as AirplayRoutePickerModule | undefined;
	if (!native) {
		return Promise.reject(
			new Error(
				"RNVAirplayRoutePicker no está enlazado: reinstala los pods de react-native-video"
			)
		);
	}

	return native.show({ prioritizesVideoDevices: options.prioritizesVideoDevices ?? false });
}
