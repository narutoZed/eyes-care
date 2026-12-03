import AppKit
import Combine
import SwiftUI

struct SceneViewport: Equatable {
    static let maximumZoom = 10.0
    var zoom = 1.0
    var x = 0.5
    var y = 0.5

    init(zoom: Double = 1, x: Double = 0.5, y: Double = 0.5) {
        self.zoom = min(Self.maximumZoom, max(1, zoom))
        let margin = 0.5 / self.zoom
        self.x = min(1-margin, max(margin,x))
        self.y = min(1-margin, max(margin,y))
    }
}

struct AnimalPointer {
    enum Kind: String { case hover, tap, leave }
    let kind: Kind
    let point: CGPoint
}

@MainActor final class RestDisplay: ObservableObject {
    let animalPointer = PassthroughSubject<AnimalPointer, Never>()
    private let views = CurrentValueSubject<SceneViewport, Never>(SceneViewport())
    var viewport: SceneViewport { views.value }
    var viewportChanges: AnyPublisher<SceneViewport, Never> { views.eraseToAnyPublisher() }

    private func updateViewport(_ next: SceneViewport) {
        guard next != viewport else { return }
        // The native toolbar depends only on the lens. Pan directly to the player.
        if next.zoom != viewport.zoom { objectWillChange.send() }
        views.send(next)
    }
    @Published private(set) var isFullScreen = false
    weak var panel: NSPanel?
    private var originalFrame: NSRect?
    private var originalLevel: NSWindow.Level = .statusBar
    private let stops = [1.0, 1.25, 1.5, 2, 3, 4, 6, 8, SceneViewport.maximumZoom]

    func setZoom(_ value: Double) {
        updateViewport(SceneViewport(zoom: value, x: viewport.x, y: viewport.y))
    }

    // Resolve the content point under the old centroid, then place it under the new one.
    // Incremental deltas allow immediate reversal even after reaching either limit.
    func transform(by factor: CGFloat, from previous: CGPoint, to current: CGPoint) {
        guard factor.isFinite, factor > 0, previous.x.isFinite, previous.y.isFinite,
              current.x.isFinite, current.y.isFinite else { return }
        let v = viewport
        let zoom = min(SceneViewport.maximumZoom, max(1, v.zoom * factor))
        let next = SceneViewport(zoom: zoom,
                                 x: v.x + (previous.x - 0.5)/v.zoom - (current.x - 0.5)/zoom,
                                 y: v.y + (previous.y - 0.5)/v.zoom - (current.y - 0.5)/zoom)
        updateViewport(next)
    }

    func step(_ direction: Int) {
        let next = direction > 0
            ? stops.first { $0 > viewport.zoom + 0.001 }
            : stops.last { $0 < viewport.zoom - 0.001 }
        if let next { setZoom(next) }
    }

    func pan(from start: SceneViewport, by delta: CGSize, in size: CGSize) {
        guard size.width > 0, size.height > 0, start.zoom > 1 else { return }
        let next = SceneViewport(zoom: start.zoom,
                                 x: start.x - delta.width / (size.width * start.zoom),
                                 y: start.y - delta.height / (size.height * start.zoom))
        updateViewport(next)
    }

    var topInset: CGFloat { isFullScreen ? (panel?.screen?.safeAreaInsets.top ?? 0) : 0 }

    func toggleFullScreen() {
        guard let panel, let screen = panel.screen ?? NSScreen.main else { return }
        if isFullScreen, let saved = originalFrame {
            isFullScreen = false
            panel.level = originalLevel
            panel.setFrame(panel.constrainFrameRect(saved, to: screen), display: true)
            originalFrame = nil
        } else {
            originalFrame = panel.frame
            originalLevel = panel.level
            isFullScreen = true
            panel.level = NSWindow.Level(rawValue: NSWindow.Level.statusBar.rawValue + 1)
            panel.setFrame(screen.frame, display: true)
            panel.makeKeyAndOrderFront(nil)
        }
    }
}

// A flipped AppKit view gives the native trackpad and the web camera the same
// top-left coordinate system, including on macOS 13.
struct PhotoGestureSurface: NSViewRepresentable {
    let display: RestDisplay

    func makeNSView(context: Context) -> PhotoInputView {
        let view = PhotoInputView()
        view.display = display
        view.setAccessibilityElement(false)
        return view
    }

    func updateNSView(_ view: PhotoInputView, context: Context) { view.display = display }
}

