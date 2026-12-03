import AppKit
import SwiftUI

enum BreakScenery: String, CaseIterable {
    case lake = "雾湖"
    case bamboo = "竹雨"
    case coast = "海岸"
    case meadow = "草甸"
    case snow = "雪居"
    case reef = "浅海"

    var following: BreakScenery {
        let choices = Self.allCases
        let index = choices.firstIndex(of: self)!
        return choices[(index + 1) % choices.count]
    }

    var title: String {
        switch self {
        case .lake: return "晨雾山湖"
        case .bamboo: return "雨中竹林"
        case .coast: return "落日海岸"
        case .meadow: return "流萤草甸"
        case .snow: return "雪落山居"
        case .reef: return "浅海漫游"
        }
    }
}

final class FocusStore: ObservableObject {
    @Published private(set) var now: Date
    @Published private(set) var session: Session
    @Published var preferredScenery: BreakScenery? {
        didSet {
            defaults.set(preferredScenery?.rawValue, forKey: "preferredScenery")
            if oldValue != preferredScenery { onSceneryPreferenceChange?() }
        }
    }
    let defaults: UserDefaults
    var onTick: (() -> Void)?
    var onRestChange: ((Bool) -> Void)?
    var onSceneryPreferenceChange: (() -> Void)?
    private var timer: Timer?

    init(defaults: UserDefaults = .standard, now: Date = Date()) {
        self.now = now
        self.defaults = defaults
        preferredScenery = defaults.string(forKey: "preferredScenery").flatMap(BreakScenery.init(rawValue:))
        var s = Session()
        s.mode = FocusMode(rawValue: defaults.string(forKey: "mode") ?? "") ?? .schedule
        s.muted = defaults.bool(forKey: "muted")
        s.manualLeft = defaults.object(forKey: "manualLeft") as? Double ?? WorkClock.focusSeconds
        s.deadline = defaults.object(forKey: "deadline") as? Date
        s.lastSlot = defaults.object(forKey: "lastSlot") as? Date
        session = s
        if let end = s.deadline, end <= now { session.resetManual(); save() }
    }

    var upcomingScenery: BreakScenery {
        let last = defaults.string(forKey: "lastScenery").flatMap(BreakScenery.init(rawValue:))
        return preferredScenery ?? last?.following ?? .lake
    }

    func nextScenery() -> BreakScenery {
        let scene = upcomingScenery
        recordScenery(scene)
        return scene
    }

    func recordScenery(_ scene: BreakScenery) {
        defaults.set(scene.rawValue, forKey: "lastScenery")
    }

    func startClock() {
        let ticker = Timer(timeInterval: 0.45, repeats: true) { [weak self] _ in self?.refresh() }
        ticker.tolerance = 0.06
        RunLoop.main.add(ticker, forMode: .common)
        timer = ticker
    }

    func refresh(at date: Date = Date()) {
        let previous = now
        let wasResting = session.restEnd != nil
        now = date
        var next = session
        if next.tick(from: previous, to: date) { session = next; changed(wasResting: wasResting) }
        onTick?()
    }

    private func change(_ body: (inout Session, Date) -> Void) {
        refresh()
        let wasResting = session.restEnd != nil
        body(&session, now)
        changed(wasResting: wasResting)
        onTick?()
    }

    private func changed(wasResting: Bool) {
        save()
        let resting = session.restEnd != nil
        if resting != wasResting {
            onRestChange?(resting)
        }
    }

    private func save() {
        defaults.set(session.mode.rawValue, forKey: "mode")
        defaults.set(session.muted, forKey: "muted")
        defaults.set(session.manualLeft, forKey: "manualLeft")
        defaults.set(session.deadline, forKey: "deadline")
        defaults.set(session.lastSlot, forKey: "lastSlot")
    }

    func setMode(_ mode: FocusMode) { change { $0.switchMode(mode, at: $1) } }
    func primary() {
        change { s, date in
            if s.restEnd != nil { s.finishRest(at: date) }
            else if s.mode == .schedule { s.muted.toggle() }
            else { s.toggleManual(at: date) }
        }
    }
    func rest() { change { $0.rest(at: $1) } }
    func finishRest() { change { $0.finishRest(at: $1) } }
    func resetManual() { change { s, _ in s.resetManual() } }

    var phase: WorkClock.Phase { WorkClock.phase(at: now) }
    var resting: Bool { session.restEnd != nil }
    var remaining: TimeInterval {
        if let end = session.restEnd ?? session.deadline { return max(0, end.timeIntervalSince(now)) }
        if session.mode == .manual { return session.manualLeft }
        if phase.active { return phase.end.timeIntervalSince(now) }
        return 0
    }
    var waiting: Bool { !resting && session.mode == .schedule && !phase.active }
    var dialText: String { waiting ? WorkClock.clock(phase.start) : WorkClock.countdown(remaining) }
    var progress: Double {
        if waiting { return 0 }
        return max(0, min(1, 1 - remaining / (resting ? WorkClock.restSeconds : WorkClock.focusSeconds)))
    }
    var badge: String {
        if resting { return "远眺休息" }
        if session.mode == .manual {
            if session.deadline != nil { return "自由专注中" }
            return session.manualLeft < WorkClock.focusSeconds ? "专注已暂停" : "准备专注"
        }
        if session.muted { return "提醒已暂停" }
        return waiting ? "工作时段外" : "专注中"
    }
    var detail: String {
        if resting { return "放松双眼，看看远处" }
        if session.mode == .manual { return "45 分钟专注" }
        if waiting { return WorkClock.dayLabel(phase.start, relativeTo: now) + "开始专注" }
        return WorkClock.clock(phase.start) + " – " + WorkClock.clock(phase.end)
    }
    var action: (String, String) {
        if resting { return ("结束休息", "checkmark") }
        if session.mode == .schedule { return session.muted ? ("恢复提醒", "bell") : ("暂停提醒", "bell.slash") }
        if session.deadline != nil { return ("暂停专注", "pause.fill") }
        return (session.manualLeft < WorkClock.focusSeconds ? "继续专注" : "开始专注", "play.fill")
    }
}
