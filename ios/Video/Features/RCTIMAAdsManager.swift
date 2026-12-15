#if RNUSE_GOOGLE_IMA
    import Foundation
    import GoogleInteractiveMediaAds

    class RCTIMAAdsManager: NSObject, IMAAdsLoaderDelegate, IMAAdsManagerDelegate, IMALinkOpenerDelegate {
        private weak var _video: RCTVideo?
        private var _pipEnabled: () -> Bool

        /* Entry point for the SDK. Used to make ad requests. */
        private var adsLoader: IMAAdsLoader!
        /* Main point of interaction with the SDK. Created by the SDK as the result of an ad request. */
        private var adsManager: IMAAdsManager!
        /* Track if adsManager.start() has been called to avoid calling it multiple times for ad pods */
        private var adsManagerStarted: Bool = false
        /* Reference to the ad display container to clean up views after ads */
        private var adDisplayContainer: IMAAdDisplayContainer?
        /* PLAYER-606: a break was discarded after IMA had asked to pause the content for it */
        private var skippingAdBreak = false

        init(video: RCTVideo!, pipEnabled: @escaping () -> Bool) {
            _video = video
            _pipEnabled = pipEnabled

            super.init()
        }

        func setUpAdsLoader() {
            let settings = IMASettings()
            // Language priority:
            //   1. The `adLanguage` prop forwarded from React Native (if the
            //      consumer wants to pin IMA's UI to a specific locale).
            //   2. The device's preferred language (preserves legacy behaviour
            //      for consumers that do not pass `adLanguage`).
            //   3. "en" as a last-resort fallback.
            settings.language = _video?.getAdLanguage() ?? Locale.preferredLanguages.first ?? "en"
            adsLoader = IMAAdsLoader(settings: settings)
            adsLoader.delegate = self
        }

        func requestAds() {
            guard let _video else { return }
            // Create ad display container for ad rendering.
            // Store reference to clean up views after ads finish
            adDisplayContainer = IMAAdDisplayContainer(adContainer: _video, viewController: _video.reactViewController())

            let adTagUrl = _video.getAdTagUrl()
            let contentPlayhead = _video.getContentPlayhead()

            if let adTagUrl, contentPlayhead != nil, let adDisplayContainer {
                let request: IMAAdsRequest
                if RCTAdTagDataUri.isDataUri(adTagUrl) {
                    // PLAYER-584: VAST/VMAP en línea (`data:`, RFC 2397). IMA no descarga
                    // URIs `data:`: la respuesta va como adsResponse.
                    guard let adsResponse = RCTAdTagDataUri.decode(adTagUrl) else {
                        // Igual que un fallo de carga de IMA: el contenido sigue sin anuncios
                        print("Error loading ads: adTagUrl data: no se puede decodificar")
                        _video.resumeContentAfterAdLoadFailure()
                        return
                    }
                    request = IMAAdsRequest(
                        adsResponse: adsResponse,
                        adDisplayContainer: adDisplayContainer,
                        contentPlayhead: contentPlayhead,
                        userContext: nil
                    )
                } else {
                    // Create an ad request with our ad tag, display container, and optional user context.
                    request = IMAAdsRequest(
                        adTagUrl: adTagUrl,
                        adDisplayContainer: adDisplayContainer,
                        contentPlayhead: contentPlayhead,
                        userContext: nil
                    )
                }

                // PLAYER-584: tiempo máximo de la petición VAST y de cada wrapper (ms).
                // Sin la prop, el de IMA.
                let vastLoadTimeoutMs = _video.getAdVastLoadTimeoutMs()
                if vastLoadTimeoutMs > 0 {
                    request.vastLoadTimeout = Float(vastLoadTimeoutMs)
                }

                adsLoader.requestAds(with: request)
            } else {
                // PLAYER-591: sin petición no hay decisión de IMA; el contenido no espera.
                _video.handleAdStartEvent(.adsFailed)
            }
        }

        func releaseAds() {
            guard let adsManager else { return }
            // Destroy AdsManager may be delayed for a few milliseconds
            // But what we want is it stopped producing sound immediately
            // Issue found on tvOS 17, or iOS if view detach & STARTED event happen at the same moment
            adsManager.volume = 0
            adsManager.pause()
            adsManager.destroy()
            adsManagerStarted = false
            adDisplayContainer = nil
        }
        
        /// Al desmontar el player: suelta también el loader y el contenedor aunque no haya
        /// llegado a haber anuncio (releaseAds sale antes sin adsManager)
        func teardown() {
            releaseAds()
            adDisplayContainer = nil
            adsLoader?.delegate = nil
            adsLoader = nil
        }

        /// Unregister all friendly obstructions from the ad display container
        /// This helps ensure touch events pass through after ads finish
        func unregisterAllFriendlyObstructions() {
            adDisplayContainer?.unregisterAllFriendlyObstructions()
        }

        // MARK: - Getters

        func getAdsLoader() -> IMAAdsLoader? {
            return adsLoader
        }

        func getAdsManager() -> IMAAdsManager? {
            return adsManager
        }

        // MARK: - IMAAdsLoaderDelegate

        func adsLoader(_: IMAAdsLoader, adsLoadedWith adsLoadedData: IMAAdsLoadedData) {
            guard let _video else { return }
            // Grab the instance of the IMAAdsManager and set yourself as the delegate.
            adsManager = adsLoadedData.adsManager
            adsManager?.delegate = self

            // Create ads rendering settings and tell the SDK to use the in-app browser.
            let adsRenderingSettings = IMAAdsRenderingSettings()
            adsRenderingSettings.linkOpenerDelegate = self
            adsRenderingSettings.linkOpenerPresentingController = _video.reactViewController()
            // Prioritize MP4 format for better compatibility
            adsRenderingSettings.mimeTypes = ["video/mp4"]
            // PLAYER-584: tiempo máximo para cargar el fichero del anuncio (IMA lo pide en
            // segundos). Sin la prop, el de IMA (8 s).
            let mediaLoadTimeoutMs = _video.getAdMediaLoadTimeoutMs()
            if mediaLoadTimeoutMs > 0 {
                adsRenderingSettings.loadVideoTimeout = mediaLoadTimeoutMs / 1000.0
            }

            adsManager.initialize(with: adsRenderingSettings)

            // PLAYER-591: un VMAP sin corte en 0 no va a pausar el contenido: arranca ya, con el
            // manager ya inicializado (IMA pide inicializarlo antes de reproducir el contenido).
            let cuePoints = adsManager.adCuePoints.compactMap { ($0 as? NSNumber)?.doubleValue }
            _video.handleAdStartEvent(.adsLoaded(cuePoints: cuePoints))
        }

        func adsLoader(_: IMAAdsLoader, failedWith adErrorData: IMAAdLoadingErrorData) {
            if adErrorData.adError.message != nil {
                print("Error loading ads: " + adErrorData.adError.message!)
            }

            // PLAYER-585: avisar a JS también del fallo de carga, como Android (su AdErrorListener
            // recibe los errores del loader). Sin esto, la analítica no se enteraba en iOS.
            emitAdError(adErrorData.adError)

            // PLAYER-591: con la espera del pre-roll, arranca si JS no lo tiene en pausa.
            _video?.resumeContentAfterAdLoadFailure()
        }

        // PLAYER-585: código y tipo de IMA como números (el código es el mismo que el `codeNumber`
        // de Android; el tipo, 1 carga y 2 reproducción).
        private func emitAdError(_ error: IMAAdError) {
            guard let _video, _video.onReceiveAdEvent != nil else { return }
            _video.onReceiveAdEvent?([
                "event": "ERROR",
                "data": [
                    "message": error.message ?? "",
                    "code": error.code.rawValue,
                    "type": error.type.rawValue,
                ],
                "target": _video.reactTag!,
            ])
        }

        // MARK: - IMAAdsManagerDelegate

        func adsManager(_ adsManager: IMAAdsManager, didReceive event: IMAAdEvent) {
            guard let _video else { return }
            
            let type = convertEventToString(event: event.type)
            print("[RCTIMAAdsManager] didReceive event: \(type) (raw: \(event.type.rawValue))")

            if event.type == IMAAdEventType.LOADED && _video.shouldSkipAdBreak() {
                discardLoadedAdBreak(adsManager, timeOffset: event.ad?.adPodInfo.timeOffset)
                return
            }
            
            // IMA crea sus reproductores entre la carga y el arranque; al acabar, los deja vivos.
            if [.LOADED, .STARTED, .COMPLETE].contains(event.type) {
                _video.keepAdPlayersOnDevice()
            }

            // Mute ad if the main player is muted
            if _video.isMuted() {
                adsManager.volume = 0
            }
            // Reset the flag when all ads are completed so next ad request works correctly
            if event.type == IMAAdEventType.ALL_ADS_COMPLETED {
                adsManagerStarted = false
            }

            if _video.onReceiveAdEvent != nil {
                var data: [String: Any] = [:]
                if let adData = event.adData {
                    data = adData
                }
                // PLAYER-368: enrich the payload with IMA pod position so the JS
                // analytics pipeline can classify the ad (pre/mid/post-roll). Sin esto
                // el tipo no es derivable y todos los anuncios colapsan a mid-roll
                // (comscore ns_st_ct: va11/va12/va13). Equivalente al fix de Android.
                // podIndex: 0=pre-roll, -1=post-roll, >0=mid-roll. timeOffset (s): 0=pre, <0=post.
                if let pod = event.ad?.adPodInfo {
                    data["podIndex"] = pod.podIndex
                    data["timeOffset"] = pod.timeOffset
                    data["totalAds"] = pod.totalAds
                    data["adPosition"] = pod.adPosition
                }
                // Identidad y duracion (s) del anuncio para la analitica (EITB-1702):
                // sin esto los plugins inventan un id y reportan duracion 0.
                if let ad = event.ad {
                    data["adId"] = ad.adId
                    data["adTitle"] = ad.adTitle
                    data["duration"] = ad.duration
                }
                if data.isEmpty {
                    _video.onReceiveAdEvent?([
                        "event": type,
                        "target": _video.reactTag!,
                    ])
                } else {
                    _video.onReceiveAdEvent?([
                        "event": type,
                        "data": data,
                        "target": _video.reactTag!,
                    ])
                }
            }

            // Play each ad once it has been loaded
            // Only call start() once - the IMA SDK handles subsequent ads in a pod automatically
            // PLAYER-585: after emitting LOADED. IMA can request the content pause inside
            // start(); with LOADED still unsent, the break opened in JS without its pod (size
            // and position). And with PiP the LOADED is emitted too; only start() is skipped.
            if event.type == IMAAdEventType.LOADED && !_pipEnabled() && !adsManagerStarted {
                adsManagerStarted = true
                adsManager.start()
            }

            // PLAYER-591: lo que dice que no va a haber pre-roll suelta la espera del contenido.
            // Un pre-roll la suelta en adsManagerDidRequestContentPause, a veces dentro de start().
            switch event.type {
            case .LOADED:
                _video.handleAdStartEvent(.adLoaded(timeOffset: event.ad?.adPodInfo.timeOffset, willStart: !_pipEnabled()))
            case .LOG:
                _video.handleAdStartEvent(.adLog)
            case .ALL_ADS_COMPLETED:
                _video.handleAdStartEvent(.allAdsCompleted)
            default:
                break
            }
        }

        func adsManager(_: IMAAdsManager, didReceive error: IMAAdError) {
            if error.message != nil {
                print("AdsManager error: " + error.message!)
            }

            guard let _video else { return }

            emitAdError(error)
            _video.keepAdPlayersOnDevice()

            // Restore track criteria in case ContentPause was called before the error
            // (if not, restoreTrackCriteriaAfterAd is a no-op since _saved* are nil)
            _video.restoreTrackCriteriaAfterAd()
            // PLAYER-587: the ad is over. With _adPlaying still true, setPaused(false) resumed the
            // ad instead of the content, and every later seek left the content paused.
            _video.setAdPlaying(false)
            // Fall back to playing content (not an ended one: same as after a post-roll).
            // PLAYER-591: if the content was still waiting for the pre-roll, it starts unless JS paused it.
            if _video.handleAdStartEvent(.adsFailed) == .idle {
                _video.resumeContentAfterAd()
            }
        }

        /// PLAYER-606: descarta el corte que IMA acaba de cargar. No se avisa a JS de su carga, y el
        /// contenido que esperaba al pre-roll arranca.
        private func discardLoadedAdBreak(_ adsManager: IMAAdsManager, timeOffset: TimeInterval?) {
            adsManager.discardAdBreak()
            // Un VMAP necesita start() para que salgan los cortes siguientes si se deja AirPlay.
            // Un VAST suelto solo tiene este anuncio, y start() lo pondría.
            if !_pipEnabled() && !adsManagerStarted && !adsManager.adCuePoints.isEmpty {
                adsManagerStarted = true
                adsManager.start()
            }
            _video?.handleAdStartEvent(.adLoaded(timeOffset: timeOffset, willStart: false))
        }

        func adsManagerDidRequestContentPause(_ adsManager: IMAAdsManager) {
            // PLAYER-606: AirPlay conectado entre la carga del corte y su hora. El contenido no se llega
            // a parar e IMA responde con la reanudación. Un VAST suelto empieza nada más cargar.
            skippingAdBreak = !adsManager.adCuePoints.isEmpty && _video?.shouldSkipAdBreak() == true
            if skippingAdBreak {
                adsManager.discardAdBreak()
                return
            }
            // PLAYER-591: the pre-roll ends the wait; the content stays paused for it.
            _video?.handleAdStartEvent(.contentPauseRequested)
            // Emit CONTENT_PAUSE_REQUESTED BEFORE pausing the content: in client-side IMA
            // this is the only signal that an ad break begins, and the JS analytics
            // pipeline needs it ahead of the content pause it causes (EITB-1702).
            // Mirrors the CONTENT_RESUME_REQUESTED emitted on resume; Android gets it
            // from the SDK as a regular AdEvent.
            if let video = _video, video.onReceiveAdEvent != nil {
                video.onReceiveAdEvent?([
                    "event": "CONTENT_PAUSE_REQUESTED",
                    "target": video.reactTag!,
                ])
            }
            // Save and clear content track criteria before the IMA SDK takes the AVPlayer.
            // This prevents content criteria from being re-applied over the ad's AVPlayerItem
            // via handleTracksChange KVO, which would cause the ad to freeze.
            _video?.saveAndClearTrackCriteriaForAd()
            // Pause the content for the SDK to play ads.
            _video?.pauseContentForAd()
            _video?.setAdPlaying(true)
        }

        func adsManagerDidRequestContentResume(_: IMAAdsManager) {
            // Resume the content since the SDK is done playing ads (at least for now).
            print("[RCTIMAAdsManager] adsManagerDidRequestContentResume called")
            _video?.keepAdPlayersOnDevice()
            if skippingAdBreak {
                skippingAdBreak = false
                _video?.handleAdStartEvent(.contentResumeRequested)
                return
            }
            _video?.setAdPlaying(false)
            // Restore content track criteria so the content AVPlayerItem gets correct tracks.
            _video?.restoreTrackCriteriaAfterAd()
            // PLAYER-587: after a post-roll the content has already ended. Playing it again
            // made NPAW open a third view that kept pinging, and JS got a second end. The
            // event below still goes out, so JS closes the break. resumeContentAfterAd puts
            // back the paused state JS had, without play(), so a later seek or replay plays.
            // PLAYER-591: a resume without a pause, while the content waits for the pre-roll,
            // starts it unless JS paused it.
            if _video?.handleAdStartEvent(.contentResumeRequested) == .idle {
                _video?.resumeContentAfterAd()
            }
            // Unregister friendly obstructions to ensure touch events pass through
            unregisterAllFriendlyObstructions()
            
            // Emit CONTENT_RESUME_REQUESTED event to React Native
            // This is critical for the JS side to know ads have finished
            if let video = _video, video.onReceiveAdEvent != nil {
                video.onReceiveAdEvent?([
                    "event": "CONTENT_RESUME_REQUESTED",
                    "target": video.reactTag!,
                ])
            }
        }

        // Canonical IMA iOS ad progress callback. Fires periodically (~250 ms) while
        // an ad is playing. We synthesize an AD_PROGRESS event with currentTime/duration
        // so the JS analytics pipeline can emit onAdProgress with real ad-clip time.
        // mediaTime and totalTime are NSTimeInterval (seconds).
        func adsManager(_: IMAAdsManager, adDidProgressToTime mediaTime: TimeInterval, totalTime: TimeInterval) {
            guard let _video, _video.onReceiveAdEvent != nil else { return }

            _video.onReceiveAdEvent?([
                "event": "AD_PROGRESS",
                "data": [
                    "currentTime": mediaTime,
                    "duration": totalTime,
                ],
                "target": _video.reactTag!,
            ])
        }

        // MARK: - IMALinkOpenerDelegate

        func linkOpenerDidClose(inAppLink _: NSObject) {
            adsManager?.resume()
        }

        // MARK: - Helpers

        func convertEventToString(event: IMAAdEventType!) -> String {
            var result = "UNKNOWN"

            switch event {
            case .AD_BREAK_READY:
                result = "AD_BREAK_READY"
            case .AD_BREAK_ENDED:
                result = "AD_BREAK_ENDED"
            case .AD_BREAK_STARTED:
                result = "AD_BREAK_STARTED"
            case .AD_PERIOD_ENDED:
                result = "AD_PERIOD_ENDED"
            case .AD_PERIOD_STARTED:
                result = "AD_PERIOD_STARTED"
            case .ALL_ADS_COMPLETED:
                result = "ALL_ADS_COMPLETED"
            case .CLICKED:
                result = "CLICK"
            case .COMPLETE:
                result = "COMPLETED"
            case .CUEPOINTS_CHANGED:
                result = "CUEPOINTS_CHANGED"
            case .FIRST_QUARTILE:
                result = "FIRST_QUARTILE"
            case .LOADED:
                result = "LOADED"
            case .LOG:
                result = "LOG"
            case .MIDPOINT:
                result = "MIDPOINT"
            case .PAUSE:
                result = "PAUSED"
            case .RESUME:
                result = "RESUMED"
            case .SKIPPED:
                result = "SKIPPED"
            case .STARTED:
                result = "STARTED"
            case .STREAM_LOADED:
                result = "STREAM_LOADED"
            case .TAPPED:
                result = "TAPPED"
            case .THIRD_QUARTILE:
                result = "THIRD_QUARTILE"
            default:
                result = "UNKNOWN"
            }

            return result
        }
    }
#endif
