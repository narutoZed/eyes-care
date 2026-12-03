import SwiftUI

enum Ink {
    static let paper = Color(red: 0.974, green: 0.968, blue: 0.942)
    static let panel = Color(red: 0.934, green: 0.938, blue: 0.895)
    static let text = Color(red: 0.10, green: 0.20, blue: 0.17)
    static let secondary = Color(red: 0.31, green: 0.38, blue: 0.32)
    static let green = Color(red: 0.11, green: 0.34, blue: 0.25)
    static let lime = Color(red: 0.83, green: 0.93, blue: 0.55)
    static let line = Color(red: 0.81, green: 0.83, blue: 0.76)
}

struct EyeMark: View {
    var color: Color
    var body: some View {
        Canvas { c, size in
            let w = size.width, h = size.height
            var outline = Path()
            outline.move(to: CGPoint(x: 0.06*w, y: 0.52*h))
            outline.addQuadCurve(to: CGPoint(x: 0.94*w, y: 0.52*h), control: CGPoint(x: 0.50*w, y: -0.08*h))
            outline.addQuadCurve(to: CGPoint(x: 0.06*w, y: 0.52*h), control: CGPoint(x: 0.50*w, y: 1.12*h))
            outline.closeSubpath()
            c.stroke(outline, with: .color(color), style: StrokeStyle(lineWidth: w*0.065, lineCap: .round, lineJoin: .round))
            c.fill(Path(ellipseIn: CGRect(x: w*0.365, y: h*0.52-w*0.135, width: w*0.27, height: w*0.27)), with: .color(color))
        }
        .accessibilityHidden(true)
    }
}

struct AppIcon: View {
    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 198, style: .continuous)
                .fill(LinearGradient(colors: [Color(red: 0.18, green: 0.38, blue: 0.27), Ink.text], startPoint: .topLeading, endPoint: .bottomTrailing))
                .frame(width: 840, height: 840)
                .shadow(color: .black.opacity(0.24), radius: 16, y: 10)
            EyeMark(color: Ink.lime).frame(width: 545, height: 480)
        }.frame(width: 1024, height: 1024)
    }
}

struct PillButton: ButtonStyle {
    var primary = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 13, weight: .medium))
            .padding(.horizontal, 18).frame(minHeight: 38)
            .foregroundStyle(primary ? Color.white : Ink.green)
            .background(Capsule().fill(primary ? Ink.green : Ink.paper))
            .overlay(Capsule().stroke(primary ? Color.clear : Ink.line, lineWidth: 1))
            .opacity(configuration.isPressed ? 0.70 : 1)
            .contentShape(Capsule())
    }
}

