import { NativeModules, Platform } from "react-native";
import { showAirplayRoutePicker } from "../airplayRoutePicker";

jest.mock("react-native", () => ({ Platform: { OS: "ios" }, NativeModules: {} }), {
	virtual: true,
});

const setOS = (os: string) => {
	(Platform as { OS: string }).OS = os;
};

const setNativeModule = (module: unknown) => {
	(NativeModules as Record<string, unknown>).RNVAirplayRoutePicker = module;
};

describe("showAirplayRoutePicker", () => {
	afterEach(() => {
		setOS("ios");
		setNativeModule(undefined);
	});

	it("en iOS abre el selector con el módulo nativo del player", async () => {
		const show = jest.fn().mockResolvedValue(undefined);
		setNativeModule({ show });

		await showAirplayRoutePicker({ prioritizesVideoDevices: true });

		expect(show).toHaveBeenCalledWith({ prioritizesVideoDevices: true });
	});

	it("sin opciones no prioriza los dispositivos de vídeo, como react-airplay", async () => {
		const show = jest.fn().mockResolvedValue(undefined);
		setNativeModule({ show });

		await showAirplayRoutePicker();

		expect(show).toHaveBeenCalledWith({ prioritizesVideoDevices: false });
	});

	it("propaga el error del módulo nativo", async () => {
		setNativeModule({ show: jest.fn().mockRejectedValue(new Error("sin ventana")) });

		await expect(showAirplayRoutePicker()).rejects.toThrow("sin ventana");
	});

	it("fuera de iOS no hace nada", async () => {
		setOS("android");
		const show = jest.fn();
		setNativeModule({ show });

		await expect(showAirplayRoutePicker()).resolves.toBeUndefined();
		expect(show).not.toHaveBeenCalled();
	});

	it("en iOS sin el módulo nativo enlazado falla con un mensaje claro", async () => {
		await expect(showAirplayRoutePicker()).rejects.toThrow("RNVAirplayRoutePicker");
	});
});
