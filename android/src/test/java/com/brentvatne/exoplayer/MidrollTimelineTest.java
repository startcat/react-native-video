package com.brentvatne.exoplayer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import androidx.media3.common.AdPlaybackState;
import androidx.media3.common.C;

import org.junit.Test;

/**
 * EITB-2119: lo que ven ExoPlayer e IMA de los cortes de un VMAP. Cortes de Gaupasa en PRE: pre-roll,
 * 20:00, 40:00, 60:00 y post-roll. Se ejecuta en la JVM (ver AdTagDataUriTest).
 */
public class MidrollTimelineTest {
    private static final long MIN_US = 60_000_000L;
    private static final long NONE = MidrollTimeline.NO_CUE;
    private static final int PRE = 0;
    private static final int M20 = 1;
    private static final int M40 = 2;
    private static final int M60 = 3;
    private static final int POST = 4;

    private static AdPlaybackState cuts() {
        AdPlaybackState state = new AdPlaybackState("ads", 0, 20 * MIN_US, 40 * MIN_US, 60 * MIN_US, C.TIME_END_OF_SOURCE);
        for (int i = 0; i < state.adGroupCount; i++) {
            state = state.withAdCount(i, 2);
        }
        return state;
    }

    private static boolean plays(AdPlaybackState state, int group) {
        return state.getAdGroup(group).hasUnplayedAds();
    }

    /** El grupo que ExoPlayer pone en esa posición: el último con hora igual o anterior, si le quedan anuncios. */
    private static int groupAt(AdPlaybackState state, long positionUs) {
        return state.getAdGroupIndexForPositionUs(positionUs, 80 * MIN_US);
    }

    // ---- lo que ve ExoPlayer

    @Test
    public void alSaltarSoloSuenaElElegido() {
        AdPlaybackState seen = new MidrollTimeline(0).forPlayer(cuts(), 45 * MIN_US, 40 * MIN_US);
        assertFalse(plays(seen, M20));
        assertTrue(plays(seen, M40));
        assertTrue(plays(seen, M60));
        assertTrue(plays(seen, POST));
        assertEquals(M40, groupAt(seen, 45 * MIN_US));
    }

    @Test
    public void elElegidoPuedeNoSerElUltimoAntesDelDestino() {
        // Dos saltos: el primero cruza 20:00 y el segundo acaba pasado 40:00, que ya sonó o no toca.
        AdPlaybackState seen = new MidrollTimeline(0).forPlayer(cuts(), 45 * MIN_US, 20 * MIN_US);
        assertEquals(M20, groupAt(seen, 45 * MIN_US));
        assertFalse(plays(seen, M40));
    }

    @Test
    public void sinElegidoNoSuenaNingunoDeLosSaltados() {
        AdPlaybackState seen = new MidrollTimeline(0).forPlayer(cuts(), 45 * MIN_US, NONE);
        assertEquals(C.INDEX_UNSET, groupAt(seen, 45 * MIN_US));
        assertTrue(plays(seen, M60));
    }

    @Test
    public void unSaltadoVuelveAEstarPendienteSiSeRetrocedeAntesDeEl() {
        MidrollTimeline timeline = new MidrollTimeline(0);
        AdPlaybackState real = cuts();
        timeline.forPlayer(real, 45 * MIN_US, 40 * MIN_US);
        assertTrue(plays(timeline.forPlayer(real, 19 * MIN_US, NONE), M20));
    }

    @Test
    public void unGastadoNoSuenaMasAunqueSeRetroceda() {
        MidrollTimeline timeline = new MidrollTimeline(0);
        timeline.markSpent(20 * MIN_US);
        assertFalse(plays(timeline.forPlayer(cuts(), 19 * MIN_US, NONE), M20));
        assertFalse(plays(timeline.forPlayer(cuts(), 25 * MIN_US, 20 * MIN_US), M20));
    }

    @Test
    public void alRetomarNoSuenaNingunMidrollHastaUnSegundoDespuesDelInicio() {
        MidrollTimeline timeline = new MidrollTimeline(40 * MIN_US);
        AdPlaybackState seen = timeline.forPlayer(cuts(), 40 * MIN_US, 0);
        assertEquals(PRE, groupAt(seen, 40 * MIN_US));
        // Ni siquiera volviendo atrás.
        AdPlaybackState back = timeline.forPlayer(cuts(), 10 * MIN_US, NONE);
        assertFalse(plays(back, M20));
        assertFalse(plays(back, M40));
        assertTrue(plays(back, M60));
    }

