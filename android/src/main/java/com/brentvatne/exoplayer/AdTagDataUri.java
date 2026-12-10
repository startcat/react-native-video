package com.brentvatne.exoplayer;

import androidx.annotation.Nullable;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * PLAYER-584: {@code adTagUrl} como URI {@code data:} (RFC 2397) con la respuesta VAST o VMAP
 * en línea.
 *
 * <p>media3 ya la acepta: {@code ImaUtil.getAdsRequestForAdTagDataSpec} la lee con
 * {@code DataSchemeDataSource} y la pasa a IMA con {@code setAdsResponse}. Pero:
 * <ul>
 *   <li>sin {@code ;base64} la decodifica dos veces ({@code Uri.getSchemeSpecificPart} y
 *   {@code URLDecoder}) y la parte por todas las comas, así que un VMAP con escapes {@code %XX}
 *   llega roto si lleva {@code %}, {@code +} o comas, que es lo normal en las URLs de los tags;</li>
 *   <li>{@code ImaUtil} compara el esquema y {@code DataSchemeDataSource} busca {@code ;base64}
 *   distinguiendo mayúsculas.</li>
 * </ul>
 * Por eso esas URIs se pasan a base64, con {@code data:} y {@code ;base64} en minúsculas, antes de
 * dárselas a media3. Sin dependencias de Android, para poder probarla en la JVM.
 */
final class AdTagDataUri {
    private static final String SCHEME = "data:";
    private static final String BASE64_SUFFIX = ";base64";
    private static final char[] BASE64_ALPHABET =
            "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".toCharArray();

    private AdTagDataUri() {
    }

    /**
     * <ul>
     *   <li>Cualquier valor que no empiece por {@code data:}: igual.</li>
     *   <li>{@code data:} en base64: igual, con {@code data:} y {@code ;base64} en minúsculas.</li>
     *   <li>{@code data:} con escapes {@code %XX}: en base64, con el mismo tipo.</li>
     *   <li>{@code null} si los datos no se pueden decodificar (escape inválido, texto que no es
     *   UTF-8, vacío) o falta la coma: sin anuncios, como en iOS.</li>
     * </ul>
     */
    @Nullable
    static String normalize(@Nullable String value) {
        if (value == null || !value.regionMatches(true, 0, SCHEME, 0, SCHEME.length())) {
            return value;
        }
        int comma = value.indexOf(',');
        if (comma < 0) {
            return null;
        }
        String header = value.substring(SCHEME.length(), comma);
        String payload = value.substring(comma + 1);

        if (header.toLowerCase(Locale.ROOT).endsWith(BASE64_SUFFIX)) {
            String mediaType = header.substring(0, header.length() - BASE64_SUFFIX.length());
            return SCHEME + mediaType + BASE64_SUFFIX + "," + payload;
        }

        byte[] bytes = percentDecode(payload);
        if (bytes == null || bytes.length == 0 || !isUtf8(bytes)) {
            return null;
        }
        return SCHEME + header + BASE64_SUFFIX + "," + base64(bytes);
    }

    /** Deshace los {@code %XX} (RFC 3986: el {@code +} se queda); {@code null} si hay uno inválido. */
    @Nullable
    static byte[] percentDecode(String value) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(value.length());
        int i = 0;
        while (i < value.length()) {
            char c = value.charAt(i);
            if (c == '%') {
                if (i + 2 >= value.length()) {
                    return null;
                }
                int high = hexValue(value.charAt(i + 1));
                int low = hexValue(value.charAt(i + 2));
                if (high < 0 || low < 0) {
                    return null;
                }
                out.write((high << 4) | low);
                i += 3;
            } else {
                // Lo que no va escapado se toma tal cual, en UTF-8
                int codePoint = value.codePointAt(i);
                byte[] utf8 = new String(Character.toChars(codePoint)).getBytes(StandardCharsets.UTF_8);
                out.write(utf8, 0, utf8.length);
                i += Character.charCount(codePoint);
            }
        }
        return out.toByteArray();
    }

    private static int hexValue(char c) {
        if (c >= '0' && c <= '9') {
            return c - '0';
        }
        if (c >= 'a' && c <= 'f') {
            return c - 'a' + 10;
        }
        if (c >= 'A' && c <= 'F') {
            return c - 'A' + 10;
        }
        return -1;
    }

    private static boolean isUtf8(byte[] bytes) {
        try {
            StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes));
            return true;
        } catch (CharacterCodingException e) {
            return false;
        }
    }

    /** Base64 estándar con relleno y sin saltos de línea (java.util.Base64 pide API 26). */
    static String base64(byte[] data) {
        StringBuilder out = new StringBuilder((data.length + 2) / 3 * 4);
        for (int i = 0; i < data.length; i += 3) {
            int b0 = data[i] & 0xff;
            int b1 = i + 1 < data.length ? data[i + 1] & 0xff : 0;
            int b2 = i + 2 < data.length ? data[i + 2] & 0xff : 0;
            int n = (b0 << 16) | (b1 << 8) | b2;
            out.append(BASE64_ALPHABET[(n >> 18) & 63]);
            out.append(BASE64_ALPHABET[(n >> 12) & 63]);
            out.append(i + 1 < data.length ? BASE64_ALPHABET[(n >> 6) & 63] : '=');
            out.append(i + 2 < data.length ? BASE64_ALPHABET[n & 63] : '=');
        }
        return out.toString();
    }
}
