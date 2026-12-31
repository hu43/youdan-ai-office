# Android sandbox image

This image extends the pinned LoopForge runtime with a persistent Android
development toolchain:

- OpenJDK 17
- Android command-line tools
- Android SDK platforms 34, 35, and 36
- Android Build Tools 34.0.0, 35.0.0, and 36.1.0
- Android platform-tools (`adb`)
- Gradle 8.13
- A warmed Gradle cache for Android Gradle Plugin 8.12.3, Kotlin 2.2.21,
  AndroidX, Material Components, and a verified sample APK
- `android-doctor` for checking the toolchain

Build it on the LoopForge Docker host:

```sh
docker build -t youdan/loopforge-android:0.4.6 deploy/android-sandbox
```

Then set the following value in `.env` and recreate the platform container:

```dotenv
LOOPFORGE_ISOLATED_IMAGE=youdan/loopforge-android:0.4.6
```

```sh
docker compose --profile platform up -d --no-deps --force-recreate platform
```

`ADB_SERVER_SOCKET` points at the Windows host ADB server through the QEMU
user-network gateway (`10.0.2.2:5037`). Devices or emulators attached to the
host ADB server are therefore available to sandbox commands without exposing
the host filesystem or Windows shell.

Inside a new AI workspace, the toolchain is available directly:

```sh
android-doctor
adb devices -l
gradle -p android assembleDebug
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Keep an ADB server running on the Docker host. The local Windows watchdog
starts it every 30 seconds, launches the Nox Android emulator when needed,
and reconnects it at `127.0.0.1:62001`. Only TCP port 5037 is reachable;
Windows drives and shells are not mounted into the sandbox.

Install `SKILL.md` as a shared `android-app-delivery` skill in LoopForge so
every customer project conversation requires emulator installation, launch,
screenshot, logcat, and main-flow verification before Android delivery.
