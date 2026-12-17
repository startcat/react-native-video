package androidx.media3.exoplayer.ima;

import android.content.Context;
import android.view.View;
import android.view.ViewGroup;

import androidx.annotation.Nullable;

import com.google.ads.interactivemedia.v3.api.AdDisplayContainer;
import com.google.ads.interactivemedia.v3.api.AdsLoader;
import com.google.ads.interactivemedia.v3.api.AdsManager;
import com.google.ads.interactivemedia.v3.api.AdsManagerLoadedEvent;
import com.google.ads.interactivemedia.v3.api.AdsRenderingSettings;
import com.google.ads.interactivemedia.v3.api.AdsRequest;
import com.google.ads.interactivemedia.v3.api.FriendlyObstruction;
import com.google.ads.interactivemedia.v3.api.FriendlyObstructionPurpose;
import com.google.ads.interactivemedia.v3.api.ImaSdkFactory;
import com.google.ads.interactivemedia.v3.api.ImaSdkSettings;
import com.google.ads.interactivemedia.v3.api.StreamManager;
import com.google.ads.interactivemedia.v3.api.player.VideoAdPlayer;

import java.lang.reflect.InvocationHandler;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;

/**
 * Da acceso al {@link AdsManager} de IMA, que media3 no expone, para arrancar cada corte de un VMAP (EITB-2119).
 *
 * <p>Está en el paquete de media3 porque {@code Builder.setImaFactory} es de paquete: si media3 lo cambia, deja de
 * compilar. Con {@code autoPlayAdBreaks=false}, media3 llama a {@code start()} al empezar y ese permiso se lo queda el
 * primer corte que llegue. Con un VMAP se ignora: cada corte lo arranca quien recibe {@link Listener#onAdsManager}.
 *
 * <p>Las interfaces de IMA se envuelven con {@link Proxy} porque sus métodos cambian de una versión a otra. La versión
 * vacía, para compilar sin IMA, está en {@code src/noima}.
 */
public final class MidrollImaFactory implements ImaUtil.ImaFactory {

    public interface Listener {
        /**
         * @param cuePoints cortes en segundos (0 pre-roll, -1 post-roll); vacío si no es un VMAP.
         * @param startBreak arranca el corte que IMA ha ofrecido con AD_BREAK_READY.
         */
        void onAdsManager(List<Float> cuePoints, Runnable startBreak);
    }

    private final Listener listener;

    private MidrollImaFactory(Listener listener) {
        this.listener = listener;
    }

    public static ImaAdsLoader.Builder install(ImaAdsLoader.Builder builder, Listener listener) {
        return builder.setImaFactory(new MidrollImaFactory(listener));
    }

    @Override
    public AdsLoader createAdsLoader(Context context, ImaSdkSettings settings, AdDisplayContainer container) {
        AdsLoader loader = ImaSdkFactory.getInstance().createAdsLoader(context, settings, container);
        Map<Object, AdsLoader.AdsLoadedListener> wrapped = new IdentityHashMap<>();
        return proxy(AdsLoader.class, loader, (method, args) -> {
            if (is(method, AdsLoader.class, "addAdsLoadedListener", AdsLoader.AdsLoadedListener.class)) {
                AdsLoader.AdsLoadedListener target = (AdsLoader.AdsLoadedListener) args[0];
                AdsLoader.AdsLoadedListener wrapper = event -> target.onAdsManagerLoaded(wrapEvent(event));
                wrapped.put(target, wrapper);
                loader.addAdsLoadedListener(wrapper);
                return true;
            }
            if (is(method, AdsLoader.class, "removeAdsLoadedListener", AdsLoader.AdsLoadedListener.class)) {
                AdsLoader.AdsLoadedListener wrapper = wrapped.remove(args[0]);
                if (wrapper != null) {
                    loader.removeAdsLoadedListener(wrapper);
                }
                return true;
            }
            return false;
        });
    }

    private AdsManagerLoadedEvent wrapEvent(AdsManagerLoadedEvent event) {
        AdsManager manager = event.getAdsManager();
        if (manager == null) {
            return event;
        }
        List<Float> cuePoints = manager.getAdCuePoints();
        AdsManager gated = cuePoints.isEmpty()
                ? manager
                : proxy(AdsManager.class, manager, (method, args) -> is(method, AdsManager.class, "start"));
        listener.onAdsManager(cuePoints, manager::start);
        return new AdsManagerLoadedEvent() {
            @Override
            public AdsManager getAdsManager() {
                return gated;
            }

            @Override
            public StreamManager getStreamManager() {
                return event.getStreamManager();
            }

            @Override
            public Object getUserRequestContext() {
                return event.getUserRequestContext();
            }
        };
    }

    private interface Interceptor {
        /** true si la llamada ya está atendida y no tiene que llegar al objeto original. */
        boolean handles(Method method, Object[] args);
    }

    @SuppressWarnings("unchecked")
    private static <T> T proxy(Class<T> type, T target, Interceptor interceptor) {
        InvocationHandler handler = (self, method, args) -> {
            if (interceptor.handles(method, args)) {
                return null;
            }
            try {
                return method.invoke(target, args);
            } catch (InvocationTargetException e) {
                throw e.getCause() != null ? e.getCause() : e;
            }
        };
        return (T) Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[] {type}, handler);
    }

    private static boolean is(Method method, Class<?> type, String name, Class<?>... parameters) {
        try {
            return method.equals(type.getMethod(name, parameters));
        } catch (NoSuchMethodException e) {
            throw new IllegalStateException(e);
        }
    }

    // ---- lo demás, como la factoría por defecto de media3

    @Override
    public ImaSdkSettings createImaSdkSettings() {
        return ImaSdkFactory.getInstance().createImaSdkSettings();
    }

    @Override
    public AdsRenderingSettings createAdsRenderingSettings() {
        return ImaSdkFactory.getInstance().createAdsRenderingSettings();
    }

    @Override
    public AdDisplayContainer createAdDisplayContainer(ViewGroup container, VideoAdPlayer player) {
        return ImaSdkFactory.createAdDisplayContainer(container, player);
    }

    @Override
    public AdDisplayContainer createAudioAdDisplayContainer(Context context, VideoAdPlayer player) {
        return ImaSdkFactory.createAudioAdDisplayContainer(context, player);
    }

    @Override
    public FriendlyObstruction createFriendlyObstruction(
            View view, FriendlyObstructionPurpose purpose, @Nullable String reasonDetail) {
        return ImaSdkFactory.getInstance().createFriendlyObstruction(view, purpose, reasonDetail);
    }

    @Override
    public AdsRequest createAdsRequest() {
        return ImaSdkFactory.getInstance().createAdsRequest();
    }
}
