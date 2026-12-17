/** Cortes de `AD_CUE_POINTS` en segundos: iOS manda una lista y Android, una cadena separada por comas. */
export function parseCuePoints(value: unknown): number[] {
	const items = Array.isArray(value) ? value : String(value ?? "").split(",");
	return items
		.filter(item => item !== "")
		.map(Number)
		.filter(Number.isFinite);
}
