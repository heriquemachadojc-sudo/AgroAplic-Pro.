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
adb shell am start -W -n com.agroaplic.pro/com.agroaplic.pro.MainActivity | tee "${RUNNER_TEMP:-/tmp}/launch-original.txt"
grep -q 'Status: ok' "${RUNNER_TEMP:-/tmp}/launch-original.txt"
adb shell am start -W -n com.agroaplic.pro.teste/com.agroaplic.pro.MainActivity | tee "${RUNNER_TEMP:-/tmp}/launch-teste.txt"
grep -q 'Status: ok' "${RUNNER_TEMP:-/tmp}/launch-teste.txt"
for _ in $(seq 1 15); do
  pid="$(adb shell pidof com.agroaplic.pro.teste | tr -d '\r' || true)"
  if [[ "$pid" =~ ^[0-9]+$ ]] && adb forward tcp:9222 "localabstract:webview_devtools_remote_$pid" >/dev/null 2>&1 &&
     curl -fsS --max-time 2 http://127.0.0.1:9222/json/list > "${RUNNER_TEMP:-/tmp}/agro-cdp.json" &&
     node --input-type=module - "${RUNNER_TEMP:-/tmp}/agro-cdp.json" <<'JS'
import fs from "node:fs";
const pages=JSON.parse(fs.readFileSync(process.argv[2],"utf-8"));
const page=pages.find(x=>x.webSocketDebuggerUrl);
if(!page)process.exit(1);
const client=new WebSocket(page.webSocketDebuggerUrl);
const timer=setTimeout(()=>process.exit(1),5000);
client.addEventListener("open",()=>client.send(JSON.stringify({id:1,method:"Runtime.evaluate",params:{expression:"JSON.stringify({url:location.href,title:document.title,home:document.querySelector('main h1')?.textContent||'',nav:document.querySelectorAll('nav button').length})",returnByValue:true}})));
client.addEventListener("error",()=>process.exit(1));
client.addEventListener("message",e=>{
  const data=JSON.parse(String(e.data));
  if(data.id!==1)return;
  clearTimeout(timer);client.close();
  const value=data.result?.result?.value;
  if(!value){console.error(data);process.exit(1)}
  const ui=JSON.parse(value); console.log(ui);
  process.exit(ui.home.includes("operador!")&&ui.nav===5?0:1);
});
JS
  then
    echo 'PASS: original and test both installed; Android WebView rendered the home screen and all five menu buttons.'
    exit 0
  fi
  if adb shell uiautomator dump /sdcard/agro-smoke.xml >/dev/null 2>&1 &&
     adb pull /sdcard/agro-smoke.xml "${RUNNER_TEMP:-/tmp}/agro-smoke.xml" >/dev/null 2>&1 &&
     grep -q 'operador!' "${RUNNER_TEMP:-/tmp}/agro-smoke.xml"; then
    echo 'PASS: original and test both installed; Android WebView rendered the test home screen.'
    exit 0
  fi
  sleep 2
done
echo 'The test home screen did not appear in Android.' >&2
head -c 8000 "${RUNNER_TEMP:-/tmp}/agro-smoke.xml" 2>/dev/null || true
adb logcat -d -t 900 | grep -E 'chromium|com\.agroaplic|FATAL EXCEPTION' | tail -100 || true
exit 1
