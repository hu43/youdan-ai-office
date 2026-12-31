---
name: android-app-delivery
description: 当用户要求开发 Android App、Kotlin/Java 安卓应用、APK、安卓调试或安卓项目交付时使用。Use for any Android/Kotlin/Java/APK request: build the complete installable app, install and run it on the connected emulator, inspect UI/logcat/screenshots, fix runtime issues, and deliver the APK plus source.
---

# Android 应用交付与模拟器调试

## 交付标准

- 用户提出安卓、Android、Kotlin、Java、App 或 APK 需求时，默认交付原生可安装 APK，不能只给 HTML、PWA、方案文档或未经运行的源码。
- 工作区必须保留完整源码、可重复构建脚本和 `dist/<应用名>.apk`。
- 交付前必须完成模拟器运行验证；`aapt2`、`apksigner` 和 DEX 检查只是静态校验，不能替代运行验证。
- 当前模拟器通常是 Android 7.1.2 / API 25。`minSdkVersion` 必须不高于 25；使用 API 26 及以上能力时必须做版本判断或降级。

## 环境检查

先运行：

```sh
android-doctor
adb devices -l
```

当前模拟器通常显示为 `127.0.0.1:62001 device`。只有状态为 `device` 的设备才能用于安装和调试；`offline` 或空列表不是可用设备。若确实没有可用设备，必须在交付中明确说明未完成运行验证，不能假装已经验证。

`ADB_SERVER_SOCKET=tcp:10.0.2.2:5037` 已经连接到宿主机的 ADB。不要在容器里再启动嵌套模拟器。

## 构建

- 优先沿用项目已有构建方式。Gradle 项目使用 `GRADLE_OPTS="-Xmx640m -Dorg.gradle.daemon=false"` 和 `--no-daemon`。
- 当前沙箱只有 2 个 CPU 核。如果 Gradle 长时间卡住，可使用预热缓存中的 Kotlin 编译器和 `aapt2`、`d8`、`zipalign`、`apksigner` 做确定性手动构建，并把构建脚本留在项目里。
- 不能因为编译慢就改用静态 HTML 冒充 APK。必须生成并签名真正可安装的 APK。

## 强制运行验证闭环

以下命令中的 `DEVICE` 取 `adb devices` 显示的实际设备号；当前通常为 `127.0.0.1:62001`。

1. 安装：

   ```sh
   adb -s "$DEVICE" install -r dist/<app>.apk
   ```

2. 清日志并启动：

   ```sh
   adb -s "$DEVICE" logcat -c
   adb -s "$DEVICE" shell am start -W -n <package>/<launcher-activity>
   ```

3. 检查前台页面和崩溃：

   ```sh
   adb -s "$DEVICE" shell dumpsys window windows | grep -E "mCurrentFocus|mFocusedApp"
   adb -s "$DEVICE" logcat -d -t 500 | grep -E "FATAL EXCEPTION|AndroidRuntime|Process: <package>"
   ```

4. 截图到工作区并实际查看：

   ```sh
   adb -s "$DEVICE" exec-out screencap -p > dist/<app>-runtime.png
   ```

   检查白屏、崩溃、文字截断、控件遮挡、内容溢出和布局错位。

5. 用 UI 层级定位控件，并走通至少一条核心用户流程：

   ```sh
   adb -s "$DEVICE" shell uiautomator dump /sdcard/window.xml
   adb -s "$DEVICE" shell cat /sdcard/window.xml
   ```

   使用 `input tap`、`input text`、`input swipe` 完成输入、查询、新增、保存等主流程。

6. 如果发现崩溃、白屏、无响应或主流程失败，必须修复代码，然后重新构建、重新安装、重新验证，直到主流程通过。

7. 交付说明必须包含：APK 实际路径、源码和构建脚本路径、在哪个设备与 Android 版本上完成了哪些运行验证、运行截图路径，以及仍然存在的真实限制。平台支持展示图片时，把运行截图展示给用户。
