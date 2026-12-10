package com.brentvatne.exoplayer;

import android.net.Uri;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * PLAYER-584: {@code adTagUrl} como URI {@code data:} (RFC 2397) con la respuesta VAST o VMAP
 * en línea.
 *
 * <p>media3 ya la acepta: {@code ImaUtil.getAdsRequestForAdTagDataSpec} la lee con
 * {@code DataSchemeDataSource} y la pasa a IMA con {@code setAdsResponse}. Pero sin
 * {@code ;base64} la decodifica dos veces ({@code Uri.getSchemeSpecificPart} y
 * {@code URLDecoder}) y la parte por todas las comas, así que un VMAP con escapes {@code %XX}
 * llega roto si lleva {@code %}, {@code +} o comas, que es lo normal en las URLs de los tags.
 * Por eso esas URIs se pasan a base64 antes de dárselas a media3.
 */
final class AdTagDataUri {
    private static final String SCHEME = "data:";
    private static final String BASE64_SUFFIX = ";base64";

    private AdTagDataUri() {
    }

    /**
     * Devuelve la URI {@code data:} en base64, con el mismo tipo; cualquier otro valor
     * (URLs, base64 ya, {@code data:} sin coma) se devuelve sin tocar.
     */
    static String normalize(String value) {
        if (value == null || !value.regionMatches(true, 0, SCHEME, 0, SCHEME.length())) {
            return value;
        }
        int comma = value.indexOf(',');
        if (comma < 0) {
            return value;
        }
        String header = value.substring(SCHEME.length(), comma);
        if (header.toLowerCase(Locale.ROOT).endsWith(BASE64_SUFFIX)) {
            return value;
        }
        // Uri.decode deshace los %XX como UTF-8 y deja el + como está (RFC 3986)
        String text = Uri.decode(value.substring(comma + 1));
        String base64 = Base64.encodeToString(text.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
        return SCHEME + header + BASE64_SUFFIX + "," + base64;
    }
}
