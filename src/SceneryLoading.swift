import AppKit
import ImageIO
import WebKit

enum SceneryOpeningFrames {
    private static let cache: NSCache<NSString, CGImage> = {
        let cache = NSCache<NSString, CGImage>()
        cache.totalCostLimit = 16 * 1024 * 1024
        return cache
    }()
    private static let decoder = DispatchQueue(label: "local.wangyuan.opening-frames", qos: .utility)

    static func preload(_ scene: BreakScenery) {
        decoder.async { _ = image(for: scene) }
    }

    static func image(for scene: BreakScenery) -> CGImage? {
        let key = scene.rawValue as NSString
        if let image = cache.object(forKey: key) { return image }
        guard let url = Bundle.main.url(forResource: scene.rawValue, withExtension: "jpg", subdirectory: "首帧"),
              let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
        else { return nil }
        cache.setObject(image, forKey: key, cost: image.bytesPerRow * image.height)
        return image
    }
}

@MainActor final class SceneryPage: WKWebView, WKNavigationDelegate {
    private static let localStore = WKWebsiteDataStore.nonPersistent()
    let scene: BreakScenery
    private(set) var isPrepared = false
    private(set) var failed = false
    private var playing = false
    private var discarded = false
    private var retried = false
    private var navigationID = 0
    private var presentationID = 0
    private var viewport = SceneViewport()
    private var sendingViewport = false
    private var queuedHover: AnimalPointer?
    private var sendingHover = false
    private var onFirstFrame: (() -> Void)?
    private var openingTime: (() -> Double?)?

