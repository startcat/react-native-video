// PLAYER-618: el vídeo se quedaba parado al abrir y cerrar el centro de control.
//
// ios/Tests no está en ningún target del repo. Se ejecuta igual que LiveTimeBaseTests, con un
// paquete Swift temporal que enlace RCTFocusPause.swift y este fichero.

@testable import react_native_video
import AVFoundation
import XCTest

class FocusPauseTests: XCTestCase {
    func testLaPausaNuestraSeQuitaAlVolver() {
        var pause = RCTFocusPause()
        XCTAssertTrue(pause.focusLost(isPlaying: true, keepsPlaying: false))
        XCTAssertTrue(pause.focusRecovered(isPausedByJS: false))
    }

    func testSiJSPausaSinFoco_noSeReanuda() {
        var pause = RCTFocusPause()
        XCTAssertTrue(pause.focusLost(isPlaying: true, keepsPlaying: false))
        XCTAssertFalse(pause.focusRecovered(isPausedByJS: true))
    }

    func testUnVideoYaParadoNoSeTocaNiSeReanuda() {
        var pause = RCTFocusPause()
        XCTAssertFalse(pause.focusLost(isPlaying: false, keepsPlaying: false))
        XCTAssertFalse(pause.focusRecovered(isPausedByJS: false))
    }

    func testConAudioEnSegundoPlanoOAirPlay_noSePausa() {
        var pause = RCTFocusPause()
        XCTAssertFalse(pause.focusLost(isPlaying: true, keepsPlaying: true))
        XCTAssertFalse(pause.focusRecovered(isPausedByJS: false))
    }

    func testSoloReanudaUnaVezPorPausa() {
        var pause = RCTFocusPause()
        XCTAssertTrue(pause.focusLost(isPlaying: true, keepsPlaying: false))
        XCTAssertTrue(pause.focusRecovered(isPausedByJS: false))
        XCTAssertFalse(pause.focusRecovered(isPausedByJS: false))
    }

    /// Al empezar un anuncio, IMA pausa el contenido y `_paused` pasa a true. Esa pausa no es de JS.
    func testEnUnAnuncio_laPausaDeIMANoEsDeJS() {
        XCTAssertFalse(RCTFocusPause.isPausedByJS(paused: true, isAdPlaying: true, pausedBeforeAd: false))
    }

    func testEnUnAnuncioPausadoPorLaPersona_esDeJS() {
        XCTAssertTrue(RCTFocusPause.isPausedByJS(paused: true, isAdPlaying: true, pausedBeforeAd: true))
    }

    func testSinAnuncioMandaLaPausaActual() {
        XCTAssertTrue(RCTFocusPause.isPausedByJS(paused: true, isAdPlaying: false, pausedBeforeAd: nil))
        XCTAssertFalse(RCTFocusPause.isPausedByJS(paused: false, isAdPlaying: false, pausedBeforeAd: nil))
        XCTAssertTrue(RCTFocusPause.isPausedByJS(paused: true, isAdPlaying: false, pausedBeforeAd: false))
    }

    /// El motivo del fallo, con un AVPlayer de verdad: pausar cambia `timeControlStatus` antes de que
    /// `pause()` termine. Al volver el foco, «¿estaba en marcha?» ya contesta que no.
    func testPausarApagaElEstadoEnElActo() {
        let player = AVPlayer(playerItem: AVPlayerItem(url: URL(string: "http://127.0.0.1:9/x.m3u8")!))
        var states: [AVPlayer.TimeControlStatus] = []
        let observer = player.observe(\.timeControlStatus) { player, _ in states.append(player.timeControlStatus) }
        defer { observer.invalidate() }
        player.play()
        XCTAssertNotEqual(player.timeControlStatus, .paused)
        states = []
        player.pause()
        XCTAssertEqual(states.last, .paused)
    }
}
