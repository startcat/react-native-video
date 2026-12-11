// PLAYER-588: tiempo de un directo referido al inicio de su ventana buscable.
//
// ios/Tests no está en ningún target del repo. Para ejecutarlo sin app ni simulador, con
// un paquete Swift temporal (fuera del repo) cuyo módulo se llame react_native_video:
//
//   mkdir -p /tmp/rnv-livetime/Sources/react_native_video /tmp/rnv-livetime/Tests/LiveTimeBaseTests
//   ln -s "$PWD/ios/Video/Features/RCTLiveTimeBase.swift" /tmp/rnv-livetime/Sources/react_native_video/
//   ln -s "$PWD/ios/Tests/LiveTimeBaseTests.swift" /tmp/rnv-livetime/Tests/LiveTimeBaseTests/
//   cat > /tmp/rnv-livetime/Package.swift <<'SWIFT'
//   // swift-tools-version:5.7
//   import PackageDescription
//   let package = Package(name: "react_native_video", platforms: [.macOS(.v12)], targets: [
//       .target(name: "react_native_video", path: "Sources/react_native_video"),
//       .testTarget(name: "LiveTimeBaseTests", dependencies: ["react_native_video"], path: "Tests/LiveTimeBaseTests"),
//   ])
//   SWIFT
//   (cd /tmp/rnv-livetime && swift test)

import CoreMedia
@testable import react_native_video
import XCTest

class LiveTimeBaseTests: XCTestCase {
    private func range(_ start: Double, _ duration: Double) -> CMTimeRange {
        CMTimeRange(
            start: CMTime(seconds: start, preferredTimescale: 1000),
            duration: CMTime(seconds: duration, preferredTimescale: 1000)
        )
    }

    // MARK: - windowStart

    func testDirectoConVentanaDeslizante_elInicioEsElDelRangoBuscable() {
        // Canal de prueba de RFEF: playlist de 300 s, rango buscable de 282 s que ya ha avanzado 13 s.
        let start = RCTLiveTimeBase.windowStart(itemDuration: .indefinite, seekableRange: range(13, 282))
        XCTAssertEqual(start, 13, accuracy: 0.001)
    }

    func testDirectoConVentanaAnclada_elInicioEs0() {
        // EITB: el fork pone ?start= y la ventana crece desde 0.
        let start = RCTLiveTimeBase.windowStart(itemDuration: .indefinite, seekableRange: range(0, 610))
        XCTAssertEqual(start, 0)
    }

    func testVod_elInicioEs0AunqueElRangoNoEmpieceEn0() {
        let duration = CMTime(seconds: 1800, preferredTimescale: 1000)
        let start = RCTLiveTimeBase.windowStart(itemDuration: duration, seekableRange: range(5, 1795))
        XCTAssertEqual(start, 0)
    }

    func testSinRangoBuscable_elInicioEs0() {
        XCTAssertEqual(RCTLiveTimeBase.windowStart(itemDuration: .indefinite, seekableRange: nil), 0)
        XCTAssertEqual(RCTLiveTimeBase.windowStart(itemDuration: .indefinite, seekableRange: .invalid), 0)
        XCTAssertEqual(RCTLiveTimeBase.windowStart(itemDuration: .indefinite, seekableRange: .zero), 0)
    }

    func testDuracionInvalida_elInicioEs0() {
        // Item aún sin cargar: no se sabe si es un directo.
        XCTAssertEqual(RCTLiveTimeBase.windowStart(itemDuration: .invalid, seekableRange: range(13, 282)), 0)
    }

    // MARK: - Conversión

    func testConVentanaDeslizante_elTiempoVaReferidoALaVentana() {
        // 13 s después de abrir: item en 295 s, rango buscable [13, 295].
        let windowStart = 13.0
        let windowTime = RCTLiveTimeBase.toWindowTime(295, windowStart: windowStart)
        XCTAssertEqual(windowTime, 282, accuracy: 0.001)
        XCTAssertEqual(RCTLiveTimeBase.toItemTime(windowTime, windowStart: windowStart), 295, accuracy: 0.001)
    }

    func testIdaYVuelta() {
        for windowStart in [0.0, 6, 13, 600.5] {
            for windowTime in [0.0, 10, 141, 282] {
                let item = RCTLiveTimeBase.toItemTime(windowTime, windowStart: windowStart)
                XCTAssertEqual(RCTLiveTimeBase.toWindowTime(item, windowStart: windowStart), windowTime, accuracy: 0.001)
            }
        }
    }

    func testConVentanaAnclada_noCambiaNada() {
        // Con inicio 0, el tiempo que va a JS y el que se pide a AVPlayer son los de siempre.
        for t in [0.0, 1, 282.5, 3600] {
            XCTAssertEqual(RCTLiveTimeBase.toWindowTime(t, windowStart: 0), t)
            XCTAssertEqual(RCTLiveTimeBase.toItemTime(t, windowStart: 0), t)
        }
    }

    func testPosicionQueLaVentanaYaHaDejadoAtras_vaAlInicio() {
        XCTAssertEqual(RCTLiveTimeBase.toWindowTime(10, windowStart: 13), 0)
    }

    func testMenos10sYBarra_enLaVentanaDeslizante() {
        // El gestor pide «−10 s» desde 280 (tiempo de ventana) y soltar la barra en 141 (la mitad).
        let windowStart = 300.0
        XCTAssertEqual(RCTLiveTimeBase.toItemTime(270, windowStart: windowStart), 570, accuracy: 0.001)
        XCTAssertEqual(RCTLiveTimeBase.toItemTime(141, windowStart: windowStart), 441, accuracy: 0.001)
    }
}