    init(scene: BreakScenery, size: CGSize) {
        self.scene = scene
        let config = WKWebViewConfiguration()
        config.websiteDataStore = Self.localStore
        config.userContentController.addUserScript(WKUserScript(
            source: "window.wangyuanNativeViewer=true;window.wangyuanScenePlaying=false;",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        super.init(frame: CGRect(origin: .zero, size: size), configuration: config)
        underPageBackgroundColor = NSColor(srgbRed: 0.71, green: 0.79, blue: 0.77, alpha: 1)
        autoresizingMask = [.width, .height]
        navigationDelegate = self
        loadScene()
    }

    required init?(coder: NSCoder) { nil }

    private func loadScene() {
        navigationID += 1
        sendingViewport = false
        queuedHover = nil
        sendingHover = false
        isPrepared = false
        guard let resources = Bundle.main.resourceURL,
              let url = Bundle.main.url(forResource: scene.rawValue, withExtension: "html") else { failed = true; return }
        failed = false
        loadFileURL(url, allowingReadAccessTo: resources)
    }

    private func loadFailed() {
        isPrepared = false
        failed = true
        if playing && !retried && !discarded {
            retried = true
            loadScene()
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let id = navigationID
        callAsyncJavaScript("""
            if (!window.sceneReady) return false;
            await window.sceneReady;
            return ['spatial','canvas'].includes(document.documentElement.dataset.renderer);
            """, arguments: [:], in: nil, in: .page) { [weak self] result in
            guard let self, !self.discarded, self.navigationID == id else { return }
            guard case .success(let value) = result, value as? Bool == true else { self.loadFailed(); return }
            self.isPrepared = true
            if self.playing { self.presentFrame() }
            else if self.viewport != SceneViewport() { self.sendViewport() }
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { loadFailed() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { loadFailed() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        navigationID += 1
        loadFailed()
    }

    func sendAnimalPointer(_ event: AnimalPointer) {
        guard scene == .lake, isPrepared, playing, !discarded,
              event.point.x.isFinite, event.point.y.isFinite else { return }
        let js = "window.wangyuanAnimalPointer?.('\(event.kind.rawValue)',\(event.point.x),\(event.point.y),\(NSEvent.doubleClickInterval * 1000))"
        if event.kind != .hover {
            queuedHover = nil
            evaluateJavaScript(js, completionHandler: nil)
            return
        }
        if sendingHover { queuedHover = event; return }
        sendingHover = true
        let nav = navigationID
        evaluateJavaScript(js) { [weak self] _, _ in
            guard let self, nav == self.navigationID else { return }
            self.sendingHover = false
            if let next = self.queuedHover {
                self.queuedHover = nil
                self.sendAnimalPointer(next)
            }
        }
    }

    func setViewport(_ next: SceneViewport) {
        guard viewport != next else { return }
        viewport = next
        if isPrepared { sendViewport() }
    }

    private func sendViewport() {
        guard !sendingViewport else { return }
        let sent = viewport, navigation = navigationID
        sendingViewport = true
        evaluateJavaScript("window.wangyuanViewport.set(\(sent.zoom),\(sent.x),\(sent.y),true)") { [weak self] _, _ in
            guard let self, !self.discarded, self.navigationID == navigation else { return }
            self.sendingViewport = false
            if self.isPrepared && self.viewport != sent { self.sendViewport() }
        }
    }

    func play(at view: SceneViewport, openingTime: (() -> Double?)? = nil, onFirstFrame: @escaping () -> Void) {
        presentationID += 1
        viewport = view
        self.openingTime = openingTime
        self.onFirstFrame = onFirstFrame
        playing = true
        retried = false
        if failed { retried = true; loadScene() }
        else if isPrepared { presentFrame() }
    }

    private func presentFrame() {
        let id = presentationID, nav = navigationID
        callAsyncJavaScript("""
            if (document.documentElement.dataset.renderer === 'spatial') {
              const gl = document.querySelector('canvas')?.getContext('webgl2');
              if (!gl || gl.isContextLost()) throw new Error('Scene graphics context expired');
            }
            window.wangyuanViewport.set(zoom, x, y);
            window.wangyuanSetScenePlaying(true, sourceTime);
            await new Promise(done => {
              const timeout = setTimeout(done, 140);
              requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(timeout); done(); }));
            });
            return true;
            """, arguments: ["zoom": viewport.zoom, "x": viewport.x, "y": viewport.y, "sourceTime": openingTime?() ?? 0], in: nil, in: .page) { [weak self] result in
            guard let self, !self.discarded, self.playing, self.presentationID == id, self.navigationID == nav else { return }
            guard case .success = result else { self.loadFailed(); return }
            let notify = self.onFirstFrame
            self.openingTime = nil
            self.onFirstFrame = nil
            notify?()
        }
    }

    func park() {
        queuedHover = nil
        presentationID += 1
        openingTime = nil
        onFirstFrame = nil
        playing = false
        viewport = SceneViewport()
        if isPrepared {
            evaluateJavaScript("window.wangyuanSetScenePlaying(false);window.wangyuanViewport.set(1,.5,.5)", completionHandler: nil)
        }
        removeFromSuperview()
        layer?.removeAllAnimations()
        alphaValue = 1
    }

    func discard() {
        queuedHover = nil
        discarded = true
        openingTime = nil
        onFirstFrame = nil
        if playing && isPrepared {
            evaluateJavaScript("window.wangyuanSetScenePlaying(false)", completionHandler: nil)
        }
        navigationDelegate = nil
        stopLoading()
        removeFromSuperview()
    }
}

// Keep one predicted scene. Preloading neither opens a window nor advances the rotation.
@MainActor final class SceneryBuffer {
    static let shared = SceneryBuffer()
    private var standby: SceneryPage?
    private var wanted: BreakScenery?
    private var pending: DispatchWorkItem?
    private let pressure = DispatchSource.makeMemoryPressureSource(eventMask: [.warning, .critical], queue: .main)

    private init() {
        pressure.setEventHandler { [weak self] in self?.clear() }
        pressure.resume()
    }

    private func clear() {
        pending?.cancel()
        pending = nil
        wanted = nil
        standby?.discard()
        standby = nil
    }

    func prepare(_ scene: BreakScenery, size: CGSize) {
        if wanted == scene, pending != nil || standby?.failed == false { return }
        clear()
        wanted = scene
        SceneryOpeningFrames.preload(scene)
        // Give the main window its first turn, and allow a closing player to return its page.
        let job = DispatchWorkItem { [weak self] in
            guard let self, self.wanted == scene, self.standby == nil else { return }
            self.pending = nil
            self.standby = SceneryPage(scene: scene, size: size)
        }
        pending = job
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08, execute: job)
    }

    func take(_ scene: BreakScenery, size: CGSize) -> SceneryPage {
        let page = standby
        standby = nil
        clear()
        if let page, page.scene == scene, !page.failed { return page }
        page?.discard()
        return SceneryPage(scene: scene, size: size)
    }

    func release(_ page: SceneryPage) {
        guard wanted == page.scene, !page.failed else { page.discard(); return }
        if let standby, standby.isPrepared && !page.isPrepared { page.discard(); return }
        pending?.cancel()
        pending = nil
        standby?.discard()
        page.park()
        standby = page
    }
}
