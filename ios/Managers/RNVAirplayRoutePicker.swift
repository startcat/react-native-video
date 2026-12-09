import AVKit
import React
import UIKit

/// Abre el selector de AirPlay del sistema (`showAirplayRoutePicker` en JS).
///
/// `react-airplay` (1.2 y 2.0) crea un `AVRoutePickerView` oculto y le simula un toque sin
/// añadirlo a ninguna ventana. Desde iOS 27.2, con el ciclo de vida UIScene, eso ya no presenta
/// nada. Aquí el selector se cuelga de la ventana de la escena activa antes del toque.
@objc(RNVAirplayRoutePicker)
class RNVAirplayRoutePicker: NSObject {
    #if os(iOS)
        /// Se reutiliza y se queda en la ventana, oculta y sin tamaño, porque el selector se presenta
        /// después del toque anclado a esta vista. Así no hay que decidir cuándo quitarla.
        private var routePickerView: AVRoutePickerView?
    #endif

    @objc
    static func requiresMainQueueSetup() -> Bool {
        return false
    }

    @objc(show:resolver:rejecter:)
    func show(
        _ options: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        #if os(iOS)
            DispatchQueue.main.async { [self] in
                guard let window = Self.activeWindow() else {
                    reject("airplay_no_window", "No hay ninguna ventana activa para mostrar el selector de AirPlay", nil)
                    return
                }

                let routePickerView = self.routePickerView ?? AVRoutePickerView(frame: .zero)
                self.routePickerView = routePickerView
                routePickerView.isHidden = true
                routePickerView.prioritizesVideoDevices = options?["prioritizesVideoDevices"] as? Bool ?? false
                if routePickerView.window !== window {
                    routePickerView.removeFromSuperview()
                    window.addSubview(routePickerView)
                }
                routePickerView.layoutIfNeeded()

                guard let button = routePickerView.subviews.first(where: { $0 is UIButton }) as? UIButton else {
                    reject("airplay_route_picker_failure", "AVRoutePickerView no tiene botón al que enviar el toque", nil)
                    return
                }

                button.sendActions(for: .touchUpInside)
                resolve(nil)
            }
        #else
            reject("airplay_unsupported", "El selector de AirPlay solo existe en iOS", nil)
        #endif
    }

    #if os(iOS)
        /// La ventana principal de la escena en primer plano; si no hay, la primera disponible.
        private static func activeWindow() -> UIWindow? {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            let ordered = scenes.filter { $0.activationState == .foregroundActive }
                + scenes.filter { $0.activationState != .foregroundActive }
            for scene in ordered {
                if let keyWindow = scene.windows.first(where: { $0.isKeyWindow }) {
                    return keyWindow
                }
            }
            return ordered.first?.windows.first
        }
    #endif
}
