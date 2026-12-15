// PLAYER-605: arranque del vídeo en la tele con AirPlay ya conectado.
//
// ios/Tests no está en ningún target del repo. Se ejecuta igual que LiveTimeBaseTests, con un
// paquete Swift temporal que enlace RCTExternalStart.swift y este fichero.

@testable import react_native_video
import XCTest

class ExternalStartTests: XCTestCase {
    private func firstNotice(_ times: [Double], playing: Bool = true, airPlay: Bool = true) -> Int? {
        var start = RCTExternalStart()
        return times.firstIndex { start.advanced(to: $0, isPlaying: playing, isExternalPlaybackActive: airPlay) }
    }

    func testDirecto_elSaltoAlBordeNoCuentaYElAvanceSi() {
        // Medido en un iPad con un Apple TV: 0 al poner la fuente y 85734 al situarse en el directo.
        XCTAssertEqual(firstNotice([0, 85_734, 85_734.25]), 2)
    }

    func testVideoQueSeReanuda_elSaltoALaPosicionInicialNoCuenta() {
        XCTAssertEqual(firstNotice([0, 600, 600.25]), 2)
    }

    func testTeleParadaEnCero_noAvisa() {
        // timeControl=2 rate=1.0 airplay=1 t=0.0, durante minutos.
        XCTAssertNil(firstNotice([0, 0, 0, 0]))
        XCTAssertNil(firstNotice([0, 0.01, 0.01]))
        XCTAssertEqual(firstNotice([0, 0.01, 0.06, 0.11]), 3)
    }

    func testUnaLecturaSinHoraNoEstorba() {
        XCTAssertEqual(firstNotice([.nan, 0, 0.25]), 2)
    }

    func testSinAirPlayOEnPausa_noAvisa() {
        XCTAssertNil(firstNotice([0, 0.25, 0.5], airPlay: false))
        XCTAssertNil(firstNotice([0, 0.25, 0.5], playing: false))
    }

    func testAvisaUnaVezPorFuente() {
        var start = RCTExternalStart()
        let notice = { (time: Double) in start.advanced(to: time, isPlaying: true, isExternalPlaybackActive: true) }
        XCTAssertEqual([0, 0.25, 0.5].map(notice), [false, true, false])
        start.reset()
        XCTAssertEqual([0, 0.25].map(notice), [false, true])
    }
}