struct ModePicker: View {
    @ObservedObject var store: FocusStore
    var body: some View {
        HStack(spacing: 2) {
            modeButton(.schedule, "工作时段")
            modeButton(.manual, "自由专注")
        }
        .padding(3).background(Capsule().fill(Ink.panel))
        .overlay(Capsule().stroke(Ink.line.opacity(0.8), lineWidth: 1))
        .disabled(store.resting)
    }
    func modeButton(_ mode: FocusMode, _ title: String) -> some View {
        let selected = store.session.mode == mode
        return Button { store.setMode(mode) } label: {
            Text(title).font(.system(size: 12, weight: selected ? .semibold : .regular))
                .frame(width: 72, height: 29)
                .foregroundStyle(selected ? Color.white : Ink.secondary)
                .background(Capsule().fill(selected ? Ink.green : Color.clear))
                .contentShape(Capsule())
        }.buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

struct Dial: View {
    @ObservedObject var store: FocusStore
    var body: some View {
        ZStack {
            Canvas { c, sz in
                let center = CGPoint(x: sz.width / 2, y: sz.height / 2)
                let outer = min(sz.width, sz.height) / 2 - 3
                let radius = outer - 20
                func point(_ a: Double, _ r: CGFloat) -> CGPoint {
                    CGPoint(x: center.x + CGFloat(Darwin.cos(a))*r, y: center.y + CGFloat(Darwin.sin(a))*r)
                }
                for i in 0..<60 {
                    let a = Double(i) * .pi / 30 - .pi/2
                    let major = i % 5 == 0
                    var tick = Path()
                    tick.move(to: point(a, outer - (major ? 10 : 4)))
                    tick.addLine(to: point(a, outer))
                    c.stroke(tick, with: .color(major ? Ink.secondary : Ink.line), lineWidth: major ? 1.7 : 1)
                }
                let circle = CGRect(x: center.x-radius, y: center.y-radius, width: radius*2, height: radius*2)
                c.stroke(Path(ellipseIn: circle), with: .color(Ink.line.opacity(0.7)), lineWidth: 3)
                let progress = store.progress
                if progress > 0 {
                    var arc = Path()
                    arc.addArc(center: center, radius: radius, startAngle: .degrees(-90), endAngle: .degrees(-90+360*progress), clockwise: false)
                    c.stroke(arc, with: .color(Ink.green), style: StrokeStyle(lineWidth: 4, lineCap: .round))
                }
                let dot = point(progress * 2 * .pi - .pi/2, radius)
                let marker = Path(ellipseIn: CGRect(x: dot.x-5, y: dot.y-5, width: 10, height: 10))
                c.fill(marker, with: .color(Ink.lime))
                c.stroke(marker, with: .color(Ink.green), lineWidth: 1.5)
            }.accessibilityHidden(true)
            VStack(spacing: 3) {
                HStack(spacing: 5) {
                    Circle().fill(store.resting ? Ink.lime : Ink.green).frame(width: 6, height: 6)
                    Text(store.badge).font(.system(size: 12, weight: .semibold))
                }.foregroundStyle(Ink.green)
                Text(store.dialText)
                    .font(.custom("AvenirNext-Medium", size: 57)).monospacedDigit()
                    .foregroundStyle(Ink.text)
                    .lineLimit(1).minimumScaleFactor(0.8)
                Text(store.detail).font(.system(size: 12)).monospacedDigit().foregroundStyle(Ink.secondary)
            }
        }
        .frame(width: 226, height: 226)
        .accessibilityElement(children: .combine)
    }
}

struct Timetable: View {
    @ObservedObject var store: FocusStore
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .center) {
                Text("提醒时间").font(.system(size: 18, weight: .semibold))
                Spacer()
                Text("周一至周五").font(.system(size: 11, weight: .medium))
                    .foregroundStyle(Ink.secondary)
            }
            .padding(.bottom, 19)
            section("上午", "sunrise", "09:00 – 12:00", Array(WorkClock.slots.prefix(4)))
            Rectangle().fill(Ink.line).frame(height: 1).padding(.vertical, 16)
            section("下午", "sun.max", "13:30 – 18:00", Array(WorkClock.slots.suffix(6)))
        }
        .padding(22)
        .frame(width: 302)
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Ink.panel))
    }
    private func section(_ name: String, _ icon: String, _ period: String, _ minutes: [Int]) -> some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 6) {
                Image(systemName: icon).foregroundStyle(Ink.green)
                Text(name).font(.system(size: 13, weight: .semibold))
                Spacer()
                Text(period).font(.system(size: 11)).monospacedDigit().foregroundStyle(Ink.secondary)
            }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 3), alignment: .leading, spacing: 6) {
                ForEach(minutes, id: \.self) { minute in
                    let next = store.session.mode == .schedule && !store.session.muted &&
                        WorkClock.calendar.isDate(store.phase.end, inSameDayAs: store.now) &&
                        WorkClock.time(minute, on: store.now) == store.phase.end
                    Text(WorkClock.label(minute)).font(.system(size: 13, weight: next ? .semibold : .regular)).monospacedDigit()
                        .frame(maxWidth: .infinity).frame(height: 26)
                        .foregroundStyle(next ? .white : Ink.text)
                        .background(RoundedRectangle(cornerRadius: 6).fill(next ? Ink.green : Ink.paper))
                        .accessibilityLabel((next ? "下一次提醒 " : "") + WorkClock.label(minute))
                }
            }
        }
    }
}

