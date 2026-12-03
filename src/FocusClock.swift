import Foundation

struct WorkClock {
    static let zone = TimeZone(identifier: "Asia/Shanghai")!
    static let calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zone
        return c
    }()
    static let starts = [9 * 60, 13 * 60 + 30]
    static let slots = [585, 630, 675, 720, 855, 900, 945, 990, 1035, 1080]
    static let focusSeconds: TimeInterval = 45 * 60
    static let restSeconds: TimeInterval = 60

    struct Phase {
        let start: Date
        let end: Date
        let active: Bool
    }

    static func isWeekday(_ date: Date) -> Bool {
        (2...6).contains(calendar.component(.weekday, from: date))
    }

    static func time(_ minute: Int, on day: Date) -> Date {
        calendar.date(bySettingHour: minute / 60, minute: minute % 60, second: 0, of: day)!
    }

    static func phase(at now: Date) -> Phase {
        for offset in 0...7 {
            let day = calendar.date(byAdding: .day, value: offset, to: now)!
            guard isWeekday(day) else { continue }
            for minute in slots {
                let end = time(minute, on: day)
                guard now < end else { continue }
                let start = end.addingTimeInterval(-focusSeconds)
                return Phase(start: start, end: end, active: now >= start)
            }
        }
        preconditionFailure("A seven-day interval always contains a workday.")
    }

    // A clock jump or wake from sleep must not replay old reminders.
    static func due(between previous: Date, and now: Date) -> Date? {
        guard now > previous, isWeekday(now) else { return nil }
        let parts = calendar.dateComponents([.hour, .minute], from: now)
        let minute = (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
        guard slots.contains(minute) else { return nil }
        let slot = time(minute, on: now)
        return previous < slot && slot <= now && now.timeIntervalSince(slot) < 15 ? slot : nil
    }

    static func clock(_ date: Date) -> String {
        let c = calendar.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", c.hour!, c.minute!)
    }

    static func label(_ minute: Int) -> String {
        String(format: "%02d:%02d", minute / 60, minute % 60)
    }

    static func countdown(_ interval: TimeInterval) -> String {
        let seconds = Int(ceil(max(0, interval)))
        return String(format: "%02d:%02d", seconds / 60, seconds % 60)
    }

    static func dayLabel(_ date: Date, relativeTo now: Date) -> String {
        if calendar.isDate(date, inSameDayAs: now) { return "今天" }
        if let tomorrow = calendar.date(byAdding: .day, value: 1, to: now),
           calendar.isDate(date, inSameDayAs: tomorrow) { return "明天" }
        let names = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]
        return names[calendar.component(.weekday, from: date) - 1]
    }
}

enum FocusMode: String { case schedule, manual }

struct Session {
    var mode: FocusMode = .schedule
    var muted = false
    var manualLeft = WorkClock.focusSeconds
    var deadline: Date?
    var restEnd: Date?
    var resumeAfterRest = false
    var lastSlot: Date?

    mutating func toggleManual(at now: Date) {
        if let end = deadline {
            manualLeft = max(0, end.timeIntervalSince(now))
            deadline = nil
        } else {
            deadline = now.addingTimeInterval(manualLeft > 0 ? manualLeft : WorkClock.focusSeconds)
        }
    }

    mutating func switchMode(_ newMode: FocusMode, at now: Date) {
        guard newMode != mode else { return }
        if mode == .manual, deadline != nil { toggleManual(at: now) }
        resumeAfterRest = false
        mode = newMode
    }

    mutating func resetManual() {
        manualLeft = WorkClock.focusSeconds
        deadline = nil
        resumeAfterRest = false
    }

    mutating func rest(at now: Date) {
        guard restEnd == nil else { return }
        if mode == .manual, deadline != nil {
            toggleManual(at: now)
            resumeAfterRest = true
        }
        restEnd = now.addingTimeInterval(WorkClock.restSeconds)
    }

    mutating func finishRest(at now: Date) {
        restEnd = nil
        if resumeAfterRest && mode == .manual { toggleManual(at: now) }
        resumeAfterRest = false
    }

    // True when durable session state changed and needs to be saved.
    mutating func tick(from previous: Date, to now: Date) -> Bool {
        if let end = restEnd {
            if now >= end { finishRest(at: now); return true }
            return false
        }
        if mode == .manual, let end = deadline, now >= end {
            resetManual()
            if now.timeIntervalSince(end) < 15 { rest(at: now) }
            return true
        }
        if mode == .schedule && !muted,
           let slot = WorkClock.due(between: previous, and: now), slot != lastSlot {
            lastSlot = slot
            rest(at: now)
            return true
        }
        return false
    }
}
