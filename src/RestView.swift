import SwiftUI
import Combine
import QuartzCore

private struct WebScenery: NSViewRepresentable {
    let first: BreakScenery
    let next: BreakScenery?
    let endsAt: Date
    let onSceneChange: (BreakScenery) -> Void

    let display: RestDisplay

    func makeNSView(context: Context) -> SceneryPlayer {
        SceneryPlayer(first: first, next: next, endsAt: endsAt, onSceneChange: onSceneChange)
    }

    func updateNSView(_ view: SceneryPlayer, context: Context) { view.observe(display) }

    static func dismantleNSView(_ view: SceneryPlayer, coordinator: ()) {
        view.stop()
    }
}

private final class OpeningSceneryView: NSView {
    let image: CGImage?
    var viewport = SceneViewport() { didSet { needsDisplay = true; needsLayout = true } }
    private var film: WYLakePlayer?
    var sourceTime: Double? {
        guard let film, film.sceneTime >= 0 else { return nil }
        return film.sceneTime
    }

    func animateLake() {
        guard film == nil, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion,
              let directory = LakeDesktop.movieDirectory else { return }
        let player = WYLakePlayer(frame: bounds, directory: directory)
        film = player
        addSubview(player)
        needsLayout = true
        player.play()
    }

    override func layout() {
        super.layout()
        let z = viewport.zoom
        let dx = bounds.width * (0.5 - viewport.x*z)
        let dy = bounds.height * (0.5 - (1-viewport.y)*z)
        film?.frame = CGRect(x: dx, y: dy, width: bounds.width*z, height: bounds.height*z)
    }

    init(scene: BreakScenery) {
        image = SceneryOpeningFrames.image(for: scene)
        super.init(frame: .zero)
        wantsLayer = true
        autoresizingMask = [.width, .height]
    }

    required init?(coder: NSCoder) { nil }

    override func draw(_ dirtyRect: NSRect) {
        guard let image, let context = NSGraphicsContext.current?.cgContext else {
            NSColor(srgbRed: 0.71, green: 0.79, blue: 0.77, alpha: 1).setFill()
            dirtyRect.fill()
            return
        }
        let w = CGFloat(image.width), h = CGFloat(image.height)
        let scale = max(bounds.width / w, bounds.height / h) * viewport.zoom
        let cx = bounds.midX + (0.5 - viewport.x) * bounds.width * viewport.zoom
        let cy = bounds.midY + (viewport.y - 0.5) * bounds.height * viewport.zoom
        context.interpolationQuality = .high
        context.draw(image, in: CGRect(x: cx - w * scale / 2, y: cy - h * scale / 2,
                                       width: w * scale, height: h * scale))
    }
}

private final class SceneryPlayer: NSView {
    private static let fadeDuration: TimeInterval = 3
    private let first: BreakScenery
    private let next: BreakScenery?
    private let endsAt: Date
    private let fadeStart: Date
    private let onSceneChange: (BreakScenery) -> Void
    private var opening: OpeningSceneryView?
    private var outgoing: SceneryPage?
    private var incoming: SceneryPage?
    private var pending: DispatchWorkItem?
    private var viewport = SceneViewport()
    private weak var observedDisplay: RestDisplay?
    private var viewportSubscription: AnyCancellable?
    private var pointerSubscription: AnyCancellable?
    private var stopped = false

    init(first: BreakScenery, next: BreakScenery?, endsAt: Date, onSceneChange: @escaping (BreakScenery) -> Void) {
        self.first = first
        self.next = next
        self.endsAt = endsAt
        self.onSceneChange = onSceneChange
        fadeStart = endsAt.addingTimeInterval(-(WorkClock.restSeconds + Self.fadeDuration) / 2)
        super.init(frame: .zero)
        wantsLayer = true
        let preview = OpeningSceneryView(scene: first)
        preview.frame = bounds
        opening = preview
        addSubview(preview)
    }