    @Test
    public void sinMidrollsQuedanElPrerollYElPostroll() {
        MidrollTimeline timeline = new MidrollTimeline(0);
        timeline.setSkipMidrolls(true);
        AdPlaybackState seen = timeline.forPlayer(cuts(), 0, 0);
        assertTrue(plays(seen, PRE));
        assertFalse(plays(seen, M20));
        assertFalse(plays(seen, M40));
        assertFalse(plays(seen, M60));
        assertTrue(plays(seen, POST));
    }

    // ---- la posición que lee IMA (dispara el último corte sin disparar hasta esa posición)

    @Test
    public void imaVeCeroHastaQueAcabaElPreroll() {
        MidrollTimeline timeline = new MidrollTimeline(35 * MIN_US);
        assertEquals(0, timeline.forIma(cuts(), 35 * MIN_US, C.INDEX_UNSET, true));
    }

    @Test
    public void imaVeLaPosicionRealSiNoHayPendientesDetras() {
        MidrollTimeline timeline = new MidrollTimeline(0);
        assertEquals(19 * MIN_US, timeline.forIma(cuts(), 19 * MIN_US, C.INDEX_UNSET, false));
    }

    @Test
    public void conPendientesDetrasImaVeCeroYNoGastaNinguno() {
        MidrollTimeline timeline = new MidrollTimeline(0);
        assertEquals(0, timeline.forIma(cuts(), 25 * MIN_US, C.INDEX_UNSET, false));
    }

    @Test
    public void conPendientesDetrasImaVeElSiguienteCuatroSegundosAntes() {
        MidrollTimeline timeline = new MidrollTimeline(0);
        assertEquals(0, timeline.forIma(cuts(), 40 * MIN_US - 4_000_001, C.INDEX_UNSET, false));
        assertEquals(40 * MIN_US, timeline.forIma(cuts(), 40 * MIN_US - 4_000_000, C.INDEX_UNSET, false));
    }

    @Test
    public void enUnCorteImaVeSuHora() {
        MidrollTimeline timeline = new MidrollTimeline(0);
        assertEquals(20 * MIN_US, timeline.forIma(cuts(), 45 * MIN_US, M20, false));
        assertEquals(79 * MIN_US, timeline.forIma(cuts(), 79 * MIN_US, POST, false));
    }

    @Test
    public void losGastadosNoCuentanComoPendientes() {
        MidrollTimeline timeline = new MidrollTimeline(0);
        timeline.markSpent(20 * MIN_US);
        assertEquals(25 * MIN_US, timeline.forIma(cuts(), 25 * MIN_US, C.INDEX_UNSET, false));
    }

    @Test
    public void sinMidrollsImaNoPideNinguno() {
        MidrollTimeline timeline = new MidrollTimeline(0);
        timeline.setSkipMidrolls(true);
        assertEquals(0, timeline.forIma(cuts(), 20 * MIN_US, C.INDEX_UNSET, false));
        assertEquals(79 * MIN_US, timeline.forIma(cuts(), 79 * MIN_US, POST, false));
    }

    // ---- cortes por su hora

    @Test
    public void buscaElCorteConMargenDeRedondeo() {
        MidrollTimeline timeline = new MidrollTimeline(0);
        assertEquals(40 * MIN_US, timeline.playableCue(cuts(), 40 * MIN_US + 40_000));
        assertEquals(NONE, timeline.playableCue(cuts(), 41 * MIN_US));
        assertEquals(NONE, timeline.playableCue(cuts(), NONE));
    }

    @Test
    public void unCorteVistoOGastadoNoSePuedeElegir() {
        MidrollTimeline timeline = new MidrollTimeline(0);
        timeline.markSpent(40 * MIN_US);
        assertEquals(NONE, timeline.playableCue(cuts(), 40 * MIN_US));
        AdPlaybackState seen = cuts().withSkippedAdGroup(M20);
        assertEquals(NONE, timeline.playableCue(seen, 20 * MIN_US));
    }
}
