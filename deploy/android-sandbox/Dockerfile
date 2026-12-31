FROM ghcr.io/tencent/loopforge:0.4.6

ARG ANDROID_CMDLINE_TOOLS_BUILD=11076708
ARG GRADLE_VERSION=8.13

ENV ANDROID_HOME=/opt/android-sdk \
    ANDROID_SDK_ROOT=/opt/android-sdk \
    ANDROID_USER_HOME=/opt/android-home \
    ANDROID_AVD_HOME=/opt/android-home/avd \
    JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64 \
    GRADLE_HOME=/opt/gradle \
    GRADLE_USER_HOME=/opt/gradle-home \
    ADB_SERVER_SOCKET=tcp:10.0.2.2:5037 \
    ANDROID_TOOLCHAIN_ROOT=/opt/android-toolchain \
    PATH=/opt/android-sdk/cmdline-tools/latest/bin:/opt/android-sdk/platform-tools:/opt/android-sdk/build-tools/36.1.0:/opt/android-sdk/build-tools/35.0.0:/opt/gradle/bin:/usr/lib/jvm/java-17-openjdk-amd64/bin:/opt/android-toolchain/bin:${PATH}

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        openjdk-17-jdk-headless \
        unzip \
        zip \
    && rm -rf /var/lib/apt/lists/*

RUN set -eux; \
    mkdir -p /opt/android-sdk/cmdline-tools /opt/android-toolchain/bin /opt/gradle-home /opt/android-home/avd; \
    curl -fL --retry 4 --retry-delay 2 \
        "https://dl.google.com/android/repository/commandlinetools-linux-${ANDROID_CMDLINE_TOOLS_BUILD}_latest.zip" \
        -o /tmp/android-cmdline-tools.zip; \
    unzip -q /tmp/android-cmdline-tools.zip -d /tmp/android-cmdline-tools; \
    mv /tmp/android-cmdline-tools/cmdline-tools /opt/android-sdk/cmdline-tools/latest; \
    rm -rf /tmp/android-cmdline-tools /tmp/android-cmdline-tools.zip; \
    (yes || true) | sdkmanager --sdk_root="${ANDROID_HOME}" --licenses >/dev/null 2>&1 || true; \
    sdkmanager --sdk_root="${ANDROID_HOME}" --install \
        "platform-tools" \
        "platforms;android-34" \
        "platforms;android-35" \
        "platforms;android-36" \
        "build-tools;34.0.0" \
        "build-tools;35.0.0" \
        "build-tools;36.1.0" < /dev/null; \
    rm -rf /opt/android-sdk/.temp /root/.android/cache

RUN set -eux; \
    curl -fL --retry 4 --retry-delay 2 \
        "https://mirrors.cloud.tencent.com/gradle/gradle-${GRADLE_VERSION}-bin.zip" \
        -o /tmp/gradle.zip; \
    unzip -q /tmp/gradle.zip -d /tmp/gradle-unpack; \
    mv "/tmp/gradle-unpack/gradle-${GRADLE_VERSION}" /opt/gradle; \
    rm -rf /tmp/gradle.zip /tmp/gradle-unpack; \
    gradle --version

COPY warmup /tmp/android-warmup

RUN set -eux; \
    GRADLE_OPTS="-Xmx640m -Dorg.gradle.daemon=false" gradle -p /tmp/android-warmup --no-daemon assembleDebug; \
    cp /tmp/android-warmup/app/build/outputs/apk/debug/app-debug.apk /opt/android-toolchain/hello-world-debug.apk; \
    apksigner verify --verbose /opt/android-toolchain/hello-world-debug.apk | head -12; \
    rm -rf /tmp/android-warmup /root/.gradle /opt/gradle-home/daemon /opt/gradle-home/native; \
    mkdir -p /opt/gradle-home

COPY android-doctor /opt/android-toolchain/bin/android-doctor
RUN chmod 0755 /opt/android-toolchain/bin/android-doctor

# Debian's /etc/profile replaces PATH for login shells, so restore the Android
# toolchain there and expose the primary commands from /usr/local/bin too.
RUN set -eux; \
    printf '%s\n' \
      'export ANDROID_HOME=/opt/android-sdk' \
      'export ANDROID_SDK_ROOT=/opt/android-sdk' \
      'export ANDROID_USER_HOME=/opt/android-home' \
      'export ANDROID_AVD_HOME=/opt/android-home/avd' \
      'export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64' \
      'export GRADLE_HOME=/opt/gradle' \
      'export GRADLE_USER_HOME=/opt/gradle-home' \
      'export ADB_SERVER_SOCKET=tcp:10.0.2.2:5037' \
      'export ANDROID_TOOLCHAIN_ROOT=/opt/android-toolchain' \
      'export PATH="/opt/android-toolchain/bin:/opt/android-sdk/cmdline-tools/latest/bin:/opt/android-sdk/platform-tools:/opt/android-sdk/build-tools/36.1.0:/opt/android-sdk/build-tools/35.0.0:/opt/gradle/bin:/usr/lib/jvm/java-17-openjdk-amd64/bin:$PATH"' \
      > /etc/profile.d/android-toolchain.sh; \
    chmod 0644 /etc/profile.d/android-toolchain.sh; \
    ln -sf /opt/android-toolchain/bin/android-doctor /usr/local/bin/android-doctor; \
    ln -sf /opt/android-sdk/platform-tools/adb /usr/local/bin/adb; \
    ln -sf /opt/gradle/bin/gradle /usr/local/bin/gradle; \
    ln -sf /opt/android-sdk/build-tools/36.1.0/aapt2 /usr/local/bin/aapt2; \
    ln -sf /opt/android-sdk/build-tools/36.1.0/apksigner /usr/local/bin/apksigner

ENV PATH=/opt/android-toolchain/bin:${PATH}

WORKDIR /workspace

CMD ["sh", "-lc", "trap : TERM INT; sleep infinity & wait"]
