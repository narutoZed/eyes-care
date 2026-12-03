# eyes-care

「望远」是一款静音的桌面专注提醒。周一至周五，按北京时间 **09:00–12:00、13:30–18:00** 每 45 分钟提醒休息 1 分钟。也可以随时点「休息一下」，或用「自由专注」单独计时。

## 启动

- **Windows 10 / 11**　下载对应的离线包，完整解压，双击 `Wangyuan` 文件夹里的 `望远.exe`。Intel 和 AMD 电脑选 [Windows x64](https://github.com/narutoZed/eyes-care/releases/download/v1.45.0/eyes-care-1.45.0-windows-x64.zip)，骁龙等 ARM 电脑选 [Windows ARM64](https://github.com/narutoZed/eyes-care/releases/download/v1.45.0/eyes-care-1.45.0-windows-arm64.zip)。使用源码时也可以双击 `Start-Windows.cmd`，首次启动会下载运行环境。
- **macOS 13 及以上**　安装 Xcode 命令行工具后，在项目根目录运行以下命令。

```sh
bash src/build.sh
open ./望远.app
```

## 休息画面

六个动态场景可以固定播放，也可以渐变轮换。支持全屏、双指缩放和最高 10 倍放大。「晨雾山湖」用珍妮湖同一区域的实测高程连接林坡、谷口与远峰，取景时后移群山，并以左侧林岬分出中景。低角度晨光照亮岩脊，背光凹槽露出较深的灰褐色岩面，积雪在两侧岩壁之间清晰可见。放大可以看见激光雷达记录的山脊起伏、三维扫描的岩壁裂隙，以及草坡上沿林隙生长的矮灌丛。草坡疏密参考当地航拍影像，放大可见低枝、细叶和结穗的草本。林缘的母鹿和野兔使用带骨骼的三维模型，放大可见鹿蹄在转弯时交替承重，野兔连续蹬跳、落地转耳，以及顺着肩颈和背部分束的被毛。下方是 15 秒无声实录。

[![晨雾山湖动态预览，点击观看 15 秒无声视频](docs/media/preview.gif)](docs/media/demo.mp4)

[观看或下载 MP4](docs/media/demo.mp4) · [画面素材与致谢](src/实景/来源.html)
