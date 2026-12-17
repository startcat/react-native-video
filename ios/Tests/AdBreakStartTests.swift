// EITB-2119: a qué corte corresponde cada CONTENT_RESUME_REQUESTED cuando los cortes los decide JS.
//
// Se ejecuta como AdStartGateTests, con RCTAdBreakStart.swift y este fichero en el paquete temporal.

@testable import react_native_video
import XCTest

class AdBreakStartTests: XCTestCase {
    func testUnCorteNormalAcabaConSuReanudacion() {
        var start = RCTAdBreakStart()
        start.offer(at: 1200)
        XCTAssertEqual(start.answer(play: true), 1200)
        start.pauseRequested()
        XCTAssertEqual(start.resumeRequested(), .endsBreak)
    }

    func testLaReanudacionDeAntesDeLaPausaNoEsElFinal() {
        var offered = RCTAdBreakStart()
        offered.offer(at: 0)
        XCTAssertEqual(offered.resumeRequested(), .isEarly)
        XCTAssertEqual(offered.answer(play: true), 0)
        XCTAssertTrue(offered.waitsForPause)

        var started = RCTAdBreakStart()
        started.offer(at: 0)
        XCTAssertEqual(started.answer(play: true), 0)
        XCTAssertFalse(started.waitsForPause)
        XCTAssertEqual(started.resumeRequested(), .isEarly)
        XCTAssertTrue(started.waitsForPause)
        started.pauseRequested()
        XCTAssertFalse(started.waitsForPause)
    }

    func testOtroCorteOfrecidoNoTapaElFinalDelQueSuena() {
        var start = RCTAdBreakStart()
        start.offer(at: 1200)
        _ = start.answer(play: true)
        start.pauseRequested()
        start.offer(at: 2400)
        XCTAssertEqual(start.resumeRequested(), .endsBreak)
        XCTAssertEqual(start.answer(play: false), 2400)
        XCTAssertFalse(start.waitsForPause)
    }

    func testElFinalDelQueSuenaNoCuentaComoPausaPendienteDelSiguiente() {
        var start = RCTAdBreakStart()
        start.offer(at: 1200)
        _ = start.answer(play: true)
        start.pauseRequested()
        start.offer(at: 2400)
        _ = start.answer(play: true)
        XCTAssertEqual(start.resumeRequested(), .endsBreak)
        XCTAssertFalse(start.waitsForPause)
        XCTAssertEqual(start.resumeRequested(), .isEarly)
        XCTAssertTrue(start.waitsForPause)
    }

    func testSinCortesDeJSUnaReanudacionSueltaLosAcaba() {
        var start = RCTAdBreakStart()
        XCTAssertEqual(start.resumeRequested(), .endsBreak)
    }

    func testUnaRespuestaTardiaTrasSoltarLosAnunciosNoArrancaNada() {
        var start = RCTAdBreakStart()
        start.offer(at: 1200)
        start.reset()
        XCTAssertNil(start.answer(play: true))
        XCTAssertNil(start.answer(play: true))
    }
}
