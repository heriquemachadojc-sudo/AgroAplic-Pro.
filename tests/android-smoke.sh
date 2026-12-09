#!/usr/bin/env bash
set -euo pipefail
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
[[ -r /dev/kvm ]]
if ! ldconfig -p | grep -F libpulse.so.0 >/dev/null; then
  sudo apt-get update -qq
  sudo apt-get install -y --no-install-recommends libpulse0
fi
sdkmanager --install 'system-images;android-35;google_apis;x86_64' 'emulator' 'platform-tools'
unset ANDROID_SDK_HOME
export ANDROID_USER_HOME="${RUNNER_TEMP:-/tmp}/agro-user"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
printf 'no\n' | avdmanager create avd --force --name agroSmoke --device pixel_6 --path "$ANDROID_AVD_HOME/agroSmoke.avd" --package 'system-images;android-35;google_apis;x86_64'
emulator -list-avds | grep -Fx agroSmoke
log="${RUNNER_TEMP:-/tmp}/agro-emulator.log"
emulator -version
emulator -accel-check
adb start-server
emulator -avd agroSmoke -port 5554 -no-window -no-snapshot -noaudio -no-boot-anim \
  -gpu swiftshader_indirect -camera-back none -camera-front none -cores 2 -memory 2048 > "$log" 2>&1 &
emulator_pid=$!
cleanup(){
  code=$?
  if [[ "$code" != 0 ]]; then tail -160 "$log"; adb devices -l; fi
  kill "$emulator_pid" 2>/dev/null || true
}
trap cleanup EXIT
export ANDROID_SERIAL=emulator-5554
for _ in $(seq 1 100); do
  kill -0 "$emulator_pid" 2>/dev/null || { echo "Emulator exited before boot"; exit 1; }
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
