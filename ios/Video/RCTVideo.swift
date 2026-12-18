import AVFoundation
import AVKit
import Foundation
#if RNUSE_GOOGLE_IMA
    import GoogleInteractiveMediaAds
#endif
import React

// MARK: - RCTVideo

class RCTVideo: UIView, RCTVideoPlayerViewControllerDelegate, RCTPlayerObserverHandler, RCTInvalidating {
    private var _player: AVPlayer?
    private var _playerItem: AVPlayerItem?
    private var _source: VideoSource?
    private var _playerLayer: AVPlayerLayer?
    private var _chapters: [Chapter]?

    private var _playerViewController: RCTVideoPlayerViewController?
    private var _videoURL: NSURL?

    /* DRM */
    private var _drm: DRMParams?
    private var _playOffline:Bool = false

    private var _localSourceEncryptionKeyScheme: String?
    
    /* Required to publish events */
    private var _eventDispatcher: RCTEventDispatcher?
    private var _videoLoadStarted = false

    private var _pendingSeek = false
    private var _pendingSeekTime: Float = 0.0
    private var _lastSeekTime: Float = 0.0

    /* For sending videoProgress events */
    private var _controls = false

    /* Keep track of any modifiers, need to be applied after each play */
    private var _audioOutput: String = "speaker"
    private var _volume: Float = 1.0
    private var _rate: Float = 1.0
    private var _maxBitRate: Float?

    private var _automaticallyWaitsToMinimizeStalling = true
    private var _muted = false
    private var _paused = false
    private var _repeat = false
    private var _isPlaying = false
    private var _focusPause = RCTFocusPause()
    private var _allowsExternalPlayback = true
    private var _textTracks: [TextTrack]?
    private var _selectedTextTrackCriteria: SelectedTrackCriteria?
    private var _selectedAudioTrackCriteria: SelectedTrackCriteria?
    private var _playbackStalled = false
    private var _playInBackground = false
    private var _preventsDisplaySleepDuringVideoPlayback = true
    private var _preferredForwardBufferDuration: Float = 0.0
    private var _playWhenInactive = false
    private var _ignoreSilentSwitch: String! = "inherit" // inherit, ignore, obey
    private var _mixWithOthers: String! = "inherit" // inherit, mix, duck
    private var _resizeMode: String! = "cover"
    private var _fullscreen = false
    private var _fullscreenAutorotate = true
    private var _fullscreenOrientation: String! = "all"
    private var _fullscreenPlayerPresented = false
    private var _fullscreenUncontrolPlayerPresented = false // to call events switching full screen mode from player controls
    private var _filterName: String!
    private var _filterEnabled = false
    private var _presentingViewController: UIViewController?
    private var _startPosition: Float64 = -1
    private var _savedStartPositionSeconds: Double = -1
    private var _isRebuildingComposition = false
    private var _showNotificationControls = false
    private var _enterPictureInPictureOnLeave = false
    private var _pictureInPictureActiveRequested = false
    private var _pictureInPictureEnabled = false {
        didSet {
            #if os(iOS)
                if _pictureInPictureEnabled {
                    initPictureinPicture()
                    _playerViewController?.allowsPictureInPicturePlayback = true
                } else {
                    _pip?.deinitPipController()
                    _playerViewController?.allowsPictureInPicturePlayback = false
                }
            #endif
        }
    }

    private var _isBuffering = false {
        didSet {
            onVideoBuffer?(["isBuffering": _isBuffering, "target": reactTag as Any])
        }
    }

    // PLAYER-605: arranque del vídeo en la tele con AirPlay
    private var _externalStart = RCTExternalStart()

    /* IMA Ads */
    private var _adTagUrl: String?
    private var _adLanguage: String?
    // PLAYER-584: tiempos de IMA en ms; 0 = el de IMA
    private var _adVastLoadTimeoutMs: Double = 0
    private var _adMediaLoadTimeoutMs: Double = 0
    private var _skipAdsOnExternalPlayback = false
    private var _controlsAdBreaks = false
    private var _hidesAdLabel = false
    #if RNUSE_GOOGLE_IMA
        private var _imaAdsManager: RCTIMAAdsManager!
        /* Playhead used by the SDK to track content video progress and insert mid-rolls. */
        private var _contentPlayhead: IMAAVPlayerContentPlayhead?
        /// EITB-2119: la posición que lee IMA cuando JS decide los cortes.
        private var _adPlayhead: RCTAdContentPlayhead?
    #endif
    private var _didRequestAds = false
    private var _adPlaying = false
    // PLAYER-587: the content reached its end (without repeat). After a post-roll, IMA asks
    // to resume the content; playing an ended item again made NPAW open a third view.
    // Cleared by a new source and by a seek.
    private var _contentReachedEnd = false
    // PLAYER-587: _paused as JS left it before IMA paused the content for an ad. IMA's pause
    // sets _paused to true; when the content is not resumed (post-roll after the end), it is
    // put back without play(), or a later seek/replay stayed paused while JS thought it played.
    private var _pausedBeforeAd: Bool?
    // PLAYER-591: con IMA (VOD y directo), el contenido espera a que IMA decida el pre-roll (ver
    // RCTAdStartGate). Mientras tanto, el play de JS se guarda en _paused sin llegar a AVPlayer.
    private var _adStartGate = RCTAdStartGate()
    // EITB-2168/2169/2170: mientras espera a IMA, el contenido no se ve (ver RCTAdContentCurtain).
    // AVPlayerLayer pinta el primer fotograma con el player parado: sin esto asomaba antes del
    // pre-roll. Solo con AVPlayerLayer (sin controles nativos); el anuncio va en la vista de IMA.
    private var _adContentCurtain = RCTAdContentCurtain()
    // PLAYER-591: con posición de inicio (reanudar), los anuncios se piden al acabar ese seek, con
    // el contenido ya en su sitio, como antes: IMA decide qué corte toca.
    private var _requestAdsAfterInitialSeek = false
    private var _adStartTimeout: DispatchWorkItem?
    private var _savedAudioTrackCriteria: SelectedTrackCriteria?
    private var _savedTextTrackCriteria: SelectedTrackCriteria?

    private var _resouceLoaderDelegate: RCTResourceLoaderDelegate?
    private var _playerObserver: RCTPlayerObserver = .init()

    #if USE_VIDEO_CACHING
        private let _videoCache: RCTVideoCachingHandler = .init()
    #endif

    #if os(iOS)
        private var _pip: RCTPictureInPicture?
    #endif

    // Events
    @objc var onVideoLoadStart: RCTDirectEventBlock?
    @objc var onVideoLoad: RCTDirectEventBlock?
    @objc var onVideoBuffer: RCTDirectEventBlock?
    @objc var onVideoError: RCTDirectEventBlock?
    @objc var onVideoProgress: RCTDirectEventBlock?
    @objc var onVideoBandwidthUpdate: RCTDirectEventBlock?
    @objc var onVideoPlaybackMetrics: RCTDirectEventBlock?
    @objc var onVideoSeek: RCTDirectEventBlock?
    @objc var onVideoEnd: RCTDirectEventBlock?
    @objc var onTimedMetadata: RCTDirectEventBlock?
    @objc var onVideoAudioBecomingNoisy: RCTDirectEventBlock?
    @objc var onVideoFullscreenPlayerWillPresent: RCTDirectEventBlock?
    @objc var onVideoFullscreenPlayerDidPresent: RCTDirectEventBlock?
    @objc var onVideoFullscreenPlayerWillDismiss: RCTDirectEventBlock?
    @objc var onVideoFullscreenPlayerDidDismiss: RCTDirectEventBlock?
    @objc var onReadyForDisplay: RCTDirectEventBlock?
    @objc var onPlaybackStalled: RCTDirectEventBlock?
    @objc var onPlaybackResume: RCTDirectEventBlock?
    @objc var onPlaybackRateChange: RCTDirectEventBlock?
    @objc var onVolumeChange: RCTDirectEventBlock?
    @objc var onVideoPlaybackStateChanged: RCTDirectEventBlock?
    @objc var onVideoExternalPlaybackChange: RCTDirectEventBlock?
    @objc var onPictureInPictureStatusChanged: RCTDirectEventBlock?
    @objc var onRestoreUserInterfaceForPictureInPictureStop: RCTDirectEventBlock?
    @objc var onReceiveAdEvent: RCTDirectEventBlock?
    @objc var onTextTracks: RCTDirectEventBlock?
    @objc var onAudioTracks: RCTDirectEventBlock?
    @objc var onTextTrackDataChanged: RCTDirectEventBlock?

    @objc
    func _onPictureInPictureEnter() {
        // PLAYER-591: con PiP no hay anuncio de IMA; el contenido no espera más.
        handleAdStartEvent(.pictureInPicture)
        onPictureInPictureStatusChanged?(["isActive": NSNumber(value: true)])
    }

    @objc
    func _onPictureInPictureExit() {
        onPictureInPictureStatusChanged?(["isActive": NSNumber(value: false)])
    }

    func handlePictureInPictureEnter() {
        handleAdStartEvent(.pictureInPicture)
        onPictureInPictureStatusChanged?(["isActive": NSNumber(value: true)])
    }

    func handlePictureInPictureExit() {
        onPictureInPictureStatusChanged?(["isActive": NSNumber(value: false)])
    }

    func handleRestoreUserInterfaceForPictureInPictureStop() {
        onRestoreUserInterfaceForPictureInPictureStop?([:])
    }

    func isPipEnabled() -> Bool {
        return _pictureInPictureEnabled
    }

    func initPictureinPicture() {
        #if os(iOS)
            _pip = RCTPictureInPicture({ [weak self] in
                self?._onPictureInPictureEnter()
            }, { [weak self] in
                self?._onPictureInPictureExit()
            }, { [weak self] in
                self?.onRestoreUserInterfaceForPictureInPictureStop?([:])
            })

            if _playerLayer != nil && !_controls {
                _pip?.setupPipController(_playerLayer)
            }
        #else
            DebugLog("Picture in Picture is not supported on this platform")
        #endif
    }

