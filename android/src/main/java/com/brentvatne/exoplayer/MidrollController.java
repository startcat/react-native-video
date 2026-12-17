package com.brentvatne.exoplayer;

import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.media3.common.AdPlaybackState;
import androidx.media3.common.AdViewProvider;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.Player;
import androidx.media3.common.Timeline;
import androidx.media3.common.util.Util;
import androidx.media3.datasource.DataSpec;
import androidx.media3.exoplayer.source.ads.AdsLoader;
import androidx.media3.exoplayer.source.ads.AdsMediaSource;

import com.brentvatne.common.toolbox.DebugLog;
import com.google.ads.interactivemedia.v3.api.AdEvent;

import java.io.IOException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Los cortes de un VMAP cuando los decide JS (prop {@code controlAdBreaks}, EITB-2119).
 *
 * <p>Se pone entre el {@code ImaAdsLoader} y {@code AdsMediaSource}. JS dice en cada salto qué corte suena
 * ({@link #seek}); al llegar a un corte reproduciendo, suena ese. {@link MidrollTimeline} calcula lo que tienen que ver
 * ExoPlayer e IMA para que sea así, y aquí se arranca cada corte cuando los dos están en él.
 *
 * <p>No se llama nunca a {@code discardAdBreak()} con un corte recién ofrecido: IMA se salta también el siguiente.
 */
final class MidrollController implements AdsLoader, Player.Listener {
    private static final String TAG = "MidrollController";
    static final long NO_CUE = MidrollTimeline.NO_CUE;

    /** Lo que se espera a que el reproductor vea un estado de anuncios nuevo antes de saltar. */
    private static final long TIMELINE_TIMEOUT_MS = 300;
    private static final int MAX_TIMELINE_TIMEOUTS = 3;

    /** Un corte arrancado que no pide la pausa del contenido no va a sonar. */
    private static final long BREAK_START_TIMEOUT_MS = 5000;

    interface Listener {
        /** Cortes del VMAP en segundos (0 pre-roll, -1 post-roll). */
        void onCuePoints(List<Float> cuePoints);

        /** IMA ofreció ese corte y no se arrancó: no lo vuelve a ofrecer. */
        void onBreakDropped(long cueUs);
    }

    private final AdsLoader inner;
    private final Listener listener;
    private MidrollTimeline timeline = new MidrollTimeline(0);
    private boolean skipMidrolls;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Map<EventListener, EventListener> proxies = new HashMap<>();

    @Nullable private Player player;
    @Nullable private EventListener downstream;
    @Nullable private Runnable startBreak;

    /** La petición de anuncios en curso, como la identifica media3. */
    @Nullable private Object adsId;

    /** El estado de media3, sin tocar. Hasta que no llega el primero, a ExoPlayer no se le da ninguno. */
    private AdPlaybackState real = AdPlaybackState.NONE;
    private boolean hasRealState;
    /** El que tiene ExoPlayer. */
    private AdPlaybackState shown = AdPlaybackState.NONE;

    /** La respuesta de anuncios es un VMAP. Con un VAST suelto, esta clase no cambia nada. */
    private boolean isVmap;
    /** Destino del último salto, o punto de inicio: los cortes hasta aquí no se ponen. */
    private long landingUs;
    /** El corte de detrás de {@link #landingUs} que sí suena. */
    private long chosenUs = NO_CUE;
    /** El corte que IMA tiene listo y aún no se ha arrancado. */
    private long offeredUs = NO_CUE;
    /** El último corte arrancado. */
    private long startedUs = NO_CUE;
    /** El pre-roll está por decidir. */
    private boolean waitsForPreroll;
    /** Hay un corte en marcha, desde que se arranca hasta que IMA devuelve el contenido. */
    private boolean isBreakActive;
    /** Salto pedido cuando no se podía saltar: se hace al acabar el corte, sin otro. */
    private long deferredSeekMs = C.TIME_UNSET;
    /** Salto a la espera de que ExoPlayer vea el estado nuevo. */
    @Nullable private Runnable pendingJump;
    private int timelineTimeouts;

    private final Runnable breakStartTimeout = this::onBreakStartTimeout;
    private final Runnable timelineTimeout = this::onTimelineTimeout;

    MidrollController(AdsLoader inner, Listener listener) {
        this.inner = inner;
        this.listener = listener;
    }

    /**
     * Antes de dar a ExoPlayer una fuente nueva.
     *
     * @param newAdsId el {@code adsId} de la fuente. Si es el de la anterior (se recarga el mismo contenido, p. ej. al
     *     reintentar la licencia), media3 sigue con la misma petición de anuncios y no vuelve a llamar a
     *     {@link #onAdsManager}: lo que ya se sabe de sus cortes, y el que esté en marcha, siguen valiendo.
     * @param startMs punto de inicio de la reproducción.
     * @param previous los cortes de antes, si el reproductor se rehace con el mismo contenido: los vistos siguen vistos.
     */
    void prepare(@Nullable Object newAdsId, long startMs, @Nullable MidrollTimeline previous) {
        boolean keepsAds = newAdsId != null && newAdsId.equals(adsId);
        adsId = newAdsId;
        landingUs = Util.msToUs(Math.max(0, startMs));
        if (previous != null) {
            timeline = previous;
        } else if (!keepsAds) {
            timeline = new MidrollTimeline(landingUs);
        }
        timeline.setSkipMidrolls(skipMidrolls);
        real = AdPlaybackState.NONE;
        shown = AdPlaybackState.NONE;
        hasRealState = false;
        deferredSeekMs = C.TIME_UNSET;
        handler.removeCallbacks(timelineTimeout);
        pendingJump = null;
        downstream = null;
        if (keepsAds) {
            return;
        }
        handler.removeCallbacksAndMessages(null);
        isVmap = false;
        chosenUs = NO_CUE;
        offeredUs = NO_CUE;
        startedUs = NO_CUE;
        waitsForPreroll = false;
        isBreakActive = false;
        startBreak = null;
    }

    MidrollTimeline getTimeline() {
        return timeline;
    }

    void setSkipMidrolls(boolean skip) {
        skipMidrolls = skip;
        timeline.setSkipMidrolls(skip);
        show();
    }

    // ---------------------------------------------------------------- IMA

    void onAdsManager(List<Float> cuePoints, Runnable start) {
        startBreak = start;
        isVmap = !cuePoints.isEmpty();
        boolean hasPreroll = cuePoints.contains(0f) && !timeline.isSpent(0);
        chosenUs = hasPreroll ? 0 : NO_CUE;
        waitsForPreroll = isVmap && hasPreroll;
        listener.onCuePoints(cuePoints);
    }

    void onAdEvent(AdEvent event) {
        if (!isVmap) {
            return;
        }
        switch (event.getType()) {
            case AD_BREAK_READY:
                onBreakOffered(cueUs(event));
                break;
            case AD_BREAK_FETCH_ERROR:
                startedUs = cueUs(event);
                endBreak();
                break;
            case CONTENT_PAUSE_REQUESTED:
                isBreakActive = true;
                handler.removeCallbacks(breakStartTimeout);
                break;
            case CONTENT_RESUME_REQUESTED:
            case ALL_ADS_COMPLETED:
                endBreak();
                break;
            default:
                break;
        }
    }

    void onAdError() {
        endBreak();
    }

    private long cueUs(AdEvent event) {
        Map<String, String> data = event.getAdData();
        String seconds = data != null ? data.get("adBreakTime") : null;
        try {
            long cueUs = seconds != null ? Math.round(Double.parseDouble(seconds) * C.MICROS_PER_SECOND) : 0;
            return cueUs < 0 ? cueUs : MidrollTimeline.exactCue(real, cueUs);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private void onBreakOffered(long cueUs) {
        DebugLog.d(TAG, "break offered: " + cueUs / 1000 + " ms");
        if (offeredUs != NO_CUE && offeredUs != cueUs) {
            dropOffered();
        }
        offeredUs = cueUs;
        startOfferedBreak();
    }

    /** Arranca el corte ofrecido si el reproductor ya está en él. El pre-roll y el post-roll no esperan. */
    private void startOfferedBreak() {
        if (offeredUs == NO_CUE || startBreak == null) {
            return;
        }
        boolean isMidroll = offeredUs > 0;
        if (isMidroll && !isPlayerAt(offeredUs) || offeredUs == 0 && chosenUs != 0) {
            return;
        }
        DebugLog.d(TAG, "break started: " + offeredUs / 1000 + " ms");
        startedUs = offeredUs;
        offeredUs = NO_CUE;
        isBreakActive = true;
        handler.postDelayed(breakStartTimeout, BREAK_START_TIMEOUT_MS);
        startBreak.run();
    }

    private boolean isPlayerAt(long cueUs) {
        if (player == null || !player.isPlayingAd()) {
            return false;
        }
        int group = player.getCurrentAdGroupIndex();
        return group >= 0 && group < real.adGroupCount && real.getAdGroup(group).timeUs == cueUs;
    }

    private void dropOffered() {
        long cueUs = offeredUs;
        offeredUs = NO_CUE;
        if (cueUs > 0) {
            timeline.markSpent(cueUs);
            listener.onBreakDropped(cueUs);
        }
    }

    private void onBreakStartTimeout() {
        DebugLog.w(TAG, "the ad break did not start");
        long cueUs = startedUs;
        endBreak();
        if (cueUs > 0) {
            listener.onBreakDropped(cueUs);
        }
    }

    private void endBreak() {
        handler.removeCallbacks(breakStartTimeout);
        isBreakActive = false;
        waitsForPreroll = false;
        chosenUs = NO_CUE;
        if (startedUs >= 0) {
            timeline.markSpent(startedUs);
        }
        startedUs = NO_CUE;
        show();
        if (deferredSeekMs != C.TIME_UNSET) {
            long positionMs = deferredSeekMs;
            deferredSeekMs = C.TIME_UNSET;
            seek(positionMs, NO_CUE);
        }
    }

    // ---------------------------------------------------------------- saltos

    /**
     * Salta a {@code positionMs} y pone el corte {@code cueUs}, o ninguno con {@link #NO_CUE}. Con un corte en marcha, o
     * con el pre-roll por decidir, el salto espera a que acabe.
     */
    void seek(long positionMs, long cueUs) {
        if (player == null) {
            return;
        }
        if (!isVmap) {
            // Si la respuesta de anuncios aún no ha llegado, sus cortes cuentan desde aquí.
            landingUs = Util.msToUs(positionMs);
            player.seekTo(positionMs);
            return;
        }
        if (isBreakActive || waitsForPreroll) {
            deferredSeekMs = positionMs;
            return;
        }
        long nextUs = timeline.playableCue(real, cueUs);
        if (offeredUs != NO_CUE && offeredUs != nextUs) {
            dropOffered();
        }
        // Primero se esconden los cortes hasta el destino, luego se salta y al final se enseña el elegido. ExoPlayer no
        // salta mientras está en un corte, aunque no haya cargado: hay que esperar a que salga de él.
        long destinationUs = Util.msToUs(positionMs);
        chosenUs = NO_CUE;
        landingUs = Math.max(landingUs, Math.max(destinationUs, Util.msToUs(player.getContentPosition())));
        AdPlaybackState before = shown;
        show();
        pendingJump = () -> {
            player.seekTo(positionMs);
            landingUs = destinationUs;
            chosenUs = nextUs;
            show();
            startOfferedBreak();
        };
        handler.removeCallbacks(timelineTimeout);
        timelineTimeouts = 0;
        if (shown.equals(before) && !player.isPlayingAd()) {
            runPendingJump();
        } else {
            handler.postDelayed(timelineTimeout, TIMELINE_TIMEOUT_MS);
        }
    }

    private void onTimelineTimeout() {
        timelineTimeouts++;
        if (player != null && player.isPlayingAd() && timelineTimeouts < MAX_TIMELINE_TIMEOUTS) {
            handler.postDelayed(timelineTimeout, TIMELINE_TIMEOUT_MS);
        } else {
            runPendingJump();
        }
    }

    private void runPendingJump() {
        handler.removeCallbacks(timelineTimeout);
        Runnable jump = pendingJump;
        pendingJump = null;
        if (jump != null && player != null) {
            jump.run();
        }
    }

    // ---------------------------------------------------------------- ExoPlayer

    @Override
    public void onTimelineChanged(@NonNull Timeline newTimeline, int reason) {
        onPlayerMoved();
    }

    @Override
    public void onPositionDiscontinuity(
            @NonNull Player.PositionInfo oldPosition, @NonNull Player.PositionInfo newPosition, int reason) {
        // La notificación salta en el propio reproductor, sin pasar por seek(). Hacia delante, ExoPlayer ya pone el
        // último corte del trayecto; hacia atrás hay que volver a enseñar los que quedan por delante.
        long contentUs = Util.msToUs(newPosition.contentPositionMs);
        if (isVmap && reason == Player.DISCONTINUITY_REASON_SEEK && pendingJump == null
                && newPosition.adGroupIndex == C.INDEX_UNSET && contentUs < landingUs) {
            landingUs = contentUs;
            show();
        }
        onPlayerMoved();
    }

    private void onPlayerMoved() {
        if (player != null && !player.isPlayingAd()) {
            runPendingJump();
        }
        startOfferedBreak();
    }

    private void onRealState(AdPlaybackState state) {
        real = state;
        hasRealState = true;
        show();
        // El pre-roll puede fallar sin más aviso que este.
        if (waitsForPreroll && !isBreakActive && timeline.playableCue(real, 0) == NO_CUE) {
            endBreak();
        }
    }

    private void show() {
        if (downstream == null || !hasRealState) {
            return;
        }
        shown = isVmap ? timeline.forPlayer(real, landingUs, chosenUs) : real;
        downstream.onAdPlaybackState(shown);
    }

    /** El reproductor como lo ve IMA: solo cambia la posición del contenido. */
    private Player imaPlayer(Player player) {
        return new ForwardingPlayer(player) {
            @Override
            public long getContentPosition() {
                long positionMs = super.getContentPosition();
                if (!isVmap) {
                    return positionMs;
                }
                int playingGroup = isPlayingAd() ? getCurrentAdGroupIndex() : C.INDEX_UNSET;
                return Util.usToMs(timeline.forIma(real, Util.msToUs(positionMs), playingGroup, waitsForPreroll));
            }
        };
    }

    // ---------------------------------------------------------------- AdsLoader

    @Override
    public void setPlayer(@Nullable Player newPlayer) {
        if (player != null) {
            player.removeListener(this);
        }
        player = newPlayer;
        if (newPlayer != null) {
            newPlayer.addListener(this);
        }
        inner.setPlayer(newPlayer != null ? imaPlayer(newPlayer) : null);
    }

    @Override
    public void release() {
        handler.removeCallbacksAndMessages(null);
        pendingJump = null;
        deferredSeekMs = C.TIME_UNSET;
        inner.release();
    }

    @Override
    public void setSupportedContentTypes(@NonNull @C.ContentType int... contentTypes) {
        inner.setSupportedContentTypes(contentTypes);
    }

    @Override
    public void start(
            @NonNull AdsMediaSource source,
            @NonNull DataSpec adTagDataSpec,
            @NonNull Object sourceAdsId,
            @NonNull AdViewProvider adViewProvider,
            @NonNull EventListener eventListener) {
        downstream = eventListener;
        EventListener proxy = new EventListener() {
            @Override
            public void onAdPlaybackState(@NonNull AdPlaybackState state) {
                onRealState(state);
            }

            @Override
            public void onAdLoadError(@NonNull AdsMediaSource.AdLoadException error, @NonNull DataSpec dataSpec) {
                eventListener.onAdLoadError(error, dataSpec);
            }

            @Override
            public void onAdClicked() {
                eventListener.onAdClicked();
            }

            @Override
            public void onAdTapped() {
                eventListener.onAdTapped();
            }
        };
        proxies.put(eventListener, proxy);
        inner.start(source, adTagDataSpec, sourceAdsId, adViewProvider, proxy);
    }

    @Override
    public void stop(@NonNull AdsMediaSource source, @NonNull EventListener eventListener) {
        EventListener proxy = proxies.remove(eventListener);
        inner.stop(source, proxy != null ? proxy : eventListener);
        if (downstream == eventListener) {
            downstream = null;
        }
    }

    @Override
    public void handlePrepareComplete(@NonNull AdsMediaSource source, int adGroupIndex, int adIndexInAdGroup) {
        inner.handlePrepareComplete(source, adGroupIndex, adIndexInAdGroup);
    }

    @Override
    public void handlePrepareError(
            @NonNull AdsMediaSource source, int adGroupIndex, int adIndexInAdGroup, @NonNull IOException exception) {
        inner.handlePrepareError(source, adGroupIndex, adIndexInAdGroup, exception);
    }
}
