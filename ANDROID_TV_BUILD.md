# Pitchline FC — Android TV Build & Sideload Guide

## Architecture & Engine Note

Pitchline FC is a real-time 3D football simulation built with **Three.js (WebGL2 PBR)**, **TypeScript**, and **React + Vite**, packaged for Android TV via a hardware-accelerated native Android Gradle wrapper in `android/` (`WebViewAssetLoader` + Leanback manifest + direct `dispatchKeyEvent` forwarding).

- **Why Three.js instead of Unity/Godot**: This repository runs inside a web-native Node/Vite workspace so the full 3D game is immediately playable in the browser without requiring the Unity Editor or Godot binary, while still compiling into a standalone offline Android TV APK via Gradle.
- **Modular separation**: All simulation systems (`PhysicsSystem`, `BallController`, `PlayerController`, `AIManager`, `GoalkeeperAI`, `MatchRulesManager`, `MatchEngine`, `RemoteInputManager`, `SaveSystem`) are strictly decoupled from Three.js and the DOM so the automated QA test suite (`npm test`) executes headlessly.
- **Scope notes**: Teams use original club rosters and likenesses (no licensed third-party club/player IP). Character animation uses procedural hierarchical skeletal kinematics rather than external motion-capture clips, and audio is synthesized procedurally via the Web Audio API.

## Xiaomi Mi TV Stick Remote Controls

| Remote Button | Menu | In-Match (Attack) | In-Match (Defense) | Set Pieces |
| --- | --- | --- | --- | --- |
| D-Pad | Move focus | Move & aim pass/shot | Move defender | Adjust aim angle |
| Center / OK (Short) | Select | Ground pass (smart-targeted) | Switch nearest defender | Take pass/kick |
| Center / OK (Hold) | Select | Shoot near goal / cross wide / lofted pass | Standing tackle (slide at high charge) / jump | Charge kick power |
| Back | Previous screen | Open Pause & quick tactics (never quits directly) | Open Pause & quick tactics | Open Pause |
| Play / Pause | — | Toggle Pause | Toggle Pause | Toggle Pause |

## Automated APK Build (GitHub Actions)

1. Push this repository to GitHub (or run **Actions -> Build Android TV APK -> Run workflow**).
2. The workflow automatically:
   - Installs Node 22 dependencies (`npm install --legacy-peer-deps`), runs `npm run lint` and `npm test`.
   - Builds `dist/` and copies it into `android/app/src/main/assets/public/`.
   - Verifies Leanback, optional touchscreen, TV banner, and landscape flags in `AndroidManifest.xml`.
   - Compiles both `pitchline-fc-debug.apk` and `pitchline-fc-release.apk` using JDK 17, Android SDK 36, and Gradle 9.9.4.
   - Uploads both APKs as workflow artifacts.
3. Push a tag such as `v1.0.0` (`git tag v1.0.0 && git push origin v1.0.0`) to publish a GitHub Release with both APKs attached.
4. *(Optional production signing)* Add repository secrets `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, and `KEY_PASSWORD`. Without them, the release APK is signed with the debug keystore so it can still be sideloaded immediately via ADB.

## Sideloading on Xiaomi Mi TV Stick (ADB)

1. On your Xiaomi Mi TV Stick:
   - Open **Settings → Device Preferences → About**, then click **Build** 7 times to unlock Developer Options.
   - Open **Settings → Device Preferences → Developer Options** and enable **USB debugging** (or **Network debugging** over Wi-Fi).
   - Note your Stick's IP address under **Settings → Network & Internet**.
2. On your computer (with Android Platform Tools installed):
   ```bash
   adb connect <MI_TV_STICK_IP>:5555
   # Approve the RSA debugging prompt shown on your TV screen
   adb install -r pitchline-fc-release.apk
   ```
3. Launch **Pitchline FC** from the Android TV Apps row (or run):
   ```bash
   adb shell monkey -p com.pitchlinefc.tv -c android.intent.category.LEANBACK_LAUNCHER 1
   ```
4. Keep **Settings → Graphics Quality** on **Auto** for Mi TV Stick 1080p (Mali-450) and 4K (Mali-G31) dynamic resolution scaling.

## Local Development & Testing

```bash
npm install
npm run lint     # TypeScript strict check
npm test         # Automated physics, AI, rules, remote, menu, save & stability tests
npm run dev      # Start browser preview on port 3000
npm run build    # Production web build -> dist/
npm run android:sync  # Build and copy dist/ into android/app/src/main/assets/public/
```