final class PhotoInputView: NSView {
    weak var display: RestDisplay?
    private var lastPinch: CGPoint?
    private var lastDrag: CGPoint?
    private var tracking: NSTrackingArea?
    private var clickOrigin: CGPoint?

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let tracking { removeTrackingArea(tracking) }
        let area = NSTrackingArea(rect: .zero,
            options: [.inVisibleRect, .activeAlways, .mouseMoved, .mouseEnteredAndExited],
            owner: self, userInfo: nil)
        addTrackingArea(area)
        tracking = area
    }

    private func clearInterest() {
        clickOrigin = nil
        display?.animalPointer.send(AnimalPointer(kind: .leave, point: .zero))
    }

    override func mouseEntered(with event: NSEvent) { mouseMoved(with: event) }
    override func mouseMoved(with event: NSEvent) {
        guard lastDrag == nil, window?.isVisible == true else { return }
        display?.animalPointer.send(AnimalPointer(kind: .hover, point: location(event)))
    }
    override func mouseExited(with event: NSEvent) { clearInterest() }
    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    private func location(_ event: NSEvent) -> CGPoint {
        let p = convert(event.locationInWindow, from: nil)
        return CGPoint(x: p.x / max(1, bounds.width), y: p.y / max(1, bounds.height))
    }

    override func magnify(with event: NSEvent) {
        clearInterest()
        let point = location(event)
        if event.phase == .began { lastPinch = nil }
        if event.phase != .cancelled {
            display?.transform(by: max(0.01, 1 + event.magnification), from: lastPinch ?? point, to: point)
        }
        lastPinch = event.phase == .ended || event.phase == .cancelled ? nil : point
    }

    override func smartMagnify(with event: NSEvent) {
        clearInterest()
        toggleZoom(at: location(event))
    }

    private func toggleZoom(at point: CGPoint) {
        guard let display else { return }
        let target = display.viewport.zoom > 1.01 ? 1.0 : 2.5
        display.transform(by: target/display.viewport.zoom, from: point, to: point)
    }

    override func scrollWheel(with event: NSEvent) {
        clearInterest()
        guard let display else { return }
        if event.hasPreciseScrollingDeltas && !event.modifierFlags.contains(.control) {
            display.pan(from: display.viewport,
                        by: CGSize(width: event.scrollingDeltaX, height: event.scrollingDeltaY), in: bounds.size)
        } else {
            let delta = event.scrollingDeltaY * (event.hasPreciseScrollingDeltas ? 0.012 : 0.10)
            let p = location(event)
            display.transform(by: exp(min(1, max(-1, delta))), from: p, to: p)
        }
    }

    override func mouseDown(with event: NSEvent) {
        let p = location(event)
        clearInterest()
        if event.clickCount == 1 { clickOrigin = event.locationInWindow }
        lastDrag = p
        if event.clickCount == 2 { toggleZoom(at: p) }
    }
    override func mouseDragged(with event: NSEvent) {
        if let start = clickOrigin, hypot(event.locationInWindow.x - start.x, event.locationInWindow.y - start.y) > 4 {
            clickOrigin = nil
        }
        let p = location(event)
        if let previous = lastDrag { display?.transform(by: 1, from: previous, to: p) }
        lastDrag = p
    }
    override func mouseUp(with event: NSEvent) {
        defer {
            lastDrag = nil
            clickOrigin = nil
        }
        guard let start = clickOrigin, event.clickCount == 1,
              hypot(event.locationInWindow.x - start.x, event.locationInWindow.y - start.y) <= 4 else { return }
        display?.animalPointer.send(AnimalPointer(kind: .tap, point: location(event)))
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        clearInterest()
        lastDrag = nil
        lastPinch = nil
        if let panel = window as? RestPanel {
            panel.acceptsMouseMovedEvents = true
            panel.initialFirstResponder = self
            panel.makeFirstResponder(self)
        }
    }
}

final class RestPanel: NSPanel {
    let display = RestDisplay()
    override var canBecomeKey: Bool { true }

    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
        if display.isFullScreen, let screen { return screen.frame }
        return super.constrainFrameRect(frameRect, to: screen)
    }

    override func cancelOperation(_ sender: Any?) {
        if display.isFullScreen { display.toggleFullScreen() } else { super.cancelOperation(sender) }
    }

    override func keyDown(with event: NSEvent) {
        if event.keyCode == 53 && display.isFullScreen { display.toggleFullScreen(); return }
        guard event.modifierFlags.intersection([.control, .option]).isEmpty else { super.keyDown(with: event); return }
        switch event.charactersIgnoringModifiers?.lowercased() {
        case "+", "=": display.step(1)
        case "-": display.step(-1)
        case "0": display.setZoom(1)
        case "f": display.toggleFullScreen()
        default: super.keyDown(with: event)
        }
    }
}
