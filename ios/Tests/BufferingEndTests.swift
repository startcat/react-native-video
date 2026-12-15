// PLAYER-605: fin de la carga con AirPlay ya conectado.
//
// ios/Tests no está en ningún target del repo. Se ejecuta igual que LiveTimeBaseTests, con un
// paquete Swift temporal que enlace RCTBufferingEnd.swift y este fichero.

@testable import react_native_video
import XCTest

class BufferingEndTests: XCTestCase {
    private func notify(playing: Bool, buffering: Bool, airPlay: Bool) -> Bool {
        RCTBufferingEnd.shouldNotify(isPlaying: playing, isBuffering: buffering, isExternalPlaybackActive: airPlay)
    }

    func testAirPlayDesdeElPrincipio_avisaAunqueNoHubieraBuffering() {
        // Medido en un iPad con un Apple TV: timeControl=2 airplay=1 buffering=0.
        XCTAssertTrue(notify(playing: true, buffering: false, airPlay: true))
    }

    func testSinAirPlay_soloCierraUnBufferingAbierto() {
        XCTAssertTrue(notify(playing: true, buffering: true, airPlay: false))
        XCTAssertFalse(notify(playing: true, buffering: false, airPlay: false))
    }

    func testSiNoReproduce_noAvisa() {
        // Esperando datos o en pausa: el aviso de carga lenta tiene que seguir saliendo.
        XCTAssertFalse(notify(playing: false, buffering: true, airPlay: true))
        XCTAssertFalse(notify(playing: false, buffering: false, airPlay: true))
        XCTAssertFalse(notify(playing: false, buffering: true, airPlay: false))
    }
}
