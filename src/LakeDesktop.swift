import AppKit
import SwiftUI

@MainActor final class LakeDesktop: ObservableObject {
    static let shared = LakeDesktop()
    @Published private(set) var enabled = false
    private var windows: [NSWindow] = []
    private let key = "lakeLiveWallpaper"
    private var sleeping = false
    private var tokens: [(NotificationCenter, NSObjectProtocol)] = []

    static var saverURL: URL? {
        Bundle.main.builtInPlugInsURL?.appendingPathComponent("望远山湖.saver", isDirectory: true)
    }
    static var movieDirectory: URL? {
        saverURL.flatMap { Bundle(url: $0)?.resourceURL }
    }

    func restore() {
        guard tokens.isEmpty else { return }
        observe(NotificationCenter.default, NSApplication.didChangeScreenParametersNotification) { if self.enabled { self.rebuild() } }
        let workspace = NSWorkspace.shared.notificationCenter
        observe(workspace, NSWorkspace.screensDidSleepNotification) { self.sleeping = true; self.updatePlayback() }
        observe(workspace, NSWorkspace.screensDidWakeNotification) { self.sleeping = false; self.updatePlayback() }
        observe(NotificationCenter.default, NSWindow.didChangeOcclusionStateNotification) { self.updatePlayback() }
        if UserDefaults.standard.bool(forKey: key) { setEnabled(true) }
    }

    private func observe(_ center: NotificationCenter, _ name: Notification.Name, _ action: @escaping @MainActor () -> Void) {
        let token = center.addObserver(forName: name, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { action() }
        }
        tokens.append((center, token))
    }

    func setEnabled(_ value: Bool) {
        guard !value || Self.movieDirectory != nil else { return }
        enabled = value
        UserDefaults.standard.set(value, forKey: key)
        rebuild()
    }

    private func rebuild() {
        for window in windows {
            (window.contentView as? WYLakePlayer)?.pause()
            window.orderOut(nil)
        }
        windows.removeAll()
        guard enabled, let directory = Self.movieDirectory else { return }
        for screen in NSScreen.screens {
            let window = NSWindow(contentRect: screen.frame, styleMask: [.borderless],
                                  backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) + 1)
            window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
            window.isExcludedFromWindowsMenu = true
            window.ignoresMouseEvents = true
            window.hasShadow = false
            window.contentView = WYLakePlayer(frame: NSRect(origin: .zero, size: screen.frame.size), directory: directory)
            window.setFrame(screen.frame, display: false)
            windows.append(window)
            window.orderBack(nil)
        }
        updatePlayback()
    }

    private func updatePlayback() {
        for window in windows {
            guard let movie = window.contentView as? WYLakePlayer else { continue }
            if !sleeping && window.occlusionState.contains(.visible) { movie.play() } else { movie.pause() }
        }
    }

    func installSaver() {
        guard let url = Self.saverURL else { return }
        // Launch Services hands .saver bundles to the system installer. The
        // installed copy contains its own movie and works after the app quits.
        NSWorkspace.shared.open(url, configuration: .init()) { _, error in
            if let error { DispatchQueue.main.async { NSApp.presentError(error) } }
        }
    }
}
