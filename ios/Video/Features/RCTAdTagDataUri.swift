import Foundation

/// `adTagUrl` como URI `data:` (RFC 2397) con la respuesta VAST o VMAP en línea,
/// por ejemplo un VMAP que la app arma con los cortes de su API.
///
/// IMA no descarga URIs `data:`: la respuesta tiene que ir en `IMAAdsRequest(adsResponse:)`.
/// Aquí solo se decodifica; quien llama decide qué hacer con el texto.
enum RCTAdTagDataUri {
    private static let scheme = "data:"
    private static let base64Suffix = ";base64"

    /// `true` si el valor empieza por `data:` (sin distinguir mayúsculas).
    static func isDataUri(_ value: String) -> Bool {
        return value.range(of: scheme, options: [.anchored, .caseInsensitive]) != nil
    }

    /// Texto de una URI `data:` según RFC 2397: `data:[<tipo>][;base64],<datos>`.
    /// - Con `;base64` al final de la cabecera, los datos van en base64 (se admiten
    ///   escapes `%XX` y saltos de línea).
    /// - Sin él, van con escapes `%XX`, que se deshacen sin convertir `+` en espacio.
    /// El texto se lee como UTF-8. Devuelve `nil` si no es una URI `data:`, si falta
    /// la coma, si los datos no se pueden decodificar o si quedan vacíos.
    static func decode(_ value: String) -> String? {
        guard isDataUri(value), let comma = value.firstIndex(of: ",") else { return nil }

        let headerStart = value.index(value.startIndex, offsetBy: scheme.count)
        let header = value[headerStart ..< comma].lowercased()
        let payload = String(value[value.index(after: comma)...])

        let text: String?
        if header.hasSuffix(base64Suffix) {
            guard let raw = payload.removingPercentEncoding,
                  let data = Data(base64Encoded: raw, options: .ignoreUnknownCharacters) else { return nil }
            text = String(data: data, encoding: .utf8)
        } else {
            text = payload.removingPercentEncoding
        }

        guard let text, !text.isEmpty else { return nil }
        return text
    }
}
