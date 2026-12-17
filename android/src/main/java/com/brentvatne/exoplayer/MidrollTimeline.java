package com.brentvatne.exoplayer;

import androidx.media3.common.AdPlaybackState;
import androidx.media3.common.C;

import java.util.HashSet;
import java.util.Set;

/**
 * Los cortes de un VMAP como los tienen que ver ExoPlayer e IMA para que suene solo el que toca (EITB-2119).
 *
 * <p>ExoPlayer, al caer en una posición, pone el último corte anterior si le quedan anuncios. IMA dispara el último
 * corte sin disparar hasta la posición que lee, y los de antes se pierden. Las reglas de EITB piden otra cosa: que los
 * saltados queden pendientes y, al retroceder, a veces ninguno. Por eso a ExoPlayer se le dan como saltados los que no
 * tocan, y a IMA, una posición con la que solo puede disparar el que toca.
 *
 * <p>Se calcula siempre desde el estado original de media3, así que un corte escondido se puede volver a enseñar.
 */
final class MidrollTimeline {
    static final long NO_CUE = C.TIME_UNSET;

    /** Un corte hasta este margen después del punto de inicio no suena, como en la web y en iOS. */
    private static final long START_TOLERANCE_US = 1_000_000;

    /** Con otro pendiente detrás, IMA no ve llegar el corte: se le avisa con este tiempo para que lo cargue. */
    private static final long LOAD_AHEAD_US = 4_000_000;

    /** La hora del corte pasa por JS en segundos y por IMA en coma flotante. */
    private static final long CUE_TOLERANCE_US = 500_000;

    private final long blockedUntilUs;
    private final Set<Long> spentCues = new HashSet<>();
    private boolean skipMidrolls;

    /** @param startUs punto de inicio de la reproducción: ni un mid-roll en él ni antes. */
    MidrollTimeline(long startUs) {
        blockedUntilUs = startUs > 0 ? startUs + START_TOLERANCE_US : 0;
    }

    void setSkipMidrolls(boolean skip) {
        skipMidrolls = skip;
    }

    /** El corte no va a sonar más: ya se ha visto, o IMA lo ofreció y no se arrancó. */
    void markSpent(long cueUs) {
        spentCues.add(cueUs);
    }

    boolean isSpent(long cueUs) {
        return spentCues.contains(cueUs);
    }

    /** Hora exacta que tiene en media3 el corte de {@code cueUs}; si no lo encuentra, la misma que recibe. */
    static long exactCue(AdPlaybackState real, long cueUs) {
        int group = groupOf(real, cueUs);
        return group != C.INDEX_UNSET ? real.getAdGroup(group).timeUs : cueUs;
    }

    /** Hora exacta del corte de {@code cueUs} si aún puede sonar, o {@link #NO_CUE}. */
    long playableCue(AdPlaybackState real, long cueUs) {
        int group = groupOf(real, cueUs);
        return group != C.INDEX_UNSET && canPlay(real, group) ? real.getAdGroup(group).timeUs : NO_CUE;
    }

    private static int groupOf(AdPlaybackState real, long cueUs) {
        for (int i = 0; cueUs != NO_CUE && i < real.adGroupCount; i++) {
            long timeUs = real.getAdGroup(i).timeUs;
            if (timeUs != C.TIME_END_OF_SOURCE && Math.abs(timeUs - cueUs) <= CUE_TOLERANCE_US) {
                return i;
            }
        }
        return C.INDEX_UNSET;
    }

    /**
     * El estado para ExoPlayer: los cortes hasta {@code landingUs} van como saltados, salvo {@code chosenUs}.
     *
     * @param landingUs destino del último salto, o punto de inicio.
     */
    AdPlaybackState forPlayer(AdPlaybackState real, long landingUs, long chosenUs) {
        AdPlaybackState state = real;
        int chosen = C.INDEX_UNSET;
        for (int i = 0; i < real.adGroupCount; i++) {
            AdPlaybackState.AdGroup group = real.getAdGroup(i);
            if (group.timeUs == C.TIME_END_OF_SOURCE || !group.hasUnplayedAds()) {
                continue;
            }
            if (group.timeUs == chosenUs && canPlay(real, i)) {
                chosen = i;
            } else if (group.timeUs <= landingUs || !canPlay(real, i)) {
                state = state.withSkippedAdGroup(i);
            }
        }
        if (chosen != C.INDEX_UNSET) {
            // ExoPlayer solo mira el último corte antes de la posición: los que hay entre el elegido y el destino,
            // que ya no suenan, se pasan a justo después del destino.
            for (int i = chosen + 1; i < state.adGroupCount; i++) {
                long timeUs = state.getAdGroup(i).timeUs;
                if (timeUs == C.TIME_END_OF_SOURCE || timeUs > landingUs) {
                    break;
                }
                state = state.withAdGroupTimeUs(i, landingUs + 1000);
            }
        }
        return state;
    }

    /**
     * La posición del contenido que lee IMA.
     *
     * @param playingGroup corte en el que está el reproductor, o {@link C#INDEX_UNSET}.
     * @param waitsForPreroll el pre-roll está por decidir.
     */
    long forIma(AdPlaybackState real, long contentUs, int playingGroup, boolean waitsForPreroll) {
        if (waitsForPreroll) {
            return 0;
        }
        if (playingGroup >= 0 && playingGroup < real.adGroupCount) {
            long timeUs = real.getAdGroup(playingGroup).timeUs;
            return timeUs == C.TIME_END_OF_SOURCE ? contentUs : timeUs;
        }
        if (skipMidrolls) {
            return 0;
        }
        boolean hasPendingBehind = false;
        for (int i = 0; i < real.adGroupCount; i++) {
            AdPlaybackState.AdGroup group = real.getAdGroup(i);
            if (group.timeUs <= 0 || !group.hasUnplayedAds() || spentCues.contains(group.timeUs)) {
                continue;
            }
            if (group.timeUs <= contentUs) {
                hasPendingBehind = true;
            } else if (hasPendingBehind) {
                return group.timeUs - contentUs <= LOAD_AHEAD_US ? group.timeUs : 0;
            } else {
                break;
            }
        }
        return hasPendingBehind ? 0 : contentUs;
    }

    private boolean canPlay(AdPlaybackState real, int index) {
        AdPlaybackState.AdGroup group = real.getAdGroup(index);
        if (!group.hasUnplayedAds() || spentCues.contains(group.timeUs)) {
            return false;
        }
        boolean isMidroll = group.timeUs > 0;
        return !isMidroll || !skipMidrolls && group.timeUs > blockedUntilUs;
    }
}