    init(eventDispatcher: RCTEventDispatcher!) {
        super.init(frame: CGRect(x: 0, y: 0, width: 100, height: 100))
        #if RNUSE_GOOGLE_IMA
            _imaAdsManager = RCTIMAAdsManager(video: self, pipEnabled: { [weak self] in self?.isPipEnabled() ?? false })
        #endif

        _eventDispatcher = eventDispatcher

        #if os(iOS)
            if _pictureInPictureEnabled {
                initPictureinPicture()
                _playerViewController?.allowsPictureInPicturePlayback = true
            } else {
                _playerViewController?.allowsPictureInPicturePlayback = false
            }
        #endif

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(applicationWillResignActive(notification:)),
            name: UIApplication.willResignActiveNotification,
            object: nil
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(applicationDidBecomeActive(notification:)),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(applicationDidEnterBackground(notification:)),
            name: UIApplication.didEnterBackgroundNotification,
            object: nil
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(applicationWillEnterForeground(notification:)),
            name: UIApplication.willEnterForegroundNotification,
            object: nil
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(audioRouteChanged(notification:)),
            name: AVAudioSession.routeChangeNotification,
            object: nil
        )
        _playerObserver._handlers = self
        #if USE_VIDEO_CACHING
            _videoCache.playerItemPrepareText = playerItemPrepareText
        #endif
    }

    required init?(coder aDecoder: NSCoder) {
        super.init(coder: aDecoder)
        #if RNUSE_GOOGLE_IMA
            _imaAdsManager = RCTIMAAdsManager(video: self, pipEnabled: { [weak self] in self?.isPipEnabled() ?? false })
        #endif
    }

    deinit {
        // Stop player and release resources
        _player?.pause()
        _player = nil
        
        #if RNUSE_GOOGLE_IMA
            _imaAdsManager?.releaseAds()
        #endif
        
        NotificationCenter.default.removeObserver(self)
        self.removePlayerLayer()
        _playerObserver.clearPlayer()

        #if os(iOS)
            _pip = nil
        #endif
    }

    // MARK: - App lifecycle handlers

    @objc
    func applicationWillResignActive(notification _: NSNotification!) {
        let isExternalPlaybackActive = _player?.isExternalPlaybackActive ?? false
        let keepsPlaying = _playInBackground || _playWhenInactive || isExternalPlaybackActive || isPipSetup()
        guard _focusPause.focusLost(isPlaying: _isPlaying, keepsPlaying: keepsPlaying) else { return }

        #if RNUSE_GOOGLE_IMA
        // Pausar el IMA SDK si hay un anuncio reproduciéndose
        if _adPlaying {
            _imaAdsManager.getAdsManager()?.pause()
        }
        #endif

        _player?.pause()
        _player?.rate = 0.0
    }

    @objc
    func applicationDidBecomeActive(notification _: NSNotification!) {
        // PLAYER-618: se quita la pausa que pusimos nosotros. No se mira si el vídeo va ahora por AirPlay:
        // la tele se puede elegir en el propio centro de control, y ahí también tiene que seguir.
        let isPausedByJS = RCTFocusPause.isPausedByJS(paused: _paused, isAdPlaying: _adPlaying, pausedBeforeAd: _pausedBeforeAd)
        let shouldResume = _focusPause.focusRecovered(isPausedByJS: isPausedByJS)

        #if RNUSE_GOOGLE_IMA
        // IMA pausa el anuncio al perder el foco (captura de pantalla, centro de control, avisos
        // del sistema). Durante el anuncio el contenido está parado (_isPlaying false), así que
        // esto tiene que ir antes de la guarda de abajo o el anuncio se queda congelado.
        if _adPlaying && !isPausedByJS && !isPipSetup() {
            _imaAdsManager.getAdsManager()?.resume()
            return // No resumir el player principal durante ads
        }
        #endif

        // setPaused y no play(): respeta la espera del pre-roll (PLAYER-591) y la velocidad.
        if shouldResume {
            setPaused(false)
        }
    }

    @objc
    func applicationDidEnterBackground(notification _: NSNotification!) {
        // With PiP set up, detaching the player from the layer would tear down the
        // PiP window (system-initiated or already active) — keep everything attached.
        if isPipSetup() { return }

        let isExternalPlaybackActive = _player?.isExternalPlaybackActive ?? false

        // Si playInBackground está activo, mantener el audio del anuncio
        if _playInBackground {
            // Solo desconectar el video layer, mantener el audio
            if !isExternalPlaybackActive {
                _playerLayer?.player = nil
                _playerViewController?.player = nil
            }
            return
        }
        
        if isExternalPlaybackActive { return }
        
        // Needed to play sound in background. See https://developer.apple.com/library/ios/qa/qa1668/_index.html
        _playerLayer?.player = nil
        _playerViewController?.player = nil
    }

    @objc
    func applicationWillEnterForeground(notification _: NSNotification!) {
        self.applyModifiers()
        _playerLayer?.player = _player
        _playerViewController?.player = _player
        
        #if RNUSE_GOOGLE_IMA
        // Si había un anuncio, el IMA SDK necesita reconectar su display container
        if _adPlaying {
            // El IMA SDK debería reconectar automáticamente, pero verificar el estado
            _imaAdsManager.getAdsManager()?.resume()
        }
        #endif
    }

    // MARK: - Audio events

    @objc
    func audioRouteChanged(notification: NSNotification!) {
        // La tele que se conecta tras un anuncio, o con uno ya cargado. Esta notificación puede
        // llegar fuera del hilo principal.
        DispatchQueue.main.async { [weak self] in self?.keepAdPlayersOnDevice() }

        if let userInfo = notification.userInfo {
            let reason: AVAudioSession.RouteChangeReason! = userInfo[AVAudioSessionRouteChangeReasonKey] as? AVAudioSession.RouteChangeReason
            //            let previousRoute:NSNumber! = userInfo[AVAudioSessionRouteChangePreviousRouteKey] as? NSNumber
            if reason == .oldDeviceUnavailable, let onVideoAudioBecomingNoisy {
                onVideoAudioBecomingNoisy(["target": reactTag as Any])
            }
        }
    }

    // MARK: - Progress

    func sendProgressUpdate(didEnd: Bool = false) {
        #if !RNUSE_GOOGLE_IMA
            // If we dont use Ads and onVideoProgress is not defined we dont need to run this code
            guard onVideoProgress != nil else { return }
        #endif

        if let video = _player?.currentItem,
           video == nil || video.status != AVPlayerItem.Status.readyToPlay {
            return
        }

        let playerDuration: CMTime = RCTVideoUtils.playerItemDuration(_player)
        if CMTIME_IS_INVALID(playerDuration) {
            return
        }

        var currentTime = _player?.currentTime()
        if currentTime != nil && _source?.cropStart != nil {
            currentTime = CMTimeSubtract(currentTime!, CMTimeMake(value: _source?.cropStart ?? 0, timescale: 1000))
        }
        let currentPlaybackTime = _player?.currentItem?.currentDate()
        let duration = CMTimeGetSeconds(playerDuration)
        var currentTimeSecs = CMTimeGetSeconds(currentTime ?? .zero)

        if currentTimeSecs > duration || didEnd {
            currentTimeSecs = duration
        }

        if currentTimeSecs >= 0 {
            #if RNUSE_GOOGLE_IMA
                // PLAYER-591: con la espera del pre-roll, los anuncios se piden al querer arrancar
                // (waitForAdStartDecision); esto queda como respaldo.
                if !_didRequestAds && currentTimeSecs >= 0.0001 && _adTagUrl != nil && !_adStartGate.isHolding {
                    requestAdsIfNeeded()
                }
            #endif
            // PLAYER-588: en un directo, referido al inicio de la ventana buscable (como ExoPlayer).
            let windowStart = liveWindowStart(_player?.currentItem)
            let playableDuration = RCTVideoUtils.calculatePlayableDuration(_player, withSource: _source)
            onVideoProgress?([
                "currentTime": RCTLiveTimeBase.toWindowTime(currentTimeSecs, windowStart: windowStart),
                "playableDuration": windowStart > 0
                    ? NSNumber(value: RCTLiveTimeBase.toWindowTime(playableDuration.doubleValue, windowStart: windowStart))
                    : playableDuration,
                "atValue": currentTime?.value ?? .zero,
                "currentPlaybackTime": NSNumber(value: Double(currentPlaybackTime?.timeIntervalSince1970 ?? 0 * 1000)).int64Value,
                "target": reactTag,
                "seekableDuration": RCTVideoUtils.calculateSeekableDuration(_player),
            ])
        }
    }

    /// PLAYER-588: inicio de la ventana buscable en la línea de tiempo del item si es un directo,
    /// 0 si no lo es. El tiempo que va y viene de JS se cuenta desde ahí, como en ExoPlayer.
    func liveWindowStart(_ item: AVPlayerItem?) -> Double {
        guard let item, item.status == .readyToPlay else { return 0 }
        return RCTLiveTimeBase.windowStart(
            itemDuration: item.duration,
            seekableRange: item.seekableTimeRanges.first?.timeRangeValue
        )
    }

    var isSetSourceOngoing = false
    var nextSource: NSDictionary?

    func applyNextSource() {
        if self.nextSource != nil {
            DebugLog("apply next source")
            self.isSetSourceOngoing = false
            let nextSrc = self.nextSource
            self.nextSource = nil
            self.setSrc(nextSrc)
        }
    }

    // MARK: - Player and source

    func preparePlayerItem() async throws -> AVPlayerItem {
        guard let source = _source else {
            DebugLog("The source does not exist")
            isSetSourceOngoing = false
            applyNextSource()
            throw VideoError.sourceNotFound
        }

        // Perform on next run loop, otherwise onVideoLoadStart is nil
        onVideoLoadStart?([
            "src": [
                "uri": source.uri as Any,
                "type": source.type as Any,
                "isNetwork": source.isNetwork,
            ],
            "drm": _drm?.json ?? NSNull(),
            "target": reactTag,
        ])

        if let uri = source.uri, uri.starts(with: "ph://") {
            let photoAsset = await RCTVideoUtils.preparePHAsset(uri: uri)
            return await playerItemPrepareText(asset: photoAsset, assetOptions: nil, uri: uri)
        }

        guard let assetResult = RCTVideoUtils.prepareAsset(source: source),
            let asset = assetResult.asset,
            let assetOptions = assetResult.assetOptions else {
            DebugLog("Could not find video URL in source '\(source)'")
            isSetSourceOngoing = false
            applyNextSource()
            throw VideoError.invalidAsset
        }

        if let startPosition = source.startPosition {
            _startPosition = startPosition / 1000
            _savedStartPositionSeconds = startPosition / 1000
        } else {
            _savedStartPositionSeconds = -1
        }

        #if USE_VIDEO_CACHING
        if _videoCache.shouldCache(source: source, textTracks: _textTracks) {
            return try await _videoCache.playerItemForSourceUsingCache(uri: source.uri, assetOptions: assetOptions)
        }
        #endif

        // PLAYER-352 (Phase 3): online FairPlay streaming DRM is owned by the @overon DRM module
        // (AVContentKeySession). RNV no longer has its own resource-loader FairPlay. Route the
        // streaming asset to the module (covers the catalogue path and the offline→online fallback).
        if let drm = _drm, drm.type == "fairplay" {
            let routed = OveronDrmPlaybackBridge.routeOnlinePlayback(asset: asset, drm: drm)
            ckmDebugLog("[RCTVideo] online FairPlay routed to @overon DRM module ok=\(routed) offline=\(_playOffline)")
        }
        // The resource-loader delegate is kept ONLY for the non-DRM local-source-encryption-key scheme.
        if _localSourceEncryptionKeyScheme != nil {
            _resouceLoaderDelegate = RCTResourceLoaderDelegate(
                asset: asset,
                localSourceEncryptionKeyScheme: _localSourceEncryptionKeyScheme,
                onVideoError: onVideoError,
                reactTag: reactTag
            )
        }

        // OFFLINE PLAYBACK: Try to find downloaded asset
        if _playOffline == true {
            ckmDebugLog("[RCTVideo] OFFLINE block: id=\(String(describing: source.id)) title=\(String(describing: source.title)) uri=\(source.uri ?? "<nil>") hasDRM=\(_drm != nil)")
            RCTLog("[OFFLINE][RCTVideo] playOffline=true id=\(String(describing: source.id)) title=\(String(describing: source.title)) hasDRM=\(_drm != nil)")

            // Method 3 (PLAYER-361/370): @overon downloads-module asset. Method 1/2 only know RNV's own
            // (inline) download systems, so a module-driven offline download is invisible to them and we
            // fall back to online — which stalls offline. The module persists its .movpkg location in
            // UserDefaults (com.downloads.assetBookmarks — security-scoped, robust across container path
            // changes — then com.downloads.assetPaths). Resolve it here and wire the offline asset to the
            // FairPlay content-key session exactly like Method 2 (downloadRequestedByUser=true forces the
            // persistable path, where handlePersistableContentKeyRequest's readModuleOfflineContentKey
            // bridge satisfies the request from FairPlayKeys/<id>.key).
            if let contentId = source.id {
                var moduleAssetURL: URL?
                let defaults = UserDefaults.standard
                // Primary store: the module records the .movpkg path in each download's `assetPath`
                // inside com.downloads.activeStates (the flat assetPaths dict is often empty). iOS
                // prepends "/.nofollow" to AVAggregate asset locations — strip it, mirroring the
                // module's own AssetStore resolution.
                let statesRaw = defaults.array(forKey: "com.downloads.activeStates")
                ckmDebugLog("[RCTVideo] Method3 activeStates rawCount=\(statesRaw?.count ?? -1) castOK=\((statesRaw as? [[String: Any]]) != nil) for id=\(contentId)")
                if let states = statesRaw as? [[String: Any]] {
                    for state in states where (state["id"] as? String) == contentId {
                        let rawPath = state["assetPath"] as? String
                        ckmDebugLog("[RCTVideo] Method3 entry FOUND id=\(contentId) state=\(state["state"] as? String ?? "?") assetPath=\(rawPath ?? "<nil>")")
                        if let rawPath = rawPath {
                            if FileManager.default.fileExists(atPath: rawPath) {
                                moduleAssetURL = URL(fileURLWithPath: rawPath)
                            } else if rawPath.hasPrefix("/.nofollow") {
                                let cleanPath = String(rawPath.dropFirst("/.nofollow".count))
                                let exists = FileManager.default.fileExists(atPath: cleanPath)
                                ckmDebugLog("[RCTVideo] Method3 cleanPath exists=\(exists) path=\(cleanPath)")
                                if exists { moduleAssetURL = URL(fileURLWithPath: cleanPath) }
                            } else {
                                ckmDebugLog("[RCTVideo] Method3 rawPath does not exist and no /.nofollow prefix")
                            }
                        }
                        break
                    }
                }
                // Fallback A: security-scoped bookmark (robust across container path changes).
                if moduleAssetURL == nil,
                   let bookmarks = defaults.dictionary(forKey: "com.downloads.assetBookmarks") as? [String: Data],
                   let data = bookmarks[contentId] {
                    var stale = false
                    if let url = try? URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale),
                       FileManager.default.fileExists(atPath: url.path) {
                        moduleAssetURL = url
                    }
                }
                // Fallback B: the flat assetPaths dict.
                if moduleAssetURL == nil,
                   let paths = defaults.dictionary(forKey: "com.downloads.assetPaths") as? [String: String],
                   let path = paths[contentId], FileManager.default.fileExists(atPath: path) {
                    moduleAssetURL = URL(fileURLWithPath: path)
                }
                // Fallback C (robust): the stored absolute assetPath embeds a container UUID and a
                // UserManagedAssets directory name that can go stale across reinstalls (the .key and
                // metadata migrate to the new container, but the absolute .movpkg path does not).
                // Search the CURRENT container's UserManagedAssets for <contentId>_*.movpkg.
                if moduleAssetURL == nil {
                    let libraryURL = URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library")
                    if let umaDirs = try? FileManager.default.contentsOfDirectory(at: libraryURL, includingPropertiesForKeys: nil) {
                        let umaNames = umaDirs.map { $0.lastPathComponent }.filter { $0.hasPrefix("com.apple.UserManagedAssets") }
                        ckmDebugLog("[RCTVideo] Method3 search: container=\(NSHomeDirectory()) UMA dirs=\(umaNames)")
                        for dir in umaDirs where dir.lastPathComponent.hasPrefix("com.apple.UserManagedAssets") {
                            if let items = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) {
                                for item in items where item.lastPathComponent.hasPrefix("\(contentId)_") && item.pathExtension == "movpkg" {
                                    moduleAssetURL = item
                                    ckmDebugLog("[RCTVideo] Method3 search FOUND \(item.path)")
                                }
                            }
                        }
                    }
                }
                if let moduleAssetURL = moduleAssetURL {
                    ckmDebugLog("[RCTVideo] Method3 (@overon module) FOUND assetURL=\(moduleAssetURL.path) for id=\(contentId) drm=\(_drm != nil)")
                    let offlineAsset = AVURLAsset(url: moduleAssetURL)
                    if _drm != nil {
                        // PLAYER-352 (Phase 2): route offline FairPlay playback through the @overon DRM
                        // module's AVContentKeySession — the module serves the persisted
                        // FairPlayKeys/<contentId>.key. RNV no longer owns a ContentKeyManager.
                        let routed = OveronDrmPlaybackBridge.routeOfflinePlayback(asset: offlineAsset, contentId: contentId)
                        ckmDebugLog("[RCTVideo] Method3 routed offline FairPlay to @overon DRM module assetName=\(contentId) ok=\(routed)")
                    }
                    return AVPlayerItem(asset: offlineAsset)
                }
            }

            ckmDebugLog("[RCTVideo] ALL methods FAILED → falling back to ONLINE (will stall offline). id=\(String(describing: source.id)) title=\(String(describing: source.title)) uri=\(source.uri ?? "<nil>")")
            RCTLog("[OFFLINE] No offline asset found, falling back to online playback")
        }

        return await playerItemPrepareText(asset: asset, assetOptions: assetOptions, uri: source.uri ?? "")
    }

    enum VideoError: Error {
        case sourceNotFound
        case invalidAsset
    }

    func setupPlayer(playerItem: AVPlayerItem) async throws {
        if !isSetSourceOngoing {
            DebugLog("setSrc has been canceled last step")
            return
        }
        
        _player?.pause()
        #if RNUSE_GOOGLE_IMA
            // PLAYER-591: con anuncios por pedir, el contenido no arranca hasta que IMA decida.
            _adStartGate.arm(adsPending: _adTagUrl != nil && !_didRequestAds)
            _adContentCurtain.arm(holding: _adStartGate.isHolding)
            applyAdContentCurtain()
        #endif
        _playerItem = playerItem
        _playerObserver.needsLegibleOutputDelegate = onTextTrackDataChanged != nil
        _playerObserver.playerItem = _playerItem
        setPreferredForwardBufferDuration(_preferredForwardBufferDuration)
        setPlaybackRange(playerItem, withCropStart: _source?.cropStart, withCropEnd: _source?.cropEnd)
        setFilter(_filterName)
        if let maxBitRate = _maxBitRate {
            _playerItem?.preferredPeakBitRate = Double(maxBitRate)
        }

        if _player == nil {
            _player = AVPlayer()
            _player!.replaceCurrentItem(with: playerItem)

            // Now Playing / lock-screen is owned by the player-now-playing module
            // (driven by the useNowPlaying JS hook on iOS). See PLAYER-210.
        } else {
            _player?.replaceCurrentItem(with: playerItem)

            // Now Playing metadata is pushed by the useNowPlaying JS hook (PLAYER-210).
        }

        _playerObserver.player = _player
        applyModifiers()
        _player?.actionAtItemEnd = .none

        if #available(iOS 10.0, *) {
            setAutomaticallyWaitsToMinimizeStalling(_automaticallyWaitsToMinimizeStalling)
        }

        #if RNUSE_GOOGLE_IMA
            if _adTagUrl != nil {
                // Set up your content playhead and contentComplete callback.
                _contentPlayhead = IMAAVPlayerContentPlayhead(avPlayer: _player!)
                _adPlayhead?.stop()
                _adPlayhead = _controlsAdBreaks ? RCTAdContentPlayhead(avPlayer: _player!) : nil

                _imaAdsManager.setUpAdsLoader()
            }
        #endif
        isSetSourceOngoing = false
        applyNextSource()
    }

    @objc
    func setSrc(_ source: NSDictionary!) {
        _contentReachedEnd = false
        _externalStart.reset()
        // PLAYER-587: a new source does not inherit the ad state of the old one (changing the
        // source in the middle of an ad left _adPlaying set and the new source did not start).
        _adPlaying = false
        _pausedBeforeAd = nil
        // PLAYER-591: tampoco hereda la espera del pre-roll.
        _adStartGate.reset()
        _adContentCurtain.reset()
        applyAdContentCurtain()
        cancelAdStartTimeout()
        _requestAdsAfterInitialSeek = false
        if self.isSetSourceOngoing || self.nextSource != nil {
            DebugLog("setSrc buffer request")
            self._player?.replaceCurrentItem(with: nil)
            nextSource = source
            return
        }
        self.isSetSourceOngoing = true

        let initializeSource = {
            self._source = VideoSource(source)
            if self._source?.uri == nil || self._source?.uri == "" {
                self._player?.replaceCurrentItem(with: nil)
                self.isSetSourceOngoing = false
                self.applyNextSource()

                DebugLog("setSrc Stopping playback")
                return
            }
            // EITB-1966: este bloque corre en una cola global; quitar la capa fuera del hilo
            // principal abre una transacción de Core Animation que, al confirmarse, maqueta
            // vistas desde ese hilo (excepción del motor de layout en iOS 26). Se hace en el
            // principal y de forma síncrona para no cambiar el orden. Sin riesgo de bloqueo:
            // el hilo principal nunca espera a esta cola.
            if Thread.isMainThread {
                self.removePlayerLayer()
            } else {
                DispatchQueue.main.sync {
                    self.removePlayerLayer()
                }
            }
            self._playerObserver.player = nil
            self._resouceLoaderDelegate = nil
            self._playerObserver.playerItem = nil

            // perform on next run loop, otherwise other passed react-props may not be set
            RCTVideoUtils.delay { [weak self] in
                do {
                    guard let self else { throw NSError(domain: "", code: 0, userInfo: nil) }

                    let playerItem = try await self.preparePlayerItem()
                    try await setupPlayer(playerItem: playerItem)
                } catch {
                    DebugLog("An error occurred: \(error.localizedDescription)")

                    if let self {
                        self.onVideoError?(["error": error.localizedDescription])
                        self.isSetSourceOngoing = false
                        self.applyNextSource()
                    }
                }
            }

            self._videoLoadStarted = true
            self.applyNextSource()
        }

        DispatchQueue.global(qos: .default).async(execute: initializeSource)
    }

    @objc
    func setDrm(_ drm: NSDictionary) {
        _drm = DRMParams(drm)
    }
    
    /*
      Begin Modification
      DANI: Offline
     */

    @objc
    func setPlayOffline(_ playOffline:Bool) {
        _playOffline = playOffline
    }

    /*
      End
     */

    @objc
    func setLocalSourceEncryptionKeyScheme(_ keyScheme: String) {
        _localSourceEncryptionKeyScheme = keyScheme
    }

    func playerItemPrepareText(asset: AVAsset!, assetOptions: NSDictionary?, uri: String) async -> AVPlayerItem {
        if (self._textTracks == nil) || self._textTracks?.isEmpty == true || (uri.hasSuffix(".m3u8")) {
            return await self.playerItemPropegateMetadata(AVPlayerItem(asset: asset))
        }

        // AVPlayer can't airplay AVMutableCompositions
        self._allowsExternalPlayback = false
        let mixComposition = await RCTVideoUtils.generateMixComposition(asset)
        let validTextTracks = await RCTVideoUtils.getValidTextTracks(
            asset: asset,
            assetOptions: assetOptions,
            mixComposition: mixComposition,
            textTracks: self._textTracks
        )

        if validTextTracks.count != self._textTracks?.count {
            self.setTextTracks(validTextTracks)
        }

        return await self.playerItemPropegateMetadata(AVPlayerItem(asset: mixComposition))
    }

    func playerItemPropegateMetadata(_ playerItem: AVPlayerItem!) async -> AVPlayerItem {
        var mapping: [AVMetadataIdentifier: Any] = [:]

        if let title = _source?.customMetadata?.title {
            mapping[.commonIdentifierTitle] = title
        }

        if let artist = _source?.customMetadata?.artist {
            mapping[.commonIdentifierArtist] = artist
        }

        if let subtitle = _source?.customMetadata?.subtitle {
            mapping[.iTunesMetadataTrackSubTitle] = subtitle
        }

        if let description = _source?.customMetadata?.description {
            mapping[.commonIdentifierDescription] = description
        }

        if #available(iOS 12.2, *), !mapping.isEmpty {
            playerItem.externalMetadata = RCTVideoUtils.createMetadataItems(for: mapping)
        }

        // CXF-1529: el artwork ya no frena el arranque. Antes se esperaba aquí a descargar la imagen
        // y recodificarla a PNG, y AVPlayer no pedía el manifiesto hasta que acababa. Ahora el item
        // sale ya y la imagen se añade a sus metadatos cuando llega; si para entonces el item ya no
        // existe, se descarta. La pantalla de bloqueo no depende de esto (player-now-playing).
        if let imageUri = _source?.customMetadata?.imageUri, !imageUri.isEmpty {
            Task.detached(priority: .utility) { [weak playerItem] in
                guard let imageData = await RCTVideoUtils.createImageMetadataItem(imageUri: imageUri),
                      let item = playerItem else { return }
                let artwork = RCTVideoUtils.createMetadataItems(for: [.commonIdentifierArtwork: imageData])
                DispatchQueue.main.async {
                    if #available(iOS 12.2, *) {
                        item.externalMetadata += artwork
                    }
                }
            }
        }

        #if os(tvOS)
            if let chapters = _chapters {
                playerItem.navigationMarkerGroups = RCTVideoTVUtils.makeNavigationMarkerGroups(chapters)
            }
        #endif

        return playerItem
    }

    // MARK: - Prop setters

    @objc
    func setResizeMode(_ mode: String) {
        var resizeMode: AVLayerVideoGravity = .resizeAspect

        switch mode {
        case "contain":
            resizeMode = .resizeAspect
        case "none":
            resizeMode = .resizeAspect
        case "cover":
            resizeMode = .resizeAspectFill
        case "stretch":
            resizeMode = .resize
        default:
            resizeMode = .resizeAspect
        }

        if _controls {
            _playerViewController?.videoGravity = resizeMode
        } else {
            _playerLayer?.videoGravity = resizeMode
        }

        _resizeMode = mode
    }

    @objc
    func setPlayInBackground(_ playInBackground: Bool) {
        _playInBackground = playInBackground
    }

    @objc
    func setPreventsDisplaySleepDuringVideoPlayback(_ preventsDisplaySleepDuringVideoPlayback: Bool) {
        _preventsDisplaySleepDuringVideoPlayback = preventsDisplaySleepDuringVideoPlayback
        self.applyModifiers()
    }

    @objc
    func setAllowsExternalPlayback(_ allowsExternalPlayback: Bool) {
        _allowsExternalPlayback = allowsExternalPlayback
        #if !os(visionOS)
            _player?.allowsExternalPlayback = _allowsExternalPlayback
        #endif
    }

    @objc
    func setPlayWhenInactive(_ playWhenInactive: Bool) {
        _playWhenInactive = playWhenInactive
    }

    @objc
    func setPictureInPicture(_ pictureInPicture: Bool) {
        #if os(iOS)
            _pictureInPictureActiveRequested = pictureInPicture
            if pictureInPicture {
                configurePictureInPictureAudioSession()
                if !_pictureInPictureEnabled {
                    _pictureInPictureEnabled = true
                }
            } else if !_enterPictureInPictureOnLeave, _pictureInPictureEnabled {
                _pictureInPictureEnabled = false
            }
            _pip?.setPictureInPicture(pictureInPicture)
        #endif
    }

    @objc
    func setEnterPictureInPictureOnLeave(_ enterOnLeave: Bool) {
        #if os(iOS)
            if _enterPictureInPictureOnLeave == enterOnLeave { return }
            _enterPictureInPictureOnLeave = enterOnLeave
            if enterOnLeave {
                configurePictureInPictureAudioSession()
                if !_pictureInPictureEnabled {
                    _pictureInPictureEnabled = true
                }
            } else if !_pictureInPictureActiveRequested, _pictureInPictureEnabled {
                _pictureInPictureEnabled = false
            }
            _pip?.setCanStartPictureInPictureAutomaticallyFromInline(enterOnLeave)
        #endif
    }

    #if os(iOS)
        private func configurePictureInPictureAudioSession() {
            let audioSession = AVAudioSession.sharedInstance()
            do {
                try audioSession.setCategory(.playback)
                try audioSession.setActive(true, options: [])
            } catch {}
        }
    #endif

    // PiP keeps rendering through the AVPlayerLayer while the app is backgrounded,
    // so the lifecycle handlers must not pause the player nor detach the layer.
    private func isPipSetup() -> Bool {
        #if os(iOS)
            return _pip?.isSetup ?? false
        #else
            return false
        #endif
    }

    @objc
    func setRestoreUserInterfaceForPIPStopCompletionHandler(_ restore: Bool) {
        #if os(iOS)
            if _pip != nil {
                _pip?.setRestoreUserInterfaceForPIPStopCompletionHandler(restore)
            } else {
                _playerObserver.setRestoreUserInterfaceForPIPStopCompletionHandler(restore)
            }
        #endif
    }

    @objc
    func setIgnoreSilentSwitch(_ ignoreSilentSwitch: String?) {
        _ignoreSilentSwitch = ignoreSilentSwitch
        RCTPlayerOperations.configureAudio(ignoreSilentSwitch: _ignoreSilentSwitch, mixWithOthers: _mixWithOthers, audioOutput: _audioOutput)
        applyModifiers()
    }

    @objc
    func setMixWithOthers(_ mixWithOthers: String?) {
        _mixWithOthers = mixWithOthers
        applyModifiers()
    }

    @objc
    func setPaused(_ paused: Bool) {
        if paused {
            if _adPlaying {
                #if RNUSE_GOOGLE_IMA
                    _imaAdsManager.getAdsManager()?.pause()
                #endif
            } else {
                _player?.pause()
                _player?.rate = 0.0
            }
        } else {
            RCTPlayerOperations.configureAudio(ignoreSilentSwitch: _ignoreSilentSwitch, mixWithOthers: _mixWithOthers, audioOutput: _audioOutput)

            if _adPlaying {
                #if RNUSE_GOOGLE_IMA
                    _imaAdsManager.getAdsManager()?.resume()
                #endif
            } else if _adStartGate.isHolding {
                // PLAYER-591: IMA aún no ha decidido el pre-roll. El play queda en _paused (abajo)
                // y no llega a AVPlayer: ni suena contenido antes del corte ni sale onPlay hacia JS.
                waitForAdStartDecision()
            } else {
                if #available(iOS 10.0, *), !_automaticallyWaitsToMinimizeStalling {
                    _player?.playImmediately(atRate: _rate)
                } else {
                    _player?.play()
                    _player?.rate = _rate
                }
                _player?.rate = _rate
            }
        }

        _paused = paused
        // PLAYER-587: a pause or play from JS during an ad is what has to come back after it
        // (pausing during the post-roll and skipping it must not play on a later seek).
        if _adPlaying && _pausedBeforeAd != nil {
            _pausedBeforeAd = paused
        }
    }

    @objc
    func setSeek(_ info: NSDictionary!) {
        let seekTime: NSNumber! = info["time"] as! NSNumber
        let seekTolerance: NSNumber! = info["tolerance"] as! NSNumber
        let item: AVPlayerItem? = _player?.currentItem
        guard item != nil, let player = _player, let item, item.status == AVPlayerItem.Status.readyToPlay else {
            _pendingSeek = true
            _pendingSeekTime = seekTime.floatValue
            return
        }

        // PLAYER-587: seeking back into an ended item makes it playable again.
        _contentReachedEnd = false

        // PLAYER-588: en un directo, JS pide el tiempo referido al inicio de la ventana buscable.
        let itemSeekTime = RCTLiveTimeBase.toItemTime(seekTime.doubleValue, windowStart: liveWindowStart(item))

        RCTPlayerOperations.seek(
            player: player,
            playerItem: item,
            paused: _paused,
            seekTime: Float(itemSeekTime),
            seekTolerance: seekTolerance.floatValue
        ) { [weak self] (finished: Bool) in
            guard let self else { return }

            self._playerObserver.addTimeObserverIfNotSet()
            // PLAYER-591: el contenido ya está en su posición de inicio; el setPaused de abajo pide
            // los anuncios si JS quiere play.
            if finished {
                self._requestAdsAfterInitialSeek = false
            }
            // PLAYER-587: with an ad playing, IMA paused the content for it (a seek past a
            // mid-roll). setPaused(true) would pause the ad instead, and nothing resumes it.
            // The content stays paused, and IMA resumes it at the target after the break.
            if !self._adPlaying {
                self.setPaused(_paused)
            }
            let currentTime = RCTLiveTimeBase.toWindowTime(CMTimeGetSeconds(item.currentTime()), windowStart: self.liveWindowStart(item))
            self.onVideoSeek?(["currentTime": NSNumber(value: Float(currentTime)),
                               "seekTime": seekTime,
                               "target": self.reactTag])
        }

        _pendingSeek = false
    }

    @objc
    func setRate(_ rate: Float) {
        if _rate != 1 {
            // This is a workaround
            // when player change from rate != 1 to another rate != 1 we see some video blocking
            // To bypass it we shall force the rate to 1 and apply real valut afterward
            _player?.rate = 1
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                self._rate = rate
                self.applyModifiers()
            }
        } else {
            // apply it directly
            self._rate = rate
            self.applyModifiers()
        }
    }

    @objc
    func isMuted() -> Bool {
        return _muted
    }

    @objc
    func setMuted(_ muted: Bool) {
        _muted = muted
        applyModifiers()
    }

    @objc
    func setAudioOutput(_ audioOutput: String) {
        _audioOutput = audioOutput
        RCTPlayerOperations.configureAudio(ignoreSilentSwitch: _ignoreSilentSwitch, mixWithOthers: _mixWithOthers, audioOutput: _audioOutput)
        do {
            if audioOutput == "speaker" {
                #if os(iOS) || os(visionOS)
                    try AVAudioSession.sharedInstance().overrideOutputAudioPort(AVAudioSession.PortOverride.speaker)
                #endif
            } else if audioOutput == "earpiece" {
                try AVAudioSession.sharedInstance().overrideOutputAudioPort(AVAudioSession.PortOverride.none)
            }
        } catch {
            print("Error occurred: \(error.localizedDescription)")
        }
    }

    @objc
    func setVolume(_ volume: Float) {
        _volume = volume
        applyModifiers()
    }

    @objc
    func setMaxBitRate(_ maxBitRate: Float) {
        _maxBitRate = maxBitRate
        _playerItem?.preferredPeakBitRate = Double(maxBitRate)
    }

    @objc
    func setPreferredForwardBufferDuration(_ preferredForwardBufferDuration: Float) {
        _preferredForwardBufferDuration = preferredForwardBufferDuration
        if #available(iOS 10.0, *) {
            _playerItem?.preferredForwardBufferDuration = TimeInterval(preferredForwardBufferDuration)
        } else {
            // Fallback on earlier versions
        }
    }

    @objc
    func setAutomaticallyWaitsToMinimizeStalling(_ waits: Bool) {
        _automaticallyWaitsToMinimizeStalling = waits
        if #available(iOS 10.0, *) {
            _player?.automaticallyWaitsToMinimizeStalling = waits
        } else {
            // Fallback on earlier versions
        }
    }

    func setPlaybackRange(_ item: AVPlayerItem!, withCropStart cropStart: Int64?, withCropEnd cropEnd: Int64?) {
        if let cropStart {
            let start = CMTimeMake(value: cropStart, timescale: 1000)
            item.reversePlaybackEndTime = start
            _pendingSeekTime = Float(CMTimeGetSeconds(start))
            _pendingSeek = true
        }
        if let cropEnd {
            item.forwardPlaybackEndTime = CMTimeMake(value: cropEnd, timescale: 1000)
        }
    }

    func applyModifiers() {
        if let video = _player?.currentItem,
           video == nil || video.status != AVPlayerItem.Status.readyToPlay {
            return
        }
        if _muted {
            if !_controls {
                _player?.volume = 0
            }
            _player?.isMuted = true
        } else {
            _player?.volume = _volume
            _player?.isMuted = false
        }

        if #available(iOS 12.0, tvOS 12.0, *) {
            #if !os(visionOS)
                _player?.preventsDisplaySleepDuringVideoPlayback = _preventsDisplaySleepDuringVideoPlayback
            #endif
        } else {
            // Fallback on earlier versions
        }

        if let _maxBitRate {
            setMaxBitRate(_maxBitRate)
        }

        setAudioOutput(_audioOutput)
        setSelectedAudioTrack(_selectedAudioTrackCriteria)
        setSelectedTextTrack(_selectedTextTrackCriteria)
        setResizeMode(_resizeMode)
        setRepeat(_repeat)
        setControls(_controls)
        // PLAYER-587: not during an ad (setPaused(true) would pause the ad: muting, volume, rate
        // or coming back from background froze a mid-roll), and not on an ended item.
        if !_adPlaying && !_contentReachedEnd {
            setPaused(_paused)
        }
        setAllowsExternalPlayback(_allowsExternalPlayback)
    }

    @objc
    func setRepeat(_ repeat: Bool) {
        _repeat = `repeat`
    }

    @objc
    func setSelectedAudioTrack(_ selectedAudioTrack: NSDictionary?) {
        setSelectedAudioTrack(SelectedTrackCriteria(selectedAudioTrack))
    }

    func setSelectedAudioTrack(_ selectedAudioTrack: SelectedTrackCriteria?) {
        _selectedAudioTrackCriteria = selectedAudioTrack
        Task { [weak self] in
            guard let self, !self._adPlaying else { return }
            await RCTPlayerOperations.setMediaSelectionTrackForCharacteristic(player: self._player, characteristic: AVMediaCharacteristic.audible,
                                                                              criteria: self._selectedAudioTrackCriteria)
        }
    }

    @objc
    func setSelectedTextTrack(_ selectedTextTrack: NSDictionary?) {
        setSelectedTextTrack(SelectedTrackCriteria(selectedTextTrack))
    }

    func setSelectedTextTrack(_ selectedTextTrack: SelectedTrackCriteria?) {
        _selectedTextTrackCriteria = selectedTextTrack
        debugPrint("[RCTVideo] setSelectedTextTrack called - type: \(selectedTextTrack?.type ?? "nil"), value: \(selectedTextTrack?.value ?? "nil"), hasSideloadedTracks: \(_textTracks != nil), playerReady: \(_player?.currentItem?.status == .readyToPlay)")
        
        if _textTracks != nil { // sideloaded text tracks
            guard !_adPlaying else {
                debugPrint("[RCTVideo] setSelectedTextTrack - Deferring setSideloadedText (ad active)")
                return
            }
            RCTPlayerOperations.setSideloadedText(player: _player, textTracks: _textTracks!, criteria: _selectedTextTrackCriteria)
        } else { // text tracks included in the HLS playlist
            Task { [weak self] in
                guard let self, !self._adPlaying else { return }
                await RCTPlayerOperations.setMediaSelectionTrackForCharacteristic(player: self._player, characteristic: AVMediaCharacteristic.legible,
                                                                                  criteria: self._selectedTextTrackCriteria)
            }
        }
    }

    @objc
    func setTextTracks(_ textTracks: [NSDictionary]?) {
        // Asignamos índices a los textTracks sideloaded si no los tienen
        setTextTracks(textTracks?.enumerated().map { (index, dict) in
            if dict["index"] != nil {
                return TextTrack(dict)
            } else {
                return TextTrack(dict, index: index)
            }
        })
    }

    func setTextTracks(_ textTracks: [TextTrack]?) {
        let wasEmpty = _textTracks == nil || _textTracks?.isEmpty == true
        _textTracks = textTracks
        let becameNonEmpty = !(_textTracks == nil || _textTracks?.isEmpty == true)

        // Fix G (trigger A): textTracks arrived after the 2-track item was already loaded.
        // The .readyToPlay guard is intentionally omitted: by the time setTextTracks is called
        // by the bridge the item has video+audio tracks (count==2) but readyToPlay may not
        // have fired yet. tracks.count > 0 is a safe proxy — an item with 0 tracks hasn't
        // started loading yet, so we skip it; an item with exactly 2 tracks is the MP4
        // video+audio-only state that needs to become a composition.
        if wasEmpty && becameNonEmpty && !_adPlaying && !_isRebuildingComposition,
           let currentItem = _player?.currentItem,
           !(currentItem.asset is AVMutableComposition),
           currentItem.tracks.count > 0,
           currentItem.tracks.count <= 2 {
            _isRebuildingComposition = true
            debugPrint("[RCTVideo] setTextTracks - Fix G trigger A: rebuilding as composition (\(currentItem.tracks.count) tracks → adding \(_textTracks!.count) sideloaded text tracks)")
            let asset = currentItem.asset
            let sourceUri = _source?.uri ?? ""
            Task { [weak self] in
                guard let self, !self._adPlaying else {
                    self?._isRebuildingComposition = false
                    return
                }
                let playerItem = await self.playerItemPrepareText(asset: asset, assetOptions: nil, uri: sourceUri)
                guard !self._adPlaying else {
                    self._isRebuildingComposition = false
                    return
                }
                // Fix I: re-seed _startPosition using the source's original start position
                // instead of currentTime. currentTime at this point may reflect a seek
                // that is still in progress (e.g. 8 s instead of 350 s), leading to wrong
                // resume position after the composition is installed.
                if self._startPosition < 0, self._savedStartPositionSeconds >= 0 {
                    self._startPosition = self._savedStartPositionSeconds
                }
                // CRITICAL: keep _playerItem in sync so any restore path (IMA, etc.) uses the
                // composition and not the original 2-track plain item.
                self._playerItem = playerItem
                self._player?.replaceCurrentItem(with: playerItem)
                self._isRebuildingComposition = false
                // Fix J: always apply subtitle criteria after composition install so native
                // and JS states stay in sync (nil criteria → accessibility auto-selection).
                self.setSelectedTextTrack(self._selectedTextTrackCriteria)
            }
            return
        }

        // in case textTracks was set after selectedTextTrack
        if _selectedTextTrackCriteria != nil { setSelectedTextTrack(_selectedTextTrackCriteria) }
    }

    @objc
    func setChapters(_ chapters: [NSDictionary]?) {
        setChapters(chapters?.map { Chapter($0) })
    }

    func setChapters(_ chapters: [Chapter]?) {
        _chapters = chapters
    }

    @objc
    func setFullscreen(_ fullscreen: Bool) {
        if fullscreen && !_fullscreenPlayerPresented && _player != nil {
            // Ensure player view controller is not null
            // Controls will be displayed even if it is disabled in configuration
            if _playerViewController == nil {
                self.usePlayerViewController()
            }

            // Set presentation style to fullscreen
            _playerViewController?.modalPresentationStyle = .fullScreen

            // Find the nearest view controller
            var viewController: UIViewController! = self.firstAvailableUIViewController()
            if viewController == nil {
                guard let keyWindow = RCTVideoUtils.getCurrentWindow() else { return }

                viewController = keyWindow.rootViewController
                if !viewController.children.isEmpty {
                    viewController = viewController.children.last
                }
            }
            if viewController != nil {
                _presentingViewController = viewController

                self.onVideoFullscreenPlayerWillPresent?(["target": reactTag as Any])

                if let playerViewController = _playerViewController {
                    if _controls {
                        // prevents crash https://github.com/TheWidlarzGroup/react-native-video/issues/3040
                        self._playerViewController?.removeFromParent()
                    }

                    viewController.present(playerViewController, animated: true, completion: { [weak self] in
                        guard let self else { return }
                        // In fullscreen we must display controls
                        self._playerViewController?.showsPlaybackControls = true
                        self._fullscreenPlayerPresented = fullscreen
                        self._playerViewController?.autorotate = self._fullscreenAutorotate

                        self.onVideoFullscreenPlayerDidPresent?(["target": self.reactTag])
                    })
                }
            }
        } else if !fullscreen && _fullscreenPlayerPresented, let _playerViewController {
            self.videoPlayerViewControllerWillDismiss(playerViewController: _playerViewController)
            _presentingViewController?.dismiss(animated: true, completion: { [weak self] in
                self?.videoPlayerViewControllerDidDismiss(playerViewController: _playerViewController)
            })
        }
    }

    @objc
    func setFullscreenAutorotate(_ autorotate: Bool) {
        _fullscreenAutorotate = autorotate
        if _fullscreenPlayerPresented {
            _playerViewController?.autorotate = autorotate
        }
    }

    @objc
    func setFullscreenOrientation(_ orientation: String?) {
        _fullscreenOrientation = orientation
        if _fullscreenPlayerPresented {
            _playerViewController?.preferredOrientation = orientation
        }
    }

    func usePlayerViewController() {
        guard let _player, let _playerItem else { return }

        if _playerViewController == nil {
            _playerViewController = createPlayerViewController(player: _player, withPlayerItem: _playerItem)
        }
        // to prevent video from being animated when resizeMode is 'cover'
        // resize mode must be set before subview is added
        setResizeMode(_resizeMode)

        guard let _playerViewController else { return }

        if _controls {
            let viewController: UIViewController! = self.reactViewController()
            viewController?.addChild(_playerViewController)
            self.addSubview(_playerViewController.view)
        }

        _playerObserver.playerViewController = _playerViewController
    }

    func createPlayerViewController(player: AVPlayer, withPlayerItem _: AVPlayerItem) -> RCTVideoPlayerViewController {
        let viewController = RCTVideoPlayerViewController()
        viewController.showsPlaybackControls = self._controls
        #if !os(tvOS)
            viewController.updatesNowPlayingInfoCenter = false
        #endif
        viewController.rctDelegate = self
        viewController.preferredOrientation = _fullscreenOrientation

        viewController.view.frame = self.bounds
        viewController.player = player
        if #available(tvOS 14.0, *) {
            viewController.allowsPictureInPicturePlayback = _pictureInPictureEnabled
        }
        return viewController
    }

    func usePlayerLayer() {
        if let _player {
            _playerLayer = AVPlayerLayer(player: _player)
            _playerLayer?.frame = self.bounds
            _playerLayer?.needsDisplayOnBoundsChange = true
            _playerLayer?.isHidden = _adContentCurtain.hidesContent

            // to prevent video from being animated when resizeMode is 'cover'
            // resize mode must be set before layer is added
            setResizeMode(_resizeMode)
            _playerObserver.playerLayer = _playerLayer

            if let _playerLayer {
                self.layer.addSublayer(_playerLayer)
            }
            self.layer.needsDisplayOnBoundsChange = true
            #if os(iOS)
                if _pictureInPictureEnabled {
                    _pip?.setupPipController(_playerLayer)
                }
            #endif
        }
    }

    @objc
    func setControls(_ controls: Bool) {
        if _controls != controls || ((_playerLayer == nil) && (_playerViewController == nil)) {
            _controls = controls
            if _controls {
                self.removePlayerLayer()
                self.usePlayerViewController()
            } else {
                _playerViewController?.view.removeFromSuperview()
                _playerViewController?.removeFromParent()
                _playerViewController = nil
                _playerObserver.playerViewController = nil
                self.usePlayerLayer()
            }
        }
    }

    @objc
    func setShowNotificationControls(_ showNotificationControls: Bool) {
        _showNotificationControls = showNotificationControls
        
        // Now Playing / lock-screen is delegated to the player-now-playing module
        // (iOS: the useNowPlaying JS hook; Android: the native IPlayerAdapter). The
        // prop is still tracked for behaviour parity. See PLAYER-210.
    }

    @objc
    func setProgressUpdateInterval(_ progressUpdateInterval: Float) {
        _playerObserver.replaceTimeObserverIfSet(Float64(progressUpdateInterval))
    }

    func removePlayerLayer() {
        _playerLayer?.removeFromSuperlayer()
        _playerLayer = nil
        _playerObserver.playerLayer = nil
    }

    @objc
    func setSubtitleStyle(_ style: [String: Any]) {
        let subtitleStyle = SubtitleStyle.parse(from: style)
        _playerObserver.subtitleStyle = subtitleStyle
    }

    // MARK: - RCTVideoPlayerViewControllerDelegate

    func videoPlayerViewControllerWillDismiss(playerViewController: AVPlayerViewController) {
        if _playerViewController == playerViewController
            && _fullscreenPlayerPresented,
            let onVideoFullscreenPlayerWillDismiss {
            _playerObserver.removePlayerViewControllerObservers()
            onVideoFullscreenPlayerWillDismiss(["target": reactTag as Any])
        }
    }

    func videoPlayerViewControllerDidDismiss(playerViewController: AVPlayerViewController) {
        if _playerViewController == playerViewController && _fullscreenPlayerPresented {
            _fullscreenPlayerPresented = false
            _presentingViewController = nil
            _playerViewController = nil
            _playerObserver.playerViewController = nil
            self.applyModifiers()

            onVideoFullscreenPlayerDidDismiss?(["target": reactTag as Any])
        }
    }

    @objc
    func setFilter(_ filterName: String!) {
        _filterName = filterName

        if !_filterEnabled {
            return
        } else if let uri = _source?.uri, uri.contains("m3u8") {
            return // filters don't work for HLS... return
        } else if _playerItem?.asset == nil {
            return
        }

        let filter: CIFilter! = CIFilter(name: filterName)
        Task {
            let composition = await RCTVideoUtils.generateVideoComposition(asset: _playerItem!.asset, filter: filter)
            self._playerItem?.videoComposition = composition
        }
    }

    @objc
    func setFilterEnabled(_ filterEnabled: Bool) {
        _filterEnabled = filterEnabled
    }

    // MARK: - RCTIMAAdsManager

    func getAdTagUrl() -> String? {
        return _adTagUrl
    }

    @objc
    func setAdTagUrl(_ adTagUrl: String!) {
        _adTagUrl = adTagUrl
    }

    func getAdLanguage() -> String? {
        return _adLanguage
    }

    @objc
    func setAdLanguage(_ adLanguage: String!) {
        _adLanguage = adLanguage
    }

    func getAdVastLoadTimeoutMs() -> Double {
        return _adVastLoadTimeoutMs
    }

    @objc
    func setAdVastLoadTimeoutMs(_ adVastLoadTimeoutMs: Double) {
        _adVastLoadTimeoutMs = adVastLoadTimeoutMs
    }

    func getAdMediaLoadTimeoutMs() -> Double {
        return _adMediaLoadTimeoutMs
    }

    @objc
    func setAdMediaLoadTimeoutMs(_ adMediaLoadTimeoutMs: Double) {
        _adMediaLoadTimeoutMs = adMediaLoadTimeoutMs
    }

    @objc
    func setControlAdBreaks(_ controlAdBreaks: Bool) {
        _controlsAdBreaks = controlAdBreaks
    }

    @objc
    func setHideAdLabel(_ hideAdLabel: Bool) {
        _hidesAdLabel = hideAdLabel
    }

    @objc
    func setSkipAdsOnExternalPlayback(_ skipAdsOnExternalPlayback: Bool) {
        _skipAdsOnExternalPlayback = skipAdsOnExternalPlayback
    }

    /// PLAYER-606: con AirPlay, el reproductor de anuncios de IMA cierra la conexión con la tele al
    /// acabar y el contenido sigue en el dispositivo. La ruta cuenta aunque AVPlayer aún no haya
    /// activado la reproducción externa (tarda unas décimas tras poner la fuente). Un corte que ya
    /// se está viendo acaba: sus anuncios siguientes no se descartan.
    func shouldSkipAdBreak() -> Bool {
        guard _skipAdsOnExternalPlayback, !_adPlaying else { return false }
        #if os(visionOS)
            return false
        #else
            return _player?.isExternalPlaybackActive == true
                || AVAudioSession.sharedInstance().currentRoute.outputs.contains { $0.portType == .airPlay }
        #endif
    }

    /// PLAYER-606: los reproductores de IMA siguen vivos tras el corte y, si la tele se conecta
    /// después, le quitan el AirPlay al contenido.
    func keepAdPlayersOnDevice() {
        guard _skipAdsOnExternalPlayback else { return }
        RCTAdPlayers.keepOnDevice(under: layer, contentPlayer: _player)
    }

    #if RNUSE_GOOGLE_IMA
        func getContentPlayhead() -> (NSObject & IMAContentPlayhead)? {
            return _adPlayhead ?? _contentPlayhead
        }

        func controlsAdBreaks() -> Bool {
            return _controlsAdBreaks
        }

        func hidesAdLabel() -> Bool {
            return _hidesAdLabel
        }

        func releaseAdPlayhead() {
            _adPlayhead?.releaseStart()
        }

        /// Posición real del contenido (s) con la que JS juzga el corte que ofrece IMA.
        func contentTimeForAds() -> Double {
            let time = _player?.currentItem?.currentTime() ?? .zero
            return time.isNumeric ? max(0, time.seconds) : 0
        }

        func resolveAdBreak(play: Bool) {
            _imaAdsManager.resolveAdBreak(play: play)
        }
    #endif
    func setAdPlaying(_ adPlaying: Bool) {
        _adPlaying = adPlaying
        if !adPlaying {
            // Fin del corte (o error): IMA devuelve el contenido, que ya se puede ver.
            _adContentCurtain.adBreakEnded()
            applyAdContentCurtain()
        }
    }

    /// Oculta o muestra la capa del contenido según la cortina, sin animación (CALayer anima
    /// `isHidden` por defecto y el fotograma se vería al desvanecerse).
    private func applyAdContentCurtain() {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in self?.applyAdContentCurtain() }
            return
        }
        guard let _playerLayer, _playerLayer.isHidden != _adContentCurtain.hidesContent else { return }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        _playerLayer.isHidden = _adContentCurtain.hidesContent
        CATransaction.commit()
    }

    /// PLAYER-587: IMA pauses the content for an ad; remember how JS had it first.
    func pauseContentForAd() {
        if _pausedBeforeAd == nil {
            _pausedBeforeAd = _paused
        }
        setPaused(true)
    }

    /// PLAYER-587: back from an ad. With the content ended (post-roll), only the paused state
    /// goes back, without play(); otherwise the content resumes as before.
    func resumeContentAfterAd() {
        let pausedBefore = _pausedBeforeAd ?? false
        _pausedBeforeAd = nil
        // PLAYER-591: tampoco hay play si JS estaba en pausa (p. ej. la pusieron mientras se
        // esperaba al pre-roll): el contenido se queda como lo tiene JS.
        if _contentReachedEnd || pausedBefore {
            _paused = pausedBefore
        } else {
            setPaused(false)
        }
    }

    /// Los anuncios no han podido cargar. Con la espera del pre-roll (PLAYER-591), el contenido
    /// arranca si JS no lo tiene en pausa; sin ella, como antes.
    func resumeContentAfterAdLoadFailure() {
        if handleAdStartEvent(.adsFailed) == .idle {
            setPaused(false)
        }
    }

    // MARK: - PLAYER-591: espera del pre-roll

    /// Algo que decide la espera del pre-roll. Con `startContent`, el contenido arranca si JS no lo
    /// tiene en pausa; con `adBreak`, sigue parado y manda el anuncio (pauseContentForAd).
    @discardableResult
    func handleAdStartEvent(_ event: RCTAdStartGate.Event) -> RCTAdStartGate.Outcome {
        let outcome = _adStartGate.handle(event)
        _adContentCurtain.apply(outcome)
        applyAdContentCurtain()
        switch outcome {
        case .startContent:
            cancelAdStartTimeout()
            _requestAdsAfterInitialSeek = false
            if !_paused && !_adPlaying && !_contentReachedEnd {
                setPaused(false)
            }
        case .adBreak:
            cancelAdStartTimeout()
            _requestAdsAfterInitialSeek = false
        case .idle, .keepWaiting:
            break
        }
        return outcome
    }

    /// JS quiere play e IMA aún no ha decidido. Con el item listo se piden los anuncios (salvo que
    /// falte el seek de inicio) y empieza a correr el tiempo máximo.
    private func waitForAdStartDecision() {
        #if RNUSE_GOOGLE_IMA
            guard _player?.currentItem?.status == .readyToPlay else { return }
            if !_requestAdsAfterInitialSeek {
                requestAdsIfNeeded()
            }
            scheduleAdStartTimeout()
        #endif
    }

    #if RNUSE_GOOGLE_IMA
        private func requestAdsIfNeeded() {
            guard !_didRequestAds, _adTagUrl != nil else { return }
            _didRequestAds = true
            _imaAdsManager.requestAds()
        }
    #endif

    private func scheduleAdStartTimeout() {
        guard _adStartTimeout == nil else { return }
        let timeout = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self._adStartTimeout = nil
            self.handleAdStartEvent(.timeout)
        }
        _adStartTimeout = timeout
        let seconds = RCTAdStartGate.maxWaitSeconds(
            vastLoadTimeoutMs: _adVastLoadTimeoutMs,
            mediaLoadTimeoutMs: _adMediaLoadTimeoutMs
        )
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: timeout)
    }

    private func cancelAdStartTimeout() {
        _adStartTimeout?.cancel()
        _adStartTimeout = nil
    }

    func saveAndClearTrackCriteriaForAd() {
        _savedAudioTrackCriteria = _selectedAudioTrackCriteria
        _savedTextTrackCriteria = _selectedTextTrackCriteria
        _selectedAudioTrackCriteria = nil
        _selectedTextTrackCriteria = nil
        debugPrint("[RCTVideo] saveAndClearTrackCriteriaForAd - saved audio: \(_savedAudioTrackCriteria?.type ?? "nil"), text: \(_savedTextTrackCriteria?.type ?? "nil")")
    }

    func restoreTrackCriteriaAfterAd() {
        debugPrint("[RCTVideo] restoreTrackCriteriaAfterAd - restoring audio: \(_savedAudioTrackCriteria?.type ?? "nil"), text: \(_savedTextTrackCriteria?.type ?? "nil")")
        // Restore criteria values directly WITHOUT calling setters to avoid side-effects.
        // player.currentItem may still be the ad's item at this point (before IMA's internal
        // replaceCurrentItem). handleTracksChange (KVO on .tracks) will re-apply these criteria
        // when the content item is ready.
        _selectedAudioTrackCriteria = _savedAudioTrackCriteria
        _selectedTextTrackCriteria = _savedTextTrackCriteria
        _savedAudioTrackCriteria = nil
        _savedTextTrackCriteria = nil

        // Fix G trigger C: explicit post-ad rebuild.
        // KVO (handleTracksChange) may have fired while _adPlaying was still true and was
        // blocked. By this point _adPlaying is already false (setAdPlaying is called before
        // restoreTrackCriteriaAfterAd in adsManagerDidRequestContentResume), so we can safely
        // check whether the content item still lacks text tracks and rebuild if needed.
        if !_isRebuildingComposition,
           let textTracks = _textTracks, !textTracks.isEmpty,
           let currentItem = _player?.currentItem,
           !(currentItem.asset is AVMutableComposition),
           currentItem.tracks.count > 0,
           currentItem.tracks.count <= 2 {
            _isRebuildingComposition = true
            debugPrint("[RCTVideo] restoreTrackCriteriaAfterAd - Fix G trigger C: rebuilding as composition (\(currentItem.tracks.count) tracks → adding \(textTracks.count) sideloaded text tracks)")
            let asset = currentItem.asset
            let sourceUri = _source?.uri ?? ""
            Task { [weak self] in
                guard let self, !self._adPlaying else {
                    self?._isRebuildingComposition = false
                    return
                }
                let playerItem = await self.playerItemPrepareText(asset: asset, assetOptions: nil, uri: sourceUri)
                guard !self._adPlaying else {
                    self._isRebuildingComposition = false
                    return
                }
                // Fix I: same as trigger B — use source original position, not currentTime.
                if self._startPosition < 0, self._savedStartPositionSeconds >= 0 {
                    self._startPosition = self._savedStartPositionSeconds
                }
                self._playerItem = playerItem
                self._player?.replaceCurrentItem(with: playerItem)
                self._isRebuildingComposition = false
                // Fix J: always apply subtitle criteria (nil = accessibility auto-selection).
                self.setSelectedTextTrack(self._selectedTextTrackCriteria)
            }
        }
    }
    // MARK: - React View Management

    func insertReactSubview(view: UIView!, atIndex: Int) {
        if _controls {
            view.frame = self.bounds
            _playerViewController?.contentOverlayView?.insertSubview(view, at: atIndex)
        } else {
            RCTLogError("video cannot have any subviews")
        }
        return
    }

    func removeReactSubview(subview: UIView!) {
        if _controls {
            subview.removeFromSuperview()
        } else {
            RCTLog("video cannot have any subviews")
        }
        return
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        if _controls, let _playerViewController {
            _playerViewController.view.frame = bounds

            // also adjust all subviews of contentOverlayView
            for subview in _playerViewController.contentOverlayView?.subviews ?? [] {
                subview.frame = bounds
            }
        } else {
            CATransaction.begin()
            CATransaction.setAnimationDuration(0)
            _playerLayer?.frame = bounds
            CATransaction.commit()
        }
    }

    // MARK: - Lifecycle

    /* Evita que el desmontaje corra dos veces si llegan `invalidate()` y
     * `removeFromSuperview()` para la misma vista. */
    private var _didTeardown = false

    /*
     * Desmontaje del player. Lo comparten `removeFromSuperview()` e `invalidate()`.
     *
     * Hace falta compartirlo porque React Native solo llama a `removeFromSuperview()`
     * cuando la vista es hijo DIRECTO del contenedor que se vacia
     * (`RCTUIManager._removeChildren:fromContainer:`). Si `<Video>` va anidado —el caso
     * de una pantalla de player que se cierra— el unico aviso que llega es `invalidate()`,
     * desde `RCTUIManager._purgeChildren`.
     */
    private func teardownPlayer() {
        if _didTeardown { return }
        _didTeardown = true

        if let player = _player {
            // Detect if we're using AirPlay
            let isExternalPlaybackActive = player.isExternalPlaybackActive
            
            // Completely stop the player and AirPlay session
            player.pause()
            
            // Force disconnect from AirPlay by setting player to nil for AVPlayerLayer
            if isExternalPlaybackActive {
                // Stop showing content on external screen
                if #available(iOS 11.0, *) {
                    // Set allowsExternalPlayback to false to disconnect from AirPlay
                    player.allowsExternalPlayback = false
                    
                    // Force audio session to route audio back to the device
                    try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [])
                    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
                    try? AVAudioSession.sharedInstance().setActive(true)
                }
            }
            
        }

        // Quitar los observadores antes de vaciar el item, para que no salten durante el desmontaje
        _playerObserver.clearPlayer()
        _player?.replaceCurrentItem(with: nil)
        _player = nil
        _playerItem = nil
        _resouceLoaderDelegate = nil

        #if RNUSE_GOOGLE_IMA
            _imaAdsManager.teardown()
            _contentPlayhead = nil
            _adPlayhead?.stop()
            _adPlayhead = nil
        #endif
        cancelAdStartTimeout()
        _adStartGate.reset()
        _adContentCurtain.reset()

        self.removePlayerLayer()

        if let _playerViewController {
            _playerViewController.view.removeFromSuperview()
            _playerViewController.removeFromParent()
            _playerViewController.rctDelegate = nil
            _playerViewController.player = nil
            self._playerViewController = nil
            _playerObserver.playerViewController = nil
        }

        _eventDispatcher = nil
        // swiftlint:disable:next notification_center_detachment
        NotificationCenter.default.removeObserver(self)
    }

    override func removeFromSuperview() {
        teardownPlayer()
        super.removeFromSuperview()
    }

    /*
     * `RCTInvalidating`: React Native lo invoca sobre TODOS los descendientes al desmontar
     * un subarbol (`RCTUIManager._purgeChildren`), que es el unico aviso que recibe un
     * `<Video>` anidado.
     *
     * Sin esto el `AVPlayer` sobrevivia al cierre de la pantalla y seguia sonando
     * indefinidamente: `deinit` tampoco lo salvaba, porque el observador periodico
     * (`addPeriodicTimeObserver`) y los KVO capturan la vista en fuerte y forman un ciclo
     * de retencion con `_player`. En Android no se notaba porque ExoPlayer se libera junto
     * con la vista nativa.
     */
    func invalidate() {
        if Thread.isMainThread {
            teardownPlayer()
        } else {
            DispatchQueue.main.async { [weak self] in
                self?.teardownPlayer()
            }
        }
    }

    // MARK: - Export

    @objc
    func save(options: NSDictionary!, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        RCTVideoSave.save(
            options: options,
            resolve: resolve,
            reject: reject,
            playerItem: _playerItem
        )
    }

    func dismissFullscreenPlayer() {
        setFullscreen(false)
    }

    func presentFullscreenPlayer() {
        setFullscreen(true)
    }

    // MARK: - RCTPlayerObserverHandler

    func handleTimeUpdate(time: CMTime) {
        notifyExternalStartIfNeeded(time: time)
        sendProgressUpdate()
    }

    /// PLAYER-605: con AirPlay ya conectado, el fin de la carga es que el vídeo avance en la tele. El
    /// didSet de `_isBuffering` avisa a JS aunque el valor no cambie.
    private func notifyExternalStartIfNeeded(time: CMTime) {
        #if !os(visionOS)
            guard let _player, _externalStart.advanced(
                to: CMTimeGetSeconds(time),
                isPlaying: _player.timeControlStatus == .playing,
                isExternalPlaybackActive: _player.isExternalPlaybackActive
            ) else { return }
            _isBuffering = false
        #endif
    }

    func handleReadyForDisplay(changeObject _: Any, change _: NSKeyValueObservedChange<Bool>) {
        if _isBuffering {
            _isBuffering = false
        }
        onReadyForDisplay?([
            "target": reactTag,
        ])
    }

    // When timeMetadata is read the event onTimedMetadata is triggered
    func handleTimeMetadataChange(timedMetadata: [AVMetadataItem]) {
        guard onTimedMetadata != nil else { return }

        var metadata: [[String: String?]?] = []
        for item in timedMetadata {
            let value = item.value as? String
            let identifier = item.identifier?.rawValue

            if let value {
                metadata.append(["value": value, "identifier": identifier])
            }
        }

        onTimedMetadata?([
            "target": reactTag,
            "metadata": metadata,
        ])
    }

    // Handle player item status change.
    func handlePlayerItemStatusChange(playerItem _: AVPlayerItem, change _: NSKeyValueObservedChange<AVPlayerItem.Status>) {
        guard let _playerItem else {
            return
        }

        if _playerItem.status == .readyToPlay {
            handleReadyToPlay()
        } else if _playerItem.status == .failed {
            handlePlaybackFailed()
        }
    }

    func handleReadyToPlay() {
        guard let _playerItem else { return }

        #if RNUSE_GOOGLE_IMA
            // PLAYER-591: los anuncios se piden ya y el contenido espera a IMA, en VOD y en directo
            // (el salto inicial al borde del directo, de JS, se hace con el contenido parado). Con
            // posición de inicio o un seek pendiente, se piden al acabar ese seek (setSeek).
            if _adStartGate.isHolding {
                _requestAdsAfterInitialSeek = _startPosition > 0 || (_pendingSeek && _pendingSeekTime > 0)
            }
            if handleAdStartEvent(.itemReady) == .keepWaiting && !_paused {
                waitForAdStartDecision()
            }
        #endif

        Task {
            if self._pendingSeek {
                self.setSeek([
                    "time": NSNumber(value: self._pendingSeekTime),
                    "tolerance": NSNumber(value: 100),
                ])
                self._pendingSeek = false
            }

            if self._startPosition >= 0 {
                self.setSeek([
                    "time": NSNumber(value: self._startPosition),
                    "tolerance": NSNumber(value: 100),
                ])
                self._startPosition = -1
            }

            if onVideoLoad != nil, self._videoLoadStarted {
                var duration = Float(CMTimeGetSeconds(_playerItem.asset.duration))

                if duration.isNaN || duration == 0 {
                    // This is a safety check for live video.
                    // AVPlayer report a 0 duration
                    duration = RCTVideoUtils.calculateSeekableDuration(_player).floatValue
                    if duration.isNaN {
                        duration = 0
                    }
                }

                var width: Float = 0
                var height: Float = 0
                var orientation = "undefined"

                let tracks = await RCTVideoAssetsUtils.getTracks(asset: _playerItem.asset, withMediaType: .video)
                var presentationSize = _playerItem.presentationSize
                if presentationSize.height != 0.0 {
                    width = Float(presentationSize.width)
                    height = Float(presentationSize.height)
                } else if let videoTrack = tracks?.first {
                    let naturalSize = videoTrack.naturalSize
                    width = Float(naturalSize.width)
                    height = Float(naturalSize.height)
                }
                orientation = width > height ? "landscape" : width == height ? "square" : "portrait"

                let audioTracks = await RCTVideoUtils.getAudioTrackInfo(self._player)
                let textTracks = await RCTVideoUtils.getTextTrackInfo(self._player)
                self.onVideoLoad?(["duration": NSNumber(value: duration),
                                   "currentTime": NSNumber(value: Float(RCTLiveTimeBase.toWindowTime(
                                       CMTimeGetSeconds(_playerItem.currentTime()),
                                       windowStart: self.liveWindowStart(_playerItem)
                                   ))),
                                   "canPlayReverse": NSNumber(value: _playerItem.canPlayReverse),
                                   "canPlayFastForward": NSNumber(value: _playerItem.canPlayFastForward),
                                   "canPlaySlowForward": NSNumber(value: _playerItem.canPlaySlowForward),
                                   "canPlaySlowReverse": NSNumber(value: _playerItem.canPlaySlowReverse),
                                   "canStepBackward": NSNumber(value: _playerItem.canStepBackward),
                                   "canStepForward": NSNumber(value: _playerItem.canStepForward),
                                   "naturalSize": [
                                       "width": width,
                                       "height": height,
                                       "orientation": orientation,
                                   ],
                                   "audioTracks": audioTracks,
                                   "textTracks": self._textTracks?.compactMap { $0.json } ?? textTracks.map(\.json),
                                   "target": self.reactTag as Any])
            }

            self._videoLoadStarted = false
            self._playerObserver.attachPlayerEventListeners()
            self.applyModifiers()
        }
    }

    func handlePlaybackFailed() {
        guard let _playerItem else { return }
        onVideoError?(
            [
                "error": [
                    "code": NSNumber(value: (_playerItem.error! as NSError).code),
                    "localizedDescription": _playerItem.error?.localizedDescription == nil ? "" : _playerItem.error?.localizedDescription,
                    "localizedFailureReason": ((_playerItem.error! as NSError).localizedFailureReason == nil ?
                        "" : (_playerItem.error! as NSError).localizedFailureReason) ?? "",
                    "localizedRecoverySuggestion": ((_playerItem.error! as NSError).localizedRecoverySuggestion == nil ?
                        "" : (_playerItem.error! as NSError).localizedRecoverySuggestion) ?? "",
                    "domain": (_playerItem.error as! NSError).domain,
                ],
                "target": reactTag,
            ]
        )
    }

    /// Solo cuenta el valor nuevo (EITB-1844). Antes cualquier cambio de isPlaybackBufferEmpty
    /// marcaba buffering, también el paso a false (el buffer acaba de llenarse). Si después no
    /// cambiaba isPlaybackLikelyToKeepUp, onVideoBuffer se quedaba en true con el vídeo avanzando:
    /// tras un pre-roll en un directo con DVR el progreso se congelaba y salía «Ir al directo».
    func handlePlaybackBufferKeyEmpty(playerItem: AVPlayerItem, change: NSKeyValueObservedChange<Bool>) {
        let isBufferEmpty = change.newValue ?? playerItem.isPlaybackBufferEmpty
        if isBufferEmpty && !_isBuffering {
            _isBuffering = true
        }
    }

    // Continue playing (or not if paused) after being paused due to hitting an unbuffered zone.
    func handlePlaybackLikelyToKeepUp(playerItem: AVPlayerItem, change: NSKeyValueObservedChange<Bool>) {
        let isLikelyToKeepUp = change.newValue ?? playerItem.isPlaybackLikelyToKeepUp
        if isLikelyToKeepUp && _isBuffering {
            _isBuffering = false
        }
    }

    func handleTimeControlStatusChange(player: AVPlayer, change: NSKeyValueObservedChange<AVPlayer.TimeControlStatus>) {
        // Si AVPlayer está reproduciendo, no está esperando datos: cierra un buffering que el
        // KVO del item no haya llegado a cerrar (EITB-1844).
        if player.timeControlStatus == .playing && _isBuffering {
            _isBuffering = false
        }
        if player.timeControlStatus == change.oldValue && change.oldValue != nil {
            return
        }
        guard [.paused, .playing].contains(player.timeControlStatus) else {
            return
        }
        let isPlaying = player.timeControlStatus == .playing

        guard _isPlaying != isPlaying else { return }
        _isPlaying = isPlaying
        onVideoPlaybackStateChanged?(["isPlaying": isPlaying, "target": reactTag as Any])
    }

    func handlePlaybackRateChange(player: AVPlayer, change: NSKeyValueObservedChange<Float>) {
        guard let _player else { return }

        if player.rate == change.oldValue && change.oldValue != nil {
            return
        }

        onPlaybackRateChange?(["playbackRate": NSNumber(value: _player.rate),
                               "target": reactTag as Any])

        if _player.rate > 0 && !_adPlaying && _adContentCurtain.hidesContent {
            _adContentCurtain.contentStartedPlaying()
            applyAdContentCurtain()
        }

        if _playbackStalled && _player.rate > 0 {
            onPlaybackResume?(["playbackRate": NSNumber(value: _player.rate),
                               "target": reactTag as Any])
            _playbackStalled = false
        }
    }

    func handleVolumeChange(player: AVPlayer, change: NSKeyValueObservedChange<Float>) {
        guard let _player, onVolumeChange != nil else { return }

        if player.rate == change.oldValue && change.oldValue != nil {
            return
        }

        onVolumeChange?(["volume": NSNumber(value: _player.volume),
                         "target": reactTag as Any])
    }

    func handleExternalPlaybackActiveChange(player _: AVPlayer, change: NSKeyValueObservedChange<Bool>) {
        #if !os(visionOS)
            guard let _player else { return }
            // La llamada .initial (sin oldValue) solo informa a JS del estado al enganchar
            // el player: no es un cambio de ruta y no debe soltar la capa del vídeo.
            let isInitialValue = change.oldValue == nil
            if !isInitialValue && !_playInBackground && UIApplication.shared.applicationState == .background {
                _playerLayer?.player = nil
                _playerViewController?.player = nil
            }
            guard onVideoExternalPlaybackChange != nil else { return }
            onVideoExternalPlaybackChange?(["isExternalPlaybackActive": NSNumber(value: _player.isExternalPlaybackActive),
                                            "target": reactTag as Any])
        #endif
    }

    func handleViewControllerOverlayViewFrameChange(overlayView _: UIView, change: NSKeyValueObservedChange<CGRect>) {
        let oldRect = change.oldValue
        let newRect = change.newValue

        guard let bounds = RCTVideoUtils.getCurrentWindow()?.bounds else { return }

        if !oldRect!.equalTo(newRect!) {
            // https://github.com/TheWidlarzGroup/react-native-video/issues/3085#issuecomment-1557293391
            if newRect!.equalTo(bounds) {
                RCTLog("in fullscreen")
                if !_fullscreenUncontrolPlayerPresented {
                    _fullscreenUncontrolPlayerPresented = true

                    self.onVideoFullscreenPlayerWillPresent?(["target": self.reactTag as Any])
                    self.onVideoFullscreenPlayerDidPresent?(["target": self.reactTag as Any])
                }
            } else {
                NSLog("not fullscreen")
                if _fullscreenUncontrolPlayerPresented {
                    _fullscreenUncontrolPlayerPresented = false

                    self.onVideoFullscreenPlayerWillDismiss?(["target": self.reactTag as Any])
                    self.onVideoFullscreenPlayerDidDismiss?(["target": self.reactTag as Any])
                }
            }

            self.reactViewController().view.frame = bounds
            self.reactViewController().view.setNeedsLayout()
        }
    }

    @objc
    func handleDidFailToFinishPlaying(notification: NSNotification!) {
        guard onVideoError != nil else { return }

        let error: NSError! = notification.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? NSError
        onVideoError?(
            [
                "error": [
                    "code": NSNumber(value: (error as NSError).code),
                    "localizedDescription": error.localizedDescription ?? "",
                    "localizedFailureReason": (error as NSError).localizedFailureReason ?? "",
                    "localizedRecoverySuggestion": (error as NSError).localizedRecoverySuggestion ?? "",
                    "domain": (error as NSError).domain,
                ],
                "target": reactTag,
            ]
        )
    }

    @objc
    func handlePlaybackStalled(notification _: NSNotification!) {
        onPlaybackStalled?(["target": reactTag as Any])
        _playbackStalled = true
    }

    @objc
    func handlePlayerItemDidReachEnd(notification: NSNotification!) {
        if !_repeat, notification.object as? AVPlayerItem == _player?.currentItem {
            _contentReachedEnd = true
        }
        sendProgressUpdate(didEnd: true)
        onVideoEnd?(["target": reactTag as Any])
        #if RNUSE_GOOGLE_IMA
            if notification.object as? AVPlayerItem == _player?.currentItem {
                _imaAdsManager.getAdsLoader()?.contentComplete()
            }
        #endif
        if _repeat {
            let item: AVPlayerItem! = notification.object as? AVPlayerItem

            item.seek(
                to: _source?.cropStart != nil ? CMTime(value: _source!.cropStart!, timescale: 1000) : CMTime.zero,
                toleranceBefore: CMTime.zero,
                toleranceAfter: CMTime.zero,
                completionHandler: { [weak self] _ in
                    guard let self else { return }
                    self.applyModifiers()
                }
            )
        } else {
            _playerObserver.removePlayerTimeObserver()
        }
    }

    @objc
    func handleAVPlayerAccess(notification: NSNotification!) {
        // Bail out only if no consumer is subscribed to either event.
        guard onVideoBandwidthUpdate != nil || onVideoPlaybackMetrics != nil else { return }

        guard let accessLog = (notification.object as? AVPlayerItem)?.accessLog() else {
            return
        }

        guard let lastEvent = accessLog.events.last else { return }

        // Existing event, unchanged shape for backward-compatibility.
        if onVideoBandwidthUpdate != nil {
            onVideoBandwidthUpdate?(["bitrate": lastEvent.observedBitrate, "target": reactTag])
        }

        // PLAYER-195: QoE telemetry. trackId intentionally omitted (no stable HLS rendition id
        // on AVFoundation, String on Android) — width/height carry the selected rendition.
        // Byte/frame counts are aggregated over the whole access log -> session-cumulative,
        // matching Android. Cadence = one AVPlayerItemNewAccessLogEntry (~1/s, per HLS segment);
        // Android emits per BandwidthMeter sample (sub-second). Consumers tolerate/decimate.
        if onVideoPlaybackMetrics != nil {
            let totalBytes = accessLog.events.reduce(0.0) { $0 + Double(max(0, $1.numberOfBytesTransferred)) }
            let droppedFrames = accessLog.events.reduce(0) { $0 + max(0, $1.numberOfDroppedVideoFrames) }
            let size = _playerItem?.presentationSize ?? .zero
            let fps = currentSelectedVideoTrackNominalFrameRate()
            onVideoPlaybackMetrics?([
                "bitrate": lastEvent.indicatedBitrate,
                "throughput": lastEvent.observedBitrate,
                "framesPerSecond": fps,
                "droppedFrames": droppedFrames,
                "totalBytesTransferred": totalBytes,
                "width": Float(size.width),
                "height": Float(size.height),
                "target": reactTag,
            ])
        }
    }

    // PLAYER-195: nominal frame rate of the currently enabled video track, 0 if unavailable.
    private func currentSelectedVideoTrackNominalFrameRate() -> Float {
        guard let tracks = _player?.currentItem?.tracks else { return 0 }
        for track in tracks where track.isEnabled {
            if let assetTrack = track.assetTrack, assetTrack.mediaType == .video {
                return assetTrack.nominalFrameRate
            }
        }
        return 0
    }

    func handleTracksChange(playerItem _: AVPlayerItem, change _: NSKeyValueObservedChange<[AVPlayerItemTrack]>) {
        // Skip entirely during ad playback: IMA triggers a KVO change on .tracks when it takes
        // control of the AVPlayer. Emitting onTextTracks/onAudioTracks during the ad would expose
        // ad-specific tracks to JS, and re-applying content criteria would freeze the ad.
        guard !_adPlaying else {
            debugPrint("[RCTVideo] handleTracksChange - Skipping during ad playback")
            return
        }

        // Fix G (trigger B): handleTracksChange fires (item loaded its tracks) but setTextTracks
        // was already called before the KVO fired — _textTracks is populated but the item is still
        // a plain 2-track MP4 (no composition). The .readyToPlay guard is omitted for the same
        // reason as trigger A: readyToPlay fires after this KVO callback.
        // tracks.count > 0 is guaranteed here (the KVO fired because tracks changed).
        if !_isRebuildingComposition,
           let textTracks = _textTracks, !textTracks.isEmpty,
           !_adPlaying,
           let currentItem = _player?.currentItem,
           !(currentItem.asset is AVMutableComposition),
           currentItem.tracks.count > 0,
           currentItem.tracks.count <= 2 {
            _isRebuildingComposition = true
            debugPrint("[RCTVideo] handleTracksChange - Fix G: rebuilding as composition (\(currentItem.tracks.count) tracks → adding \(textTracks.count) sideloaded text tracks)")
            let asset = currentItem.asset
            let sourceUri = _source?.uri ?? ""
            Task { [weak self] in
                guard let self, !self._adPlaying else {
                    self?._isRebuildingComposition = false
                    return
                }
                let playerItem = await self.playerItemPrepareText(asset: asset, assetOptions: nil, uri: sourceUri)
                // Double-check: abort if an ad started while VTTs were downloading.
                guard !self._adPlaying else {
                    self._isRebuildingComposition = false
                    return
                }
                // Fix I: same as trigger A — use source original position, not currentTime.
                if self._startPosition < 0, self._savedStartPositionSeconds >= 0 {
                    self._startPosition = self._savedStartPositionSeconds
                }
                // CRITICAL: keep _playerItem in sync so any restore path uses the composition.
                self._playerItem = playerItem
                self._player?.replaceCurrentItem(with: playerItem)
                self._isRebuildingComposition = false
                // Fix J: always apply subtitle criteria (nil = accessibility auto-selection).
                self.setSelectedTextTrack(self._selectedTextTrackCriteria)
            }
            // Skip criteria re-application now; handleTracksChange will fire again after replaceCurrentItem.
            return
        }

        if onTextTracks != nil {
            Task {
                let textTracks = await RCTVideoUtils.getTextTrackInfo(self._player)
                self.onTextTracks?(["textTracks": self._textTracks?.compactMap { $0.json } ?? textTracks.compactMap(\.json)])
            }
        }

        if onAudioTracks != nil {
            Task {
                let audioTracks = await RCTVideoUtils.getAudioTrackInfo(self._player)
                self.onAudioTracks?(["audioTracks": audioTracks])
            }
        }

        // Re-apply selected audio and text tracks when tracks become available.
        // This fixes the race condition where initial track selection fails because
        // media selection groups weren't ready yet.
        debugPrint("[RCTVideo] handleTracksChange - Re-applying track selections. AudioCriteria: \(_selectedAudioTrackCriteria?.type ?? "nil"), TextCriteria: \(_selectedTextTrackCriteria?.type ?? "nil")")
        if _selectedAudioTrackCriteria != nil {
            setSelectedAudioTrack(_selectedAudioTrackCriteria)
        }
        if _selectedTextTrackCriteria != nil {
            setSelectedTextTrack(_selectedTextTrackCriteria)
        }
    }

    func handleLegibleOutput(strings: [NSAttributedString]) {
        debugPrint("[RCTVideo] handleLegibleOutput received \(strings.count) strings: \(strings.map { $0.string.prefix(50) })")
        guard onTextTrackDataChanged != nil else { return }

        if let subtitles = strings.first {
            self.onTextTrackDataChanged?(["subtitleTracks": subtitles.string])
        }
    }

    @objc
    func getCurrentPlaybackTime(_ resolve: @escaping RCTPromiseResolveBlock, _ reject: @escaping RCTPromiseRejectBlock) {
        if let player = _playerItem {
            let currentTime = RCTLiveTimeBase.toWindowTime(
                Double(RCTVideoUtils.getCurrentTime(playerItem: player)),
                windowStart: liveWindowStart(player)
            )
            resolve(Float(currentTime))
        } else {
            reject("PLAYER_NOT_AVAILABLE", "Player is not initialized.", nil)
        }
    }

    // Workaround for #3418 - https://github.com/TheWidlarzGroup/react-native-video/issues/3418#issuecomment-2043508862
    @objc
    func setOnClick(_: Any) {}
}
