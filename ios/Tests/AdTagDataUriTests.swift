// PLAYER-584: VAST/VMAP en línea como URI data: (RFC 2397).
//
// ios/Tests no está en ningún target del repo. Para ejecutarlo sin app ni simulador, con
// un paquete Swift temporal (fuera del repo) cuyo módulo se llame react_native_video:
//
//   mkdir -p /tmp/rnv-datauri/Sources/react_native_video /tmp/rnv-datauri/Tests/DataUriTests
//   ln -s "$PWD/ios/Video/Features/RCTAdTagDataUri.swift" /tmp/rnv-datauri/Sources/react_native_video/
//   ln -s "$PWD/ios/Tests/AdTagDataUriTests.swift" /tmp/rnv-datauri/Tests/DataUriTests/
//   cat > /tmp/rnv-datauri/Package.swift <<'SWIFT'
//   // swift-tools-version:5.7
//   import PackageDescription
//   let package = Package(name: "react_native_video", platforms: [.macOS(.v12)], targets: [
//       .target(name: "react_native_video", path: "Sources/react_native_video"),
//       .testTarget(name: "DataUriTests", dependencies: ["react_native_video"], path: "Tests/DataUriTests"),
//   ])
//   SWIFT
//   (cd /tmp/rnv-datauri && swift test)

@testable import react_native_video
import XCTest

class AdTagDataUriTests: XCTestCase {
    private let vmap = """
    <?xml version="1.0" encoding="UTF-8"?>
    <vmap:VMAP xmlns:vmap="http://www.iab.net/videosuite/vmap" version="1.0">
    <vmap:AdBreak timeOffset="00:10:00.000" breakType="linear" breakId="mid-1">
    <vmap:AdSource><vmap:AdTagURI templateType="vast3"><![CDATA[https://ads.example.com/vast?a=1&b=x%3Dy,z+w&ñ=ü]]></vmap:AdTagURI></vmap:AdSource>
    </vmap:AdBreak>
    </vmap:VMAP>
    """

    private func percentEncoded(_ text: String) -> String {
        // Igual que encodeURIComponent de JS: solo ASCII sin escapar (ñ y ü salen como %C3%B1 y %C3%BC)
        let allowed = CharacterSet(charactersIn:
            "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")
        return text.addingPercentEncoding(withAllowedCharacters: allowed)!
    }

    func testIsDataUri() {
        XCTAssertTrue(RCTAdTagDataUri.isDataUri("data:application/xml,abc"))
        XCTAssertTrue(RCTAdTagDataUri.isDataUri("DATA:application/xml,abc"))
        XCTAssertFalse(RCTAdTagDataUri.isDataUri("https://ads.example.com/vast?u=data:x"))
        XCTAssertFalse(RCTAdTagDataUri.isDataUri(""))
    }

    func testBase64_decodesUtf8Text() {
        let uri = "data:application/xml;base64," + Data(vmap.utf8).base64EncodedString()
        XCTAssertEqual(RCTAdTagDataUri.decode(uri), vmap)
    }

    func testBase64_toleratesLineBreaksAndPercentEscapes() {
        let base64 = Data(vmap.utf8).base64EncodedString(options: [.lineLength64Characters])
        let escaped = base64.replacingOccurrences(of: "+", with: "%2B").replacingOccurrences(of: "/", with: "%2F")
        XCTAssertEqual(RCTAdTagDataUri.decode("data:application/xml;base64," + escaped), vmap)
    }

    func testBase64_headerIsCaseInsensitive() {
        let uri = "data:application/xml;BASE64," + Data(vmap.utf8).base64EncodedString()
        XCTAssertEqual(RCTAdTagDataUri.decode(uri), vmap)
    }

    func testPercentEncoded_keepsPercentPlusAndCommas() {
        // %3D, + y comas de la URL del tag tienen que llegar tal cual a IMA, y ñ/ü como UTF-8
        let encoded = percentEncoded(vmap)
        XCTAssertTrue(encoded.contains("%C3%B1") && encoded.contains("%2C") && encoded.contains("%2B"))
        XCTAssertEqual(RCTAdTagDataUri.decode("data:application/xml," + percentEncoded(vmap)), vmap)
        XCTAssertEqual(RCTAdTagDataUri.decode("data:text/xml;charset=utf-8," + percentEncoded(vmap)), vmap)
    }

    func testPercentEncoded_plusIsNotASpace() {
        XCTAssertEqual(RCTAdTagDataUri.decode("data:,a+b"), "a+b")
    }

    func testInvalidInput_returnsNil() {
        XCTAssertNil(RCTAdTagDataUri.decode("https://ads.example.com/vast"))
        XCTAssertNil(RCTAdTagDataUri.decode("data:application/xml"))
        XCTAssertNil(RCTAdTagDataUri.decode("data:application/xml,"))
        XCTAssertNil(RCTAdTagDataUri.decode("data:application/xml,%ZZ"))
        // Bytes que no son UTF-8
        XCTAssertNil(RCTAdTagDataUri.decode("data:application/xml,%FF"))
        XCTAssertNil(RCTAdTagDataUri.decode("data:application/xml;base64,/w=="))
    }

    func testInvalidBase64_returnsNil() {
        // Longitud que no es múltiplo de 4 ni con relleno: base64 inválido
        XCTAssertNil(RCTAdTagDataUri.decode("data:application/xml;base64,QUJDR"))
        // Solo caracteres fuera del alfabeto: .ignoreUnknownCharacters los quita y queda vacío
        XCTAssertNil(RCTAdTagDataUri.decode("data:application/xml;base64,@@@"))
    }
}
