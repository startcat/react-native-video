// PLAYER-591: en VOD con IMA, el contenido espera a que IMA decida el pre-roll.
//
// ios/Tests no está en ningún target del repo. Se ejecuta igual que LiveTimeBaseTests, con un
// paquete Swift temporal (fuera del repo) cuyo módulo se llame react_native_video:
//
//   mkdir -p /tmp/rnv-adgate/Sources/react_native_video /tmp/rnv-adgate/Tests/AdStartGateTests
//   ln -s "$PWD/ios/Video/Features/RCTAdStartGate.swift" /tmp/rnv-adgate/Sources/react_native_video/
//   ln -s "$PWD/ios/Tests/AdStartGateTests.swift" /tmp/rnv-adgate/Tests/AdStartGateTests/
//   cat > /tmp/rnv-adgate/Package.swift <<'SWIFT'
//   // swift-tools-version:5.7
//   import PackageDescription
//   let package = Package(name: "react_native_video", platforms: [.macOS(.v12)], targets: [
//       .target(name: "react_native_video", path: "Sources/react_native_video"),
//       .testTarget(name: "AdStartGateTests", dependencies: ["react_native_video"], path: "Tests/AdStartGateTests"),
//   ])
//   SWIFT
//   (cd /tmp/rnv-adgate && swift test)

@testable import react_native_video
import XCTest

class AdStartGateTests: XCTestCase {
    /// Una fuente VOD con anuncios por pedir y el item ya listo: el punto en que hoy arrancaba.
    private func vodWaitingForAds() -> RCTAdStartGate {
        var gate = RCTAdStartGate()
        gate.arm(adsPending: true)
        XCTAssertEqual(gate.handle(.itemReady), .keepWaiting)
        return gate
    }

    // MARK: - Cuándo se espera

    func testSinAnunciosPorPedir_noEsperaNada() {
        // Sin adTagUrl, o con los anuncios ya pedidos para esta vista: como siempre.
        var gate = RCTAdStartGate()
        gate.arm(adsPending: false)
        XCTAssertFalse(gate.isHolding)
        XCTAssertEqual(gate.handle(.itemReady), .idle)
        XCTAssertEqual(gate.handle(.timeout), .idle)
    }

    func testVODConAnuncios_esperaDesdeQueHayItem() {
        var gate = RCTAdStartGate()
        gate.arm(adsPending: true)
        XCTAssertTrue(gate.isHolding)
        XCTAssertEqual(gate.handle(.itemReady), .keepWaiting)
        XCTAssertTrue(gate.isHolding)
    }

    func testDirectoConAnuncios_esperaComoElVOD() {
        // El pre-roll de un directo también pausa el contenido: si arranca antes, Youbora manda el
        // /start y el /joinTime antes del corte y no hay join tras el /adBreakStop (iPad e iPhone, 858).
        var gate = RCTAdStartGate()
        gate.arm(adsPending: true)
        XCTAssertEqual(gate.handle(.itemReady), .keepWaiting)
        XCTAssertTrue(gate.isHolding)
        XCTAssertEqual(gate.handle(.adsLoaded(cuePoints: [0])), .keepWaiting)
        XCTAssertEqual(gate.handle(.contentPauseRequested), .adBreak)
    }

    func testDirectoConAnuncios_arrancaSinPrerollConErrorConPiPOAlTiempoMaximo() {
        let salidas: [RCTAdStartGate.Event] = [
            .adsLoaded(cuePoints: [600, -1]), .adsFailed, .pictureInPicture, .timeout,
        ]
        for salida in salidas {
            var gate = RCTAdStartGate()
            gate.arm(adsPending: true)
            XCTAssertEqual(gate.handle(.itemReady), .keepWaiting)
            XCTAssertEqual(gate.handle(salida), .startContent, "Con \(salida)")
        }
    }

    func testDirectoSinAnuncios_noEspera() {
        var gate = RCTAdStartGate()
        gate.arm(adsPending: false)
        XCTAssertFalse(gate.isHolding)
        XCTAssertEqual(gate.handle(.itemReady), .idle)
    }

    // MARK: - Cue points del VMAP (adsLoadedWith)

