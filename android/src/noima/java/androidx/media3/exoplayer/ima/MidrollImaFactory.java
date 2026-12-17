package androidx.media3.exoplayer.ima;

import java.util.List;

/**
 * Versión vacía de {@code src/ima}, para compilar con RNVideo_useExoplayerIMA=false. Firmas idénticas: sin IMA no hay
 * anuncios, así que nunca avisa.
 */
public final class MidrollImaFactory {

    public interface Listener {
        void onAdsManager(List<Float> cuePoints, Runnable startBreak);
    }

    private MidrollImaFactory() {
    }

    public static ImaAdsLoader.Builder install(ImaAdsLoader.Builder builder, Listener ignoredListener) {
        return builder;
    }
}
