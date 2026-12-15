// PLAYER-606: los reproductores de IMA no se quedan con la tele del contenido.
//
// ios/Tests no está en ningún target del repo. Se ejecuta igual que LiveTimeBaseTests, con un
// paquete Swift temporal que enlace RCTAdPlayers.swift y este fichero.

import AVFoundation
@testable import react_native_video
import XCTest

class AdPlayersTests: XCTestCase {
    func testKeepsNestedAdPlayersOnDeviceAndLeavesTheContent() {
        let root = CALayer()
        let adContainer = CALayer()
        let content = AVPlayer()
        let ads = [AVPlayer(), AVPlayer()]
        root.addSublayer(AVPlayerLayer(player: content))
        root.addSublayer(adContainer)
        ads.forEach { adContainer.addSublayer(AVPlayerLayer(player: $0)) }

        XCTAssertEqual(RCTAdPlayers.keepOnDevice(under: root, contentPlayer: content), 2)
        XCTAssertTrue(content.allowsExternalPlayback)
        XCTAssertTrue(ads.allSatisfy { !$0.allowsExternalPlayback })
    }

    func testNothingToDoWithoutAds() {
        let root = CALayer()
        let content = AVPlayer()
        root.addSublayer(AVPlayerLayer(player: content))
        root.addSublayer(AVPlayerLayer())

        XCTAssertEqual(RCTAdPlayers.keepOnDevice(under: root, contentPlayer: content), 0)
        XCTAssertTrue(content.allowsExternalPlayback)
    }
}
