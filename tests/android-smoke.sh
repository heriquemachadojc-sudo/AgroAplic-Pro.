#!/usr/bin/env bash
set -euo pipefail
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
[[ -r /dev/kvm ]]
sdkmanager --install 'system-images;android-35;google_apis;x86_64' 'emulator' 'platform-tools'
printf 'no\n' | avdmanager create avd --force --name agroSmoke --package 'system-images;android-35;google_apis;x86_64'
emulator -avd agroSmoke -no-window -no-snapshot -noaudio -no-boot-anim -gpu swiftshader_indirect > "${RUNNER_TEMP:-/tmp}/agro-emulator.log" 2>&1 &
emulator_pid=$!
trap 'kill "$emulator_pid" 2>/dev/null || true' EXIT
timeout 90 adb wait-for-device
for _ in $(seq 1 80); do
  if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]; then break; fi
  sleep 3
done
[[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]
adb shell input keyevent 82
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb install "$1"
adb install "$2"
adb shell pm path com.agroaplic.pro | grep -q '^package:'
adb shell pm path com.agroaplic.pro.teste | grep -q '^package:'
adb shell am start -W -n com.agroaplic.pro/com.agroaplic.pro.MainActivity | grep -q 'Status: ok'
adb shell am start -W -n com.agroaplic.pro.teste/com.agroaplic.pro.MainActivity | grep -q 'Status: ok'
for _ in $(seq 1 15); do
  if adb shell uiautomator dump /sdcard/agro-smoke.xml >/dev/null 2>&1 &&
     adb pull /sdcard/agro-smoke.xml "${RUNNER_TEMP:-/tmp}/agro-smoke.xml" >/dev/null 2>&1 &&
     grep -q 'Olá, operador!' "${RUNNER_TEMP:-/tmp}/agro-smoke.xml"; then
    echo 'PASS: original and test both installed; Android WebView rendered the test home screen.'
    exit 0
  fi
  sleep 2
done
echo 'The test home screen did not appear in Android.' >&2
exit 1
