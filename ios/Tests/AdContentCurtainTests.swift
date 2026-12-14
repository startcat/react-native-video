// EITB-2168/2169/2170: mientras el contenido espera a que IMA decida el pre-roll, no se ve.
//
// ios/Tests no está en ningún target del repo. Se ejecuta como AdStartGateTests, con un paquete
// Swift temporal (fuera del repo) cuyo módulo se llame react_native_video y que enlace también
// RCTAdStartGate.swift (la cortina recibe sus resultados):
//
//   mkdir -p /tmp/rnv-curtain/Sources/react_native_video /tmp/rnv-curtain/Tests/AdContentCurtainTests
//   ln -s "$PWD/ios/Video/Features/RCTAdStartGate.swift" /tmp/rnv-curtain/Sources/react_native_video/
//   ln -s "$PWD/ios/Video/Features/RCTAdContentCurtain.swift" /tmp/rnv-curtain/Sources/react_native_video/
//   ln -s "$PWD/ios/Tests/AdContentCurtainTests.swift" /tmp/rnv-curtain/Tests/AdContentCurtainTests/
//   cat > /tmp/rnv-curtain/Package.swift <<'SWIFT'
//   // swift-tools-version:5.7
//   import PackageDescription
//   let package = Package(name: "react_native_video", platforms: [.macOS(.v12)], targets: [
//       .target(name: "react_native_video", path: "Sources/react_native_video"),
//       .testTarget(name: "AdContentCurtainTests", dependencies: ["react_native_video"], path: "Tests/AdContentCurtainTests"),
//   ])
//   SWIFT
//   (cd /tmp/rnv-curtain && swift test)

@testable import react_native_video
import XCTest

class AdContentCurtainTests: XCTestCase {
    /// Una fuente con anuncios por pedir: el contenido espera a IMA y no se ve.
    private func waitingForAds() -> RCTAdContentCurtain {
        var curtain = RCTAdContentCurtain()
        curtain.arm(holding: true)
        XCTAssertTrue(curtain.hidesContent)
        return curtain
    }

    func testPorDefecto_elContenidoSeVe() {
        XCTAssertFalse(RCTAdContentCurtain().hidesContent)
    }

    func testSinEspera_elContenidoSeVe() {
        // Sin adTagUrl, o con los anuncios ya pedidos para esta vista: como siempre.
        var curtain = RCTAdContentCurtain()
        curtain.arm(holding: false)
        XCTAssertFalse(curtain.hidesContent)
    }

    func testMientrasSeEspera_sigueOculto() {
        var curtain = waitingForAds()
        curtain.apply(.keepWaiting)
        XCTAssertTrue(curtain.hidesContent)
    }

    func testSinPreroll_seVeAlArrancar() {
        // VMAP sin corte en 0, error, PiP o tiempo máximo: la espera acaba y el contenido arranca.
        var curtain = waitingForAds()
        curtain.apply(.startContent)
        XCTAssertFalse(curtain.hidesContent)
    }

    func testConPreroll_sigueOcultoHastaQueAcabaElCorte() {
        // El pre-roll manda: el anuncio va en la vista de IMA, encima, y el contenido sigue parado.
        var curtain = waitingForAds()
        curtain.apply(.adBreak)
        XCTAssertTrue(curtain.hidesContent)
        curtain.adBreakEnded()
        XCTAssertFalse(curtain.hidesContent)
    }

    func testElContenidoEnMarcha_siempreSeVe() {
        // Red de seguridad: si el contenido avanza por un camino no previsto, no se queda en negro.
        var curtain = waitingForAds()
        curtain.contentStartedPlaying()
        XCTAssertFalse(curtain.hidesContent)
    }

    func testUnaFuenteNueva_noHeredaLaCortina() {
        var curtain = waitingForAds()
        curtain.reset()
        XCTAssertFalse(curtain.hidesContent)
    }

    func testUnMidrollLuego_noOcultaElContenido() {
        // Tras la decisión, la puerta queda en idle: un corte posterior no toca la cortina.
        var curtain = waitingForAds()
        curtain.apply(.startContent)
        curtain.apply(.idle)
        XCTAssertFalse(curtain.hidesContent)
        curtain.adBreakEnded()
        XCTAssertFalse(curtain.hidesContent)
    }
}
