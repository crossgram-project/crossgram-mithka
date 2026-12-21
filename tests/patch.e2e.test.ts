import { copyFile, mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { patchMithka } from "../src/patch.js";

const sourceRoot = process.env.CROSSGRAM_MITHKA_SOURCE;
const inputs = [
  ".github/workflows/google-play.yml",
  ".github/workflows/release.yml",
  "android/app/build.gradle.kts",
  "android/app/src/main/AndroidManifest.xml",
  "ios/Runner.xcodeproj/project.pbxproj",
  "ios/Runner/Info.plist",
  "ios/ci_scripts/ci_post_clone.sh",
  "lib/auth/auth_manager.dart",
  "lib/auth/login_view.dart",
  "lib/main.dart",
  "lib/notifications/notification_controller.dart",
  "lib/settings/settings_view.dart",
  "lib/tdlib/td_client.dart",
  "linux/CMakeLists.txt",
  "macos/Runner/Configs/AppInfo.xcconfig",
  "scripts/build-tdjson-android.sh",
  "scripts/build-tdjson-desktop.sh",
  "scripts/build-tdjson-ios.sh",
  "windows/CMakeLists.txt",
  "windows/runner/Runner.rc",
  "windows/runner/main.cpp",
];

describe("current Mithka source patch", () => {
  let root = "";

  beforeAll(async () => {
    if (!sourceRoot) throw new Error("CROSSGRAM_MITHKA_SOURCE must point to a Mithka checkout");
    root = await mkdtemp(path.join(os.tmpdir(), "crossgram-mithka-e2e-"));
    for (const relative of inputs) {
      const target = path.join(root, relative);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(path.join(sourceRoot, relative), target);
    }
  });

  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("patches real upstream anchors and is idempotent", async () => {
    const first = await patchMithka(root);
    expect(first.changedFiles).toEqual([
      ".github/workflows/google-play.yml",
      ".github/workflows/release.yml",
      "android/app/build.gradle.kts",
      "android/app/src/main/AndroidManifest.xml",
      "ios/Runner.xcodeproj/project.pbxproj",
      "ios/Runner/Info.plist",
      "ios/ci_scripts/ci_post_clone.sh",
      "lib/auth/auth_manager.dart",
      "lib/auth/login_view.dart",
      "lib/main.dart",
      "lib/notifications/notification_controller.dart",
      "lib/settings/crossgram_server_config.dart",
      "lib/settings/crossgram_server_view.dart",
      "lib/settings/settings_view.dart",
      "lib/tdlib/td_client.dart",
      "linux/CMakeLists.txt",
      "macos/Runner/Configs/AppInfo.xcconfig",
      "scripts/build-tdjson-android.sh",
      "scripts/build-tdjson-desktop.sh",
      "scripts/build-tdjson-ios.sh",
      "test/crossgram_server_config_test.dart",
      "windows/CMakeLists.txt",
      "windows/runner/Runner.rc",
      "windows/runner/main.cpp",
    ]);
    expect((await patchMithka(root)).changedFiles).toEqual([]);

    const client = (await readFile(path.join(root, "lib/tdlib/td_client.dart"), "utf8"))
      .replaceAll("\r\n", "\n");
    const auth = await readFile(path.join(root, "lib/auth/auth_manager.dart"), "utf8");
    const login = await readFile(path.join(root, "lib/auth/login_view.dart"), "utf8");
    const main = await readFile(path.join(root, "lib/main.dart"), "utf8");
    const notifications = await readFile(
      path.join(root, "lib/notifications/notification_controller.dart"),
      "utf8",
    );
    const serverView = await readFile(
      path.join(root, "lib/settings/crossgram_server_view.dart"),
      "utf8",
    );
    const serverConfig = await readFile(
      path.join(root, "lib/settings/crossgram_server_config.dart"),
      "utf8",
    );
    const settings = await readFile(path.join(root, "lib/settings/settings_view.dart"), "utf8");
    const desktop = await readFile(path.join(root, "scripts/build-tdjson-desktop.sh"), "utf8");
    const android = await readFile(path.join(root, "scripts/build-tdjson-android.sh"), "utf8");
    const androidGradle = await readFile(path.join(root, "android/app/build.gradle.kts"), "utf8");
    const androidManifest = await readFile(
      path.join(root, "android/app/src/main/AndroidManifest.xml"),
      "utf8",
    );
    const linux = await readFile(path.join(root, "linux/CMakeLists.txt"), "utf8");
    const windows = await readFile(path.join(root, "windows/CMakeLists.txt"), "utf8");

    const serverOption = client.indexOf(
      "jsonEncode(crossgramTdlibOptionRequest(serverConfiguration))",
    );
    const parameters = client.indexOf("'@type': 'setTdlibParameters'", serverOption);
    expect(serverOption).toBeGreaterThan(-1);
    expect(parameters).toBeGreaterThan(serverOption);
    expect(client).toContain(
      "jsonEncode(crossgramTdlibOptionRequest(serverConfiguration))",
    );
    expect(client).not.toContain(
      "await queryTo(\n          crossgramTdlibOptionRequest(serverConfiguration)",
    );
    expect(client).toContain("Future<void> applyServerConfiguration(");
    expect(client).toContain("CrossgramServerConfigurationStore.databaseDirectory(");
    expect(client).toContain("final filesDir = joinCrossgramPath(dbDir, 'files');");
    expect(serverConfig).toContain(
      "String joinCrossgramPath(String parent, String child) =>",
    );
    expect(serverConfig).toContain(
      "joinCrossgramPath(official, 'crossgram')",
    );
    expect(serverConfig).not.toContain("package:path/path.dart");
    expect(client).toContain("'api_id': identity.apiId");
    expect(client).toContain("hasCustomServer: serverConfiguration != null");
    expect(auth).toContain("final identity = resolveCrossgramTelegramApiIdentity(");
    expect(auth).toContain("CrossgramServerConfigurationStore.load(");
    expect(auth).toContain("unawaited(_recoverInitializingState())");
    const startupWatchdog = auth.indexOf("unawaited(_recoverInitializingState())");
    const clientStart = auth.indexOf("await _client.start()", startupWatchdog);
    expect(startupWatchdog).toBeGreaterThan(-1);
    expect(clientStart).toBeGreaterThan(startupWatchdog);
    expect(auth).toContain("Future<void> _recoverInitializingState()");
    expect(auth).toContain(
      "await Future<void>.delayed(const Duration(seconds: 8))",
    );
    expect(auth).toContain("if (!_client.hasActiveClient)");
    expect(auth).toContain(".timeout(const Duration(seconds: 2))");
    expect(auth).toContain("exposing recovery UI");
    expect(auth).toContain("_set(const AuthWaitPhoneNumber())");
    expect(notifications).toContain("WindowsInitializationSettings(");
    expect(notifications).toContain("CrossgramProject.CrossgramMithka");
    expect(notifications).toContain("91476cab-1c37-54a5-a107-03952c21983a");
    expect(notifications).toContain("local notification initialization failed");
    expect(notifications).toContain("_notificationsAvailable = false");
    expect(main).toContain("NotificationController.shared.start(widget.prefs).catchError");
    expect(main).toContain("notification startup failed");
    expect(login).toContain("CrossgramServerView(onSaved: auth.retryStart)");
    expect(serverView).toContain("SharedPreferences.getInstance()");
    expect(serverView).toContain("if (TdClient.shared.hasActiveClient)");
    expect(client).toContain("forcing client recreation after close timeout");
    expect(settings).toContain("HeroAppIcons.server");
    expect(desktop).toContain("apply_crossgram_tdlib_patch");
    expect(desktop).toContain("CrossgramDirectDownload.cpp");
    expect(desktop).toContain("MITHKA_TDJSON_REF");
    expect(desktop).not.toContain('clone --depth 1 --branch "$TDJSON_RELEASE_TAG"');
    expect(desktop).toContain('git -C "$HELPER_ROOT" config core.autocrlf false');
    expect(desktop).toContain('git -C "$TD_SOURCE" config core.autocrlf false');
    expect(desktop).toContain(
      'git -C "$CROSSGRAM_TDLIB_PATCHER" fetch --depth 1 origin',
    );
    expect(desktop).toContain(
      'git -C "$CROSSGRAM_TDLIB_PATCHER" reset --hard FETCH_HEAD',
    );
    expect(desktop).not.toContain('clone --depth 1 --branch "$CROSSGRAM_TDLIB_REF"');
    expect(android).toContain("mithka-session-backup.patch");
    expect(android).toContain("corepack yarn patch:source --source");
    expect(android).toContain(
      'git -C "$CROSSGRAM_TDLIB_PATCHER" fetch --depth 1 origin',
    );
    expect(android).not.toContain('clone --depth 1 --branch "$CROSSGRAM_TDLIB_REF"');
    expect(androidGradle).toContain('applicationId = "org.crossgram.mithka"');
    expect(androidManifest).toContain('android:label="Crossgram Mithka"');
    expect(linux).toContain('set(APPLICATION_ID "org.crossgram.mithka")');
    expect(windows).toContain('set(BINARY_NAME "crossgram_mithka")');
  });
});