    func testVMAPConPreroll_esperaALaPausaDeIMA() {
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.adsLoaded(cuePoints: [0, 15, -1])), .keepWaiting)
        XCTAssertEqual(gate.handle(.adLoaded(timeOffset: 0, willStart: true)), .keepWaiting)
        XCTAssertEqual(gate.handle(.contentPauseRequested), .adBreak)
        XCTAssertFalse(gate.isHolding)
    }

    func testVMAPSinPreroll_arrancaAlCargar() {
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.adsLoaded(cuePoints: [15, -1])), .startContent)
        XCTAssertFalse(gate.isHolding)
    }

    func testVMAPSoloConPostroll_arrancaAlCargar() {
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.adsLoaded(cuePoints: [-1])), .startContent)
    }

    func testVASTSuelto_sinCuePoints_esperaALaPausa() {
        // IMA da adCuePoints vacío para un anuncio suelto: lo pone al principio con start().
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.adsLoaded(cuePoints: [])), .keepWaiting)
        XCTAssertEqual(gate.handle(.contentPauseRequested), .adBreak)
    }

    // MARK: - LOADED

    func testLoadedDeUnMidroll_arranca() {
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.adLoaded(timeOffset: 15, willStart: true)), .startContent)
    }

    func testLoadedDelPostroll_arranca() {
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.adLoaded(timeOffset: -1, willStart: true)), .startContent)
    }

    func testLoadedSinPod_sigueEsperando() {
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.adLoaded(timeOffset: nil, willStart: true)), .keepWaiting)
    }

    func testLoadedConPiP_arranca() {
        // Con PiP el fork no llama a start(): IMA no va a pausar el contenido.
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.adLoaded(timeOffset: 0, willStart: false)), .startContent)
    }

    // MARK: - Lo que suelta la espera

    func testFalloDeCarga_arranca() {
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.adsFailed), .startContent)
        XCTAssertFalse(gate.isHolding)
    }

    func testLogDeIMAAntesDelCorte_arranca() {
        // Sin relleno en el pre-roll de un VMAP: IMA da un LOG y no pausa.
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.adsLoaded(cuePoints: [0, 15])), .keepWaiting)
        XCTAssertEqual(gate.handle(.adLog), .startContent)
    }

    func testReanudacionSinPausa_arranca() {
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.contentResumeRequested), .startContent)
    }

    func testTodosLosAnunciosAcabados_arranca() {
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.allAdsCompleted), .startContent)
    }

    func testPiPActivo_arranca() {
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.pictureInPicture), .startContent)
    }

    func testTiempoMaximo_arranca() {
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.timeout), .startContent)
    }

    // MARK: - Una sola decisión por fuente

    func testTrasLaDecision_loQueLlegaDespuesNoHaceNada() {
        // El mid-roll, su LOG o el tiempo máximo ya no tocan el contenido.
        var gate = vodWaitingForAds()
        XCTAssertEqual(gate.handle(.contentPauseRequested), .adBreak)
        XCTAssertEqual(gate.handle(.contentResumeRequested), .idle)
        XCTAssertEqual(gate.handle(.adLog), .idle)
        XCTAssertEqual(gate.handle(.timeout), .idle)
        XCTAssertEqual(gate.handle(.contentPauseRequested), .idle)
    }

    func testFuenteNueva_reinicia() {
        var gate = vodWaitingForAds()
        gate.reset()
        XCTAssertFalse(gate.isHolding)
        XCTAssertEqual(gate.handle(.timeout), .idle)
        gate.arm(adsPending: true)
        XCTAssertTrue(gate.isHolding)
    }

    // MARK: - Tiempo máximo

    func testTiempoMaximo_esLaSumaDeLosTiemposDeLaApp() {
        // RFEF manda 5 s y 5 s por playerAds.
        XCTAssertEqual(RCTAdStartGate.maxWaitSeconds(vastLoadTimeoutMs: 5000, mediaLoadTimeoutMs: 5000), 10, accuracy: 0.001)
    }

    func testTiempoMaximo_sinTiemposDeLaApp_8s() {
        XCTAssertEqual(RCTAdStartGate.maxWaitSeconds(vastLoadTimeoutMs: 0, mediaLoadTimeoutMs: 0), 8, accuracy: 0.001)
    }

    func testTiempoMaximo_nuncaMenosDe8s() {
        XCTAssertEqual(RCTAdStartGate.maxWaitSeconds(vastLoadTimeoutMs: 3000, mediaLoadTimeoutMs: 2000), 8, accuracy: 0.001)
        XCTAssertEqual(RCTAdStartGate.maxWaitSeconds(vastLoadTimeoutMs: 10000, mediaLoadTimeoutMs: 0), 10, accuracy: 0.001)
    }
}