    required init?(coder: NSCoder) { nil }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        guard !stopped, window != nil, outgoing == nil else { return }
        // Let AppKit commit the native opening frame before a cold WebKit allocation.
        DispatchQueue.main.async { [weak self] in
            guard let self, !self.stopped, self.window != nil, self.outgoing == nil, Date() < self.endsAt else { return }
            self.start()
        }
    }

    private func start() {
        let initialSize = bounds.isEmpty ? window?.frame.size ?? CGSize(width: 960, height: 540) : bounds.size
        let page = SceneryBuffer.shared.take(first, size: initialSize)
        outgoing = page
        page.frame = bounds
        addSubview(page, positioned: .below, relativeTo: opening)
        if first == .lake && !page.isPrepared { opening?.animateLake() }
        page.play(at: viewport, openingTime: { [weak self] in self?.opening?.sourceTime }) { [weak self, weak page] in
            guard let self, let page, self.outgoing === page, let preview = self.opening else { return }
            NSAnimationContext.runAnimationGroup { context in
                context.duration = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0 : 0.16
                preview.animator().alphaValue = 0
            } completionHandler: { [weak self, weak preview] in
                preview?.removeFromSuperview()
                if self?.opening === preview { self?.opening = nil }
            }
        }
        if let next {
            schedule(at: fadeStart.addingTimeInterval(-4)) { [weak self] in self?.prepareFollowing(next) }
        }
    }

    private func schedule(at date: Date, _ action: @escaping () -> Void) {
        pending?.cancel()
        let job = DispatchWorkItem(block: action)
        pending = job
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, date.timeIntervalSinceNow), execute: job)
    }

    private func prepareFollowing(_ scene: BreakScenery) {
        guard !stopped, window != nil, let outgoing, Date() < endsAt else { return }
        let page = SceneryPage(scene: scene, size: bounds.size)
        incoming = page
        page.frame = bounds
        addSubview(page, positioned: .below, relativeTo: outgoing)
        page.setViewport(viewport)
        schedule(at: fadeStart) { [weak self] in self?.dissolve() }
    }

    private func dissolve() {
        guard !stopped, window != nil, let incoming, let outgoing, Date() < endsAt else { return }
        incoming.play(at: viewport) { [weak self, weak incoming, weak outgoing] in
            guard let self, let incoming, let outgoing, self.incoming === incoming, Date() < self.endsAt else { return }
            self.onSceneChange(incoming.scene)
            NSAnimationContext.runAnimationGroup { context in
                context.duration = Self.fadeDuration
                context.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
                outgoing.animator().alphaValue = 0
                self.opening?.animator().alphaValue = 0
            } completionHandler: { [weak self, weak outgoing, weak incoming] in
                guard let self, let incoming, let outgoing, self.incoming === incoming, self.outgoing === outgoing else { return }
                self.opening?.removeFromSuperview()
                self.opening = nil
                self.outgoing = incoming
                self.incoming = nil
                SceneryBuffer.shared.release(outgoing)
            }
        }
    }

    func observe(_ display: RestDisplay) {
        guard observedDisplay !== display else { return }
        observedDisplay = display
        pointerSubscription = display.animalPointer.sink { [weak self] event in
            self?.outgoing?.sendAnimalPointer(event)
            self?.incoming?.sendAnimalPointer(event)
        }
        viewportSubscription = display.viewportChanges.sink { [weak self] in self?.setViewport($0) }
    }

    private func setViewport(_ next: SceneViewport) {
        guard viewport != next else { return }
        viewport = next
        opening?.viewport = next
        outgoing?.setViewport(next)
        incoming?.setViewport(next)
    }

    func stop() {
        stopped = true
        viewportSubscription = nil
        pointerSubscription = nil
        pending?.cancel()
        pending = nil
        if let outgoing { SceneryBuffer.shared.release(outgoing) }
        if let incoming { SceneryBuffer.shared.release(incoming) }
        outgoing = nil
        incoming = nil
        opening?.removeFromSuperview()
        opening = nil
    }
}

struct RestView: View {
    let scene: BreakScenery
    let next: BreakScenery?
    let endsAt: Date
    let onSceneChange: (BreakScenery) -> Void
    let onFinish: () -> Void

    @ObservedObject var display = RestDisplay()

    private func iconButton(_ symbol: String, _ title: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.system(size: 13, weight: .semibold))
                .frame(width: 32, height: 32).contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityLabel(title).help(title)
    }

    var body: some View {
        GeometryReader { area in
            let compact = area.size.width < 540
            ZStack {
                WebScenery(first: scene, next: next, endsAt: endsAt, onSceneChange: onSceneChange, display: display)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                    .frame(width: area.size.width, height: area.size.height)
                PhotoGestureSurface(display: display)
                    .frame(width: area.size.width, height: area.size.height)
                    .accessibilityHidden(true)
            }
            .overlay(alignment: .topTrailing) {
                HStack(spacing: 1) {
                    iconButton("minus", "缩小") { display.step(-1) }.disabled(display.viewport.zoom <= 1)
                    Button { display.setZoom(1) } label: {
                        Image(systemName: "arrow.counterclockwise")
                            .font(.system(size: 13, weight: .semibold))
                            .frame(width: 32, height: 32).contentShape(Rectangle())
                    }.buttonStyle(.plain).accessibilityLabel("还原为 100%")
                        .accessibilityValue("\(Int((display.viewport.zoom*100).rounded()))%")
                        .help("当前 \(Int((display.viewport.zoom*100).rounded()))%，点击还原。双指捏合缩放，滑动或拖动平移。")
                    iconButton("plus", "放大") { display.step(1) }.disabled(display.viewport.zoom >= SceneViewport.maximumZoom)
                    Rectangle().fill(.white.opacity(0.32)).frame(width: 1,height: 15).padding(.horizontal, 3)
                    iconButton(display.isFullScreen ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right",
                               display.isFullScreen ? "退出全屏（Esc）" : "全屏观看", display.toggleFullScreen)
                    iconButton("xmark", "结束这次休息", onFinish)
                }
                .padding(4).foregroundStyle(.white)
                .background(Capsule().fill(Color.black.opacity(0.60)))
                .padding(.horizontal, compact ? 12 : 16)
                .padding(.top, (compact ? 12 : 16) + display.topInset)
            }
            .clipShape(RoundedRectangle(cornerRadius: display.isFullScreen ? 0 : (compact ? 14 : 20), style: .continuous))
        }
    }
}
