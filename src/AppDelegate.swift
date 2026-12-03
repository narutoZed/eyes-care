import AppKit
import SwiftUI

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    let store: FocusStore
    private(set) var mainWindow: NSWindow?
    private(set) var restPanel: NSPanel?
    private var appBeforeRest: NSRunningApplication?
    private var statusItem: NSStatusItem?
    private let trayMenu = NSMenu()
    private let actionItem = NSMenuItem()
    private let restItem = NSMenuItem()
    private var previousTitle = ""

    init(store: FocusStore = FocusStore()) { self.store = store }

    @MainActor func applicationDidFinishLaunching(_ notification: Notification) {
        buildAppMenu()
        makeTray()
        store.onTick = { [weak self] in self?.updateTray() }
        store.onRestChange = { [weak self] visible in self?.showRest(visible) }
        store.onSceneryPreferenceChange = { [weak self] in self?.prepareUpcomingScenery() }
        store.startClock()
        updateTray()
        if !ProcessInfo.processInfo.arguments.contains("--background") { openMain() }
        prepareUpcomingScenery()
        LakeDesktop.shared.restore()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    func applicationDidResignActive(_ notification: Notification) {
        // A deliberate app switch during the break supersedes the original focus.
        appBeforeRest = nil
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        openMain()
        return true
    }

    private func buildAppMenu() {
        let menu = NSMenu()
        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "画面素材与致谢…", action: #selector(openArtCredits), keyEquivalent: "").target = self
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "隐藏望远", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "退出望远", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        menu.addItem(appItem)
        let windowItem = NSMenuItem()
        let windowMenu = NSMenu(title: "窗口")
        windowMenu.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowItem.submenu = windowMenu
        menu.addItem(windowItem)
        NSApp.mainMenu = menu
    }

    @objc private func openArtCredits() {
        if let page = Bundle.main.url(forResource: "来源", withExtension: "html", subdirectory: "实景") {
            NSWorkspace.shared.open(page)
        }
    }

    @objc func openMain() {
        if mainWindow == nil {
            let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 920, height: 540),
                                  styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
            window.title = "望远"
            window.titleVisibility = .hidden
            window.titlebarAppearsTransparent = true
            window.isReleasedWhenClosed = false
            window.isMovableByWindowBackground = true
            window.appearance = NSAppearance(named: .aqua)
            window.backgroundColor = NSColor(Ink.paper)
            window.contentView = NSHostingView(rootView: MainView(store: store))
            window.contentMinSize = NSSize(width: 720, height: 430)
            window.collectionBehavior.insert(.fullScreenPrimary)
            let available = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1100, height: 800)
            window.setContentSize(NSSize(width: min(920, available.width), height: min(540, available.height - 28)))
            window.center()
            window.setFrameAutosaveName("FocusWindow")
            // Older versions saved a fixed 748-point window. Enlarge it on the first upgrade.
            if abs(window.frame.width - 748) < 1, let screen = window.screen {
                let center = NSPoint(x: window.frame.midX, y: window.frame.midY)
                window.setContentSize(NSSize(width: min(920, available.width), height: min(540, available.height - 28)))
                var frame = window.frame
                frame.origin = NSPoint(x: center.x - frame.width/2, y: center.y - frame.height/2)
                window.setFrame(window.constrainFrameRect(frame, to: screen), display: true)
            }
            mainWindow = window
        }
        mainWindow?.deminiaturize(nil)
        mainWindow?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    private func makeTray() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.image = NSImage(systemSymbolName: "eye", accessibilityDescription: "望远")
        item.button?.imagePosition = .imageLeading
        item.button?.font = .monospacedDigitSystemFont(ofSize: 12, weight: .regular)
        item.button?.toolTip = "望远 · 专注与护眼提醒"
        trayMenu.delegate = self
        trayMenu.autoenablesItems = false
        trayMenu.addItem(withTitle: "打开望远", action: #selector(openMain), keyEquivalent: "").target = self
        trayMenu.addItem(.separator())
        actionItem.target = self
        actionItem.action = #selector(primaryAction)
        trayMenu.addItem(actionItem)
        restItem.title = "休息一下"
        restItem.target = self
        restItem.action = #selector(takeRest)
        trayMenu.addItem(restItem)
        trayMenu.addItem(.separator())
        trayMenu.addItem(withTitle: "退出望远", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        item.menu = trayMenu
        statusItem = item
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        actionItem.title = store.action.0
        restItem.isEnabled = !store.resting
    }

    @objc private func primaryAction() { store.primary() }
    @objc private func takeRest() { store.rest() }

    private func updateTray() {
        let compact = !store.resting && (store.waiting || (store.session.mode == .schedule && store.session.muted) ||
            (store.session.mode == .manual && store.session.deadline == nil))
        let title = compact ? "" : " " + store.dialText
        if title != previousTitle {
            statusItem?.button?.title = title
            previousTitle = title
        }
    }

    @MainActor private func restFrame() -> NSRect? {
        let cursor = NSEvent.mouseLocation
        guard let screen = NSScreen.screens.first(where: { NSMouseInRect(cursor, $0.frame, false) }) ?? NSScreen.main else { return nil }
        let bounds = screen.visibleFrame
        let width = min(1480, bounds.width * 0.92, bounds.height * 0.88 * 16 / 9)
        let height = width * 9 / 16
        return NSRect(x: bounds.midX - width / 2, y: bounds.midY - height / 2,
                           width: width, height: height).integral
    }

    @MainActor private func prepareUpcomingScenery() {
        guard !store.resting, let frame = restFrame() else { return }
        SceneryBuffer.shared.prepare(store.upcomingScenery, size: frame.size)
    }

    @MainActor private func showRest(_ visible: Bool) {
        guard visible else {
            let returnTo = NSApp.isActive && restPanel?.isKeyWindow == true ? appBeforeRest : nil
            appBeforeRest = nil
            restPanel?.orderOut(nil)
            prepareUpcomingScenery()
            restPanel?.contentView = nil
            restPanel = nil
            if let returnTo, !returnTo.isTerminated {
                if #available(macOS 14.0, *) { NSApp.yieldActivation(to: returnTo) }
                returnTo.activate(options: [])
            }
            return
        }
        guard let restEnd = store.session.restEnd else { return }
        guard let frame = restFrame() else { return }
        if restPanel == nil {
            if let front = NSWorkspace.shared.frontmostApplication,
               front.processIdentifier != NSRunningApplication.current.processIdentifier {
                appBeforeRest = front
            }
            let panel = RestPanel(contentRect: frame,
                                styleMask: [.borderless, .resizable], backing: .buffered, defer: false)
            panel.display.panel = panel
            panel.contentMinSize = NSSize(width: 360, height: 220)
            panel.isOpaque = false
            panel.backgroundColor = .clear
            panel.hasShadow = true
            panel.hidesOnDeactivate = false
            panel.isFloatingPanel = true
            panel.level = .statusBar
            panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient, .ignoresCycle]
            panel.title = "望远 · 远眺休息"
            let first = store.nextScenery()
            let view = RestView(scene: first, next: store.preferredScenery == nil ? first.following : nil,
                                endsAt: restEnd, onSceneChange: store.recordScenery, onFinish: store.finishRest, display: panel.display)
            let content = NSHostingView(rootView: view)
            content.sizingOptions = []
            panel.contentView = content
            panel.isReleasedWhenClosed = false
            restPanel = panel
        }
        restPanel?.setFrame(frame, display: true)
        restPanel?.makeKeyAndOrderFront(nil)
        if !NSApp.isActive { NSApp.activate(ignoringOtherApps: true) }
    }
}
