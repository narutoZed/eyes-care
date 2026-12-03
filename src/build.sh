#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
destination="${1:-../望远.app}"
mkdir -p "$destination/Contents/MacOS" "$destination/Contents/Resources"
xcrun swiftc -O -target "$(uname -m)-apple-macos13.0" FocusClock.swift FocusStore.swift FocusViews.swift SceneryViewport.swift SceneryLoading.swift RestView.swift AppDelegate.swift main.swift -o "$destination/Contents/MacOS/Wangyuan"
cp Info.plist "$destination/Contents/Info.plist"
cp 山坡灌丛.js 精细岩脊.js 林间枝叶.js 山湖中景.js 远眺植被.js 高山岩雪.js 林坡草木.js 提顿远山.js AppIcon.icns 雾湖.html 竹雨.html 海岸.html 草甸.html 雪居.html 浅海.html 风景查看.js scenery.js nature.js 实景引擎.js 山湖光照.js 晨雾水面.js 晨雾水面画布.js 湖畔形体.js 林间哺乳.js 林缘动物.js 湖畔生灵.js 湖畔生灵画布.js 晨雾湖岸.js 晨雾远眺.js 晨雾天际.js 湖景高清.js 对岸林坡.js 实景山地.js 实景自然.js "$destination/Contents/Resources/"
ditto 实景 "$destination/Contents/Resources/实景"
ditto 首帧 "$destination/Contents/Resources/首帧"
codesign --force --sign - --identifier local.wangyuan.focus.mac "$destination"
