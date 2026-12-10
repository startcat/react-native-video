package com.brentvatne.exoplayer;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/**
 * PLAYER-584: VAST/VMAP en línea como URI data: (RFC 2397).
 * Se ejecuta en la JVM, sin Robolectric: desde examples/basic/android,
 * ./gradlew :react-native-video:testDebugUnitTest
 */
public class AdTagDataUriTest {
    private static final String VMAP = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>"
            + "<vmap:VMAP xmlns:vmap=\"http://www.iab.net/videosuite/vmap\" version=\"1.0\">"
            + "<vmap:AdBreak timeOffset=\"00:10:00.000\" breakType=\"linear\" breakId=\"mid-1\">"
            + "<vmap:AdSource><vmap:AdTagURI templateType=\"vast3\">"
            + "<![CDATA[https://ads.example.com/vast?a=1&b=x%3Dy,z+w&ñ=ü]]>"
            + "</vmap:AdTagURI></vmap:AdSource></vmap:AdBreak></vmap:VMAP>";

    /** Como encodeURIComponent de JS. */
    private static String percentEncoded(String text) {
        return URLEncoder.encode(text, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static String base64(String text) {
        return Base64.getEncoder().encodeToString(text.getBytes(StandardCharsets.UTF_8));
    }

    /** Lo que hace media3 1.1.1 con una URI data: en base64 (DataSchemeDataSource). */
    private static String readLikeMedia3(String uri) {
        String[] parts = uri.substring("data:".length()).split(",", -1);
        assertEquals("media3 exige una sola coma", 2, parts.length);
        assertEquals(true, uri.startsWith("data:"));
        assertEquals(true, parts[0].contains(";base64"));
        return new String(Base64.getDecoder().decode(parts[1]), StandardCharsets.UTF_8);
    }

    @Test
    public void percentEncoded_pasaABase64ConElMismoTipo() {
        String normalized = AdTagDataUri.normalize("data:application/xml," + percentEncoded(VMAP));
        assertEquals("data:application/xml;base64," + base64(VMAP), normalized);
        assertEquals(VMAP, readLikeMedia3(normalized));
    }

    @Test
    public void percentEncoded_conCharsetYSinTipo() {
        assertEquals(VMAP, readLikeMedia3(AdTagDataUri.normalize("data:text/xml;charset=utf-8," + percentEncoded(VMAP))));
        assertEquals("a+b,c", readLikeMedia3(AdTagDataUri.normalize("data:,a+b%2Cc")));
    }

    @Test
    public void base64_seDejaIgual() {
        String uri = "data:application/xml;base64," + base64(VMAP);
        assertEquals(uri, AdTagDataUri.normalize(uri));
    }

    @Test
    public void mayusculas_seEscribenEnMinusculasParaMedia3() {
        String b64 = base64(VMAP);
        assertEquals("data:application/xml;base64," + b64, AdTagDataUri.normalize("DATA:application/xml;BASE64," + b64));
        assertEquals("data:;base64," + b64, AdTagDataUri.normalize("DATA:;base64," + b64));
        assertEquals(VMAP, readLikeMedia3(AdTagDataUri.normalize("Data:application/xml," + percentEncoded(VMAP))));
    }

    @Test
    public void urlsYNull_sinTocar() {
        String url = "https://pubads.g.doubleclick.net/gampad/ads?iu=/1/x&cust_params=a%3Db&correlator=";
        assertEquals(url, AdTagDataUri.normalize(url));
        assertNull(AdTagDataUri.normalize(null));
    }

    @Test
    public void noDecodificable_daNullYSeReproduceSinAnuncios() {
        assertNull("escape inválido", AdTagDataUri.normalize("data:application/xml,%ZZ"));
        assertNull("escape cortado", AdTagDataUri.normalize("data:application/xml,abc%4"));
        assertNull("dígito no ASCII", AdTagDataUri.normalize("data:application/xml,%4１"));
        assertNull("no es UTF-8", AdTagDataUri.normalize("data:application/xml,%FF"));
        assertNull("vacío", AdTagDataUri.normalize("data:application/xml,"));
        assertNull("sin coma", AdTagDataUri.normalize("data:application/xml"));
    }

    @Test
    public void percentDecode_dejaElMasYAceptaSinEscapar() {
        assertArrayEquals("a+b ñ".getBytes(StandardCharsets.UTF_8), AdTagDataUri.percentDecode("a+b%20%C3%B1"));
        assertArrayEquals("ñ😀".getBytes(StandardCharsets.UTF_8), AdTagDataUri.percentDecode("ñ😀"));
    }

    @Test
    public void base64_igualQueJavaUtil() {
        for (int length = 0; length < 64; length++) {
            byte[] data = new byte[length];
            for (int i = 0; i < length; i++) {
                data[i] = (byte) (i * 37 + length);
            }
            assertEquals(Base64.getEncoder().encodeToString(data), AdTagDataUri.base64(data));
        }
    }
}