struct MainView: View {
    @ObservedObject private var desktop = LakeDesktop.shared
    @ObservedObject var store: FocusStore
    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                ZStack {
                    RoundedRectangle(cornerRadius: 11).fill(Ink.green)
                    EyeMark(color: Ink.lime).frame(width: 29, height: 26)
                }.frame(width: 40, height: 40)
                Text("望远").font(.system(size: 25, weight: .semibold))
                Spacer()
                ModePicker(store: store)
            }
            .padding(.bottom, 18)
            Rectangle().fill(Ink.line).frame(height: 1)
            HStack(spacing: 22) {
                VStack(spacing: 18) {
                    Dial(store: store)
                    HStack(spacing: 8) {
                        Button(action: store.primary) { Label(store.action.0, systemImage: store.action.1) }
                            .buttonStyle(PillButton(primary: true))
                        if !store.resting {
                            Button("休息一下", action: store.rest).buttonStyle(PillButton())
                            if store.session.mode == .manual && (store.session.deadline != nil || store.session.manualLeft < WorkClock.focusSeconds) {
                                Button(action: store.resetManual) { Image(systemName: "arrow.counterclockwise") }
                                    .buttonStyle(.plain).help("重置为 45 分钟").accessibilityLabel("重置为 45 分钟")
                            }
                        }
                    }.fixedSize()
                }.frame(maxWidth: .infinity)
                Timetable(store: store)
            }.frame(maxHeight: .infinity)
            Rectangle().fill(Ink.line).frame(height: 1)
            HStack(spacing: 7) {
                Image(systemName: "menubar.rectangle")
                Text("关闭窗口后，菜单栏继续计时")
                Spacer()
                Menu {
                    Picker("休息风景", selection: $store.preferredScenery) {
                        Text("依次轮换").tag(nil as BreakScenery?)
                        ForEach(BreakScenery.allCases, id: \.self) { scene in
                            Text(scene.title).tag(Optional(scene))
                        }
                    }
                    .pickerStyle(.inline)
                } label: {
                    Label("风景 · " + (store.preferredScenery?.title ?? "依次轮换"), systemImage: "photo.on.rectangle")
                }
                .menuStyle(.borderlessButton)
                .fixedSize()
                .help("选择每次休息展示的风景")
                Rectangle().fill(Ink.line).frame(width: 1, height: 12).padding(.horizontal, 4)
                HStack(spacing: 12) {
                    Button {
                        desktop.setEnabled(!desktop.enabled)
                    } label: {
                        Text(desktop.enabled ? "关闭壁纸" : "设为壁纸")
                            .frame(minHeight: 24).contentShape(Rectangle())
                    }
                    .help(desktop.enabled ? "关闭晨雾山湖动态壁纸" : "将晨雾山湖设为动态壁纸")
                    Button(action: desktop.installSaver) {
                        Text("设为屏保").frame(minHeight: 24).contentShape(Rectangle())
                    }
                    .help("安装晨雾山湖，并在系统设置中选择屏幕保护程序")
                }
                .buttonStyle(.plain)
                .fixedSize()
                Rectangle().fill(Ink.line).frame(width: 1, height: 12).padding(.horizontal, 4)
                Label("静音提醒", systemImage: "speaker.slash")
            }
            .font(.system(size: 11)).foregroundStyle(Ink.secondary).padding(.top, 14)
        }
        .padding(.horizontal, 28).padding(.top, 10).padding(.bottom, 16)
        .frame(minWidth: 720, minHeight: 430)
        .background(Ink.paper).foregroundStyle(Ink.text).preferredColorScheme(.light)
    }
}

