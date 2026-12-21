import { copyFile, mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { patchMithka } from "../src/patch.js";

const sourceRoot = process.env.CROSSGRAM_MITHKA_SOURCE;
const inputs = [
  "android/app/build.gradle.kts",
  "android/app/src/main/AndroidManifest.xml",
  "ios/Runner.xcodeproj/project.pbxproj",
  "ios/Runner/Info.plist",
  "lib/auth/auth_manager.dart",
  "lib/auth/login_view.dart",
  "lib/main.dart",
  "lib/notifications/notification_controller.dart",
  "lib/settings/settings_view.dart",
  "lib/tdlib/td_client.dart",
  "linux/CMakeLists.txt",
  "macos/Runner/Configs/AppInfo.xcconfig",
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
      "android/app/build.gradle.kts",
      "android/app/src/main/AndroidManifest.xml",
      "ios/Runner.xcodeproj/project.pbxproj",
      "ios/Runner/Info.plist",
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
    const settings = (await readFile(path.join(root, "lib/settings/settings_view.dart"), "utf8"))
      .replaceAll("\r\n", "\n");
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
    expect(client).toContain("void _sendParameters(int clientId)");
    expect(client).toContain("if (_parametersSent.contains(clientId)) return;");
    expect(client).toContain("if (!_parametersSent.add(clientId)) return;");
    expect(client).toContain("final filesDir = _filesDirectory(slot);");
    expect(client).toContain("if (serverConfigurationForSlot(slot) != null) {");
    expect(client).toContain("return joinCrossgramPath(dbDir, 'files');");
    expect(client).toContain("_retiredForReset.add(oldClientId);");
    expect(client).not.toContain("_persistDebugLiveClientIds");
    expect(client).not.toContain("unawaited(_sendParameters(clientId));");
    const identityGate = client.indexOf("if (identity == null) {");
    const addParameters = client.indexOf("if (!_parametersSent.add(clientId)) return;");
    expect(identityGate).toBeGreaterThan(-1);
    expect(addParameters).toBeGreaterThan(identityGate);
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
    expect(auth).toContain("_credentialsMissing = identity == null;");
    const clientStart = auth.indexOf("await _client.start().timeout(_startupTimeout);");
    const configLoad = auth.indexOf(
      "final serverConfiguration = CrossgramServerConfigurationStore.load(",
    );
    expect(clientStart).toBeGreaterThan(-1);
    expect(configLoad).toBeGreaterThan(clientStart);
    expect(auth).not.toContain("_recoverInitializingState");
    expect(notifications).toContain("WindowsInitializationSettings(");
    expect(notifications).toContain("CrossgramProject.CrossgramMithka");
    expect(notifications).toContain("91476cab-1c37-54a5-a107-03952c21983a");
    expect(notifications).not.toContain("appName: 'Mithka'");
    expect(main).toContain("NotificationController.shared.start(widget.prefs).catchError");
    expect(main).toContain("notification startup failed");
    expect(login).toContain("CrossgramServerView(onSaved: auth.retryStart)");
    expect(login).toContain("key: const ValueKey('login-server')");
    expect(login).toContain("onTap: _openServerSetup,");
    expect(login).toContain("label: 'Server',");
    expect(serverView).toContain("SharedPreferences.getInstance()");
    expect(serverView).toContain("if (TdClient.shared.hasActiveClient)");
    expect(client).toContain("forcing client recreation after close timeout");
    expect(settings).toContain("HeroAppIcons.server");
    expect(settings).toContain("id: 'crossgram-server'");
    expect(settings).toContain("'mithka-proxy',\n      'crossgram-server',\n      'mithka-advanced',");
    expect(androidGradle).toContain('applicationId = "org.crossgram.mithka"');
    expect(androidManifest).toContain('android:label="Crossgram Mithka"');
    expect(linux).toContain('set(APPLICATION_ID "org.crossgram.mithka")');
    expect(windows).toContain('set(BINARY_NAME "crossgram_mithka")');
  });
});
