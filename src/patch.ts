import path from "node:path";
import { fileURLToPath } from "node:url";

import { readUtf8, writeUtf8IfChanged } from "./core/files.js";
import {
  insertAfterOnce,
  insertBeforeOnce,
  replaceEvery,
  replaceOnce,
} from "./core/text-edit.js";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const featureRoot = path.join(repositoryRoot, "features", "server-switch", "files");

export interface PatchResult {
  changedFiles: string[];
}

async function editFile(
  root: string,
  relative: string,
  changedFiles: string[],
  edit: (source: string) => string,
): Promise<void> {
  const file = path.join(root, relative);
  const original = await readUtf8(file);
  const crlf = original.includes("\r\n");
  let updated = edit(original.replaceAll("\r\n", "\n"));
  if (crlf) updated = updated.replaceAll("\n", "\r\n");
  if (await writeUtf8IfChanged(file, updated)) changedFiles.push(relative);
}

async function installFile(
  root: string,
  relative: string,
  changedFiles: string[],
): Promise<void> {
  const content = await readUtf8(path.join(featureRoot, relative));
  if (await writeUtf8IfChanged(path.join(root, relative), content)) changedFiles.push(relative);
}

const databaseDirectoryAnchor = `  String _databaseDirectory(int slot) {
    final base = '$_supportDir/tdlib';
    return slot == 0 ? base : '$base/account-$slot';
  }`;

const databaseDirectoryReplacement = `  String _databaseDirectory(int slot) =>
      CrossgramServerConfigurationStore.databaseDirectory(
        _supportDir,
        slot,
        serverConfigurationForSlot(slot),
      );`;

const serveDirectoryAnchor = `  String _filesDirectory(int slot) {
    final dbDir = _databaseDirectory(slot);
    return Platform.isAndroid && DownloadStorage.currentRoot != null
        ? DownloadStorage.filesDirectory(DownloadStorage.currentRoot!, slot)
        : '$dbDir/files';
  }`;

const serveDirectoryReplacement = `  String _filesDirectory(int slot) {
    final dbDir = _databaseDirectory(slot);
    if (serverConfigurationForSlot(slot) != null) {
      return joinCrossgramPath(dbDir, 'files');
    }
    return Platform.isAndroid && DownloadStorage.currentRoot != null
        ? DownloadStorage.filesDirectory(DownloadStorage.currentRoot!, slot)
        : '$dbDir/files';
  }`;

const sendParametersAnchor = `    // Exactly once per client: TDLib treats a repeat as an error, and every
    // repeat used to surface as an unhandled "Unexpected setTdlibParameters".
    if (!_parametersSent.add(clientId)) return;

    final dbDir = _databaseDirectory(slot);
    final filesDir = _filesDirectory(slot);
    final api = ApiCredentialsConfig.fromPrefs(_prefs);
    final useCustomApi = api.isUsable;`;

const sendParametersReplacement = `    // Exactly once per client: TDLib treats a repeat as an error, and every
    // repeat used to surface as an unhandled "Unexpected setTdlibParameters".
    if (_parametersSent.contains(clientId)) return;

    final serverConfiguration = serverConfigurationForSlot(slot);
    final api = ApiCredentialsConfig.fromPrefs(_prefs);
    final identity = resolveCrossgramTelegramApiIdentity(
      customApiEnabled: api.enabled,
      customApiId: api.apiId,
      customApiHash: api.apiHash,
      builtInApiId: Secrets.apiId,
      builtInApiHash: Secrets.apiHash,
      hasCustomServer: serverConfiguration != null,
    );
    if (identity == null) {
      debugPrint(
        '🌐 [Crossgram] Telegram API credentials are required for official servers',
      );
      return;
    }
    if (!_parametersSent.add(clientId)) return;

    // TDLib preserves request order for each client, so enqueue the server
    // option immediately before setTdlibParameters. Waiting for the setOption
    // response here deadlocks startup because Mithka's response pump is not
    // guaranteed to be running until after TDLib parameters are submitted.
    _bindings.send(
      clientId,
      jsonEncode(crossgramTdlibOptionRequest(serverConfiguration)),
    );

    final dbDir = _databaseDirectory(slot);
    final filesDir = _filesDirectory(slot);`;

const sendParametersCredentialsAnchor = `        'api_id': useCustomApi ? api.apiId : Secrets.apiId,
        'api_hash': useCustomApi ? api.apiHash.trim() : Secrets.apiHash,`;

const sendParametersCredentialsReplacement = `        'api_id': identity.apiId,
        'api_hash': identity.apiHash,`;

const credentialsMissingPreStartAnchor = `      _credentialsMissing = !Secrets.isConfigured && !customApi.isUsable;

      // Subscribe before start so no early update is missed.`;

const credentialsMissingPreStartReplacement = `      // Crossgram resolves credentials from the active slot after
      // _client.start() has loaded the slot table.

      // Subscribe before start so no early update is missed.`;

const startupCredentialCheckAnchor = `      await _client.start().timeout(_startupTimeout);
      if (_credentialsMissing && !_client.activeIsBotApi) {`;

const startupCredentialCheckReplacement = `      await _client.start().timeout(_startupTimeout);
      final preferences = await SharedPreferences.getInstance();
      final serverConfiguration = CrossgramServerConfigurationStore.load(
        preferences,
        _client.activeSlot,
      );
      final identity = resolveCrossgramTelegramApiIdentity(
        customApiEnabled: customApi.enabled,
        customApiId: customApi.apiId,
        customApiHash: customApi.apiHash,
        builtInApiId: Secrets.apiId,
        builtInApiHash: Secrets.apiHash,
        hasCustomServer: serverConfiguration != null,
      );
      _credentialsMissing = identity == null;
      if (_credentialsMissing && !_client.activeIsBotApi) {`;

const serverManagementMethods = `  String serverConfigurationRawForSlot(int slot) =>
      CrossgramServerConfigurationStore.loadRaw(_prefs, slot);

  CrossgramServerConfiguration? serverConfigurationForSlot(int slot) =>
      CrossgramServerConfigurationStore.load(_prefs, slot);

  Future<void> applyServerConfiguration(
    int slot,
    CrossgramServerConfiguration? configuration,
  ) async {
    if (!_slots.contains(slot)) {
      throw ArgumentError.value(slot, 'slot', 'is not configured');
    }
    if (_botApiAccountForSlot.containsKey(slot)) {
      throw StateError('Bot API accounts do not use a TDLib server');
    }
    if (_isShuttingDown || _shutdownComplete) {
      throw StateError('TDLib is shutting down');
    }

    final oldClientId = _clientForSlot[slot];
    if (oldClientId != null) {
      // The old client's updates describe the database for the old server.
      // Suppress them the way an internal database reset does so AuthManager
      // does not treat the old client's authorizationStateClosed as a logout.
      _retiredForReset.add(oldClientId);
      if (!await _closeClientForSlot(slot)) {
        // A client whose initialization never completed may not acknowledge
        // close. Continue with local cleanup so the user can recover by changing
        // the server instead of leaving the Server page disabled forever.
        debugPrint(
          '🌐 [Crossgram] forcing client recreation after close timeout: $slot',
        );
      }
      TdFileCenter.shared.clearSlot(slot);
    }

    if (configuration == null) {
      await CrossgramServerConfigurationStore.clear(_prefs, slot);
    } else {
      await CrossgramServerConfigurationStore.save(_prefs, slot, configuration);
    }
    if (oldClientId == null) return;
    _ensureAcceptingNewClients();
    final newClientId = _bindings.createClientId();
    _clientForSlot[slot] = newClientId;
    _slotForClient[newClientId] = slot;
    if (slot == _activeSlot) _activeClientId = newClientId;
    _persist();
    unawaited(_persistLiveClientIds());
    _bindings.send(newClientId, _tdActivateRequest);
  }

`;

export async function patchMithka(root: string): Promise<PatchResult> {
  const changedFiles: string[] = [];
  for (const relative of [
    "lib/settings/crossgram_server_config.dart",
    "lib/settings/crossgram_server_view.dart",
    "test/crossgram_server_config_test.dart",
  ]) {
    await installFile(root, relative, changedFiles);
  }

  await editFile(root, "lib/tdlib/td_client.dart", changedFiles, (source) => {
    source = insertAfterOnce(
      source,
      "import '../platform/process_engine.dart';",
      "\nimport '../settings/crossgram_server_config.dart';",
      "import '../settings/crossgram_server_config.dart';",
      "lib/tdlib/td_client.dart",
    );
    source = replaceOnce(
      source,
      databaseDirectoryAnchor,
      databaseDirectoryReplacement,
      "CrossgramServerConfigurationStore.databaseDirectory(",
      "lib/tdlib/td_client.dart",
    );
    source = replaceOnce(
      source,
      serveDirectoryAnchor,
      serveDirectoryReplacement,
      "return joinCrossgramPath(dbDir, 'files');",
      "lib/tdlib/td_client.dart",
    );
    source = insertBeforeOnce(
      source,
      "  // MARK: - Routing (on the main isolate)",
      serverManagementMethods,
      "Future<void> applyServerConfiguration(",
      "lib/tdlib/td_client.dart",
    );
    source = replaceOnce(
      source,
      `  Future<void> _closeAndForgetSlot(int slot) {
    _slots.remove(slot);
    if (_accountLeases.requestClose(slot)) {
      return _startClosingSlot(slot);
    }
    return Future<void>.value();
  }`,
      `  Future<void> _closeAndForgetSlot(int slot) {
    _slots.remove(slot);
    unawaited(CrossgramServerConfigurationStore.clear(_prefs, slot));
    if (_accountLeases.requestClose(slot)) {
      return _startClosingSlot(slot);
    }
    return Future<void>.value();
  }`,
      "unawaited(CrossgramServerConfigurationStore.clear(_prefs, slot));",
      "lib/tdlib/td_client.dart",
    );
    source = replaceOnce(
      source,
      sendParametersAnchor,
      sendParametersReplacement,
      "final serverConfiguration = serverConfigurationForSlot(slot);",
      "lib/tdlib/td_client.dart",
    );
    return replaceOnce(
      source,
      sendParametersCredentialsAnchor,
      sendParametersCredentialsReplacement,
      "'api_id': identity.apiId,",
      "lib/tdlib/td_client.dart",
    );
  });

  await editFile(root, "lib/auth/auth_manager.dart", changedFiles, (source) => {
    source = insertAfterOnce(
      source,
      "import 'package:mithka/notifications/scope_notification_settings.dart';",
      "\nimport 'package:shared_preferences/shared_preferences.dart';",
      "import 'package:shared_preferences/shared_preferences.dart';",
      "lib/auth/auth_manager.dart",
    );
    source = insertBeforeOnce(
      source,
      "import '../settings/network_proxy/api_credentials_config.dart';",
      "import '../settings/crossgram_server_config.dart';\n",
      "import '../settings/crossgram_server_config.dart';",
      "lib/auth/auth_manager.dart",
    );
    source = replaceOnce(
      source,
      credentialsMissingPreStartAnchor,
      credentialsMissingPreStartReplacement,
      "Crossgram resolves credentials from the active slot after",
      "lib/auth/auth_manager.dart",
    );
    return replaceOnce(
      source,
      startupCredentialCheckAnchor,
      startupCredentialCheckReplacement,
      "final serverConfiguration = CrossgramServerConfigurationStore.load(",
      "lib/auth/auth_manager.dart",
    );
  });

  await editFile(root, "lib/notifications/notification_controller.dart", changedFiles, (source) => {
    return replaceOnce(
      source,
      `        windows: WindowsInitializationSettings(
          appName: 'Mithka',
          appUserModelId: 'Iebb.Mithka.Desktop',
          guid: '19a46b98-1781-4d9e-92ed-bd0576e48e2d',
        ),`,
      `        windows: WindowsInitializationSettings(
          appName: 'Crossgram Mithka',
          appUserModelId: 'CrossgramProject.CrossgramMithka',
          guid: '91476cab-1c37-54a5-a107-03952c21983a',
        ),`,
      "appUserModelId: 'CrossgramProject.CrossgramMithka'",
      "lib/notifications/notification_controller.dart",
    );
  });

  await editFile(root, "lib/main.dart", changedFiles, (source) => {
    return replaceOnce(
      source,
      "    NotificationController.shared.start(widget.prefs);",
      `    unawaited(
      NotificationController.shared.start(widget.prefs).catchError((
        Object error,
        StackTrace stackTrace,
      ) {
        debugPrint('🔔 [Crossgram] notification startup failed: $error');
        debugPrintStack(stackTrace: stackTrace);
      }),
    );`,
      "notification startup failed",
      "lib/main.dart",
    );
  });

  await editFile(root, "lib/auth/login_view.dart", changedFiles, (source) => {
    source = insertBeforeOnce(
      source,
      "import '../settings/language_settings_view.dart';",
      "import '../settings/crossgram_server_view.dart';\n",
      "import '../settings/crossgram_server_view.dart';",
      "lib/auth/login_view.dart",
    );
    source = insertBeforeOnce(
      source,
      "        if (!_showBotLogin) _proxyIconButton(),",
      `        if (!_showBotLogin)
          _loginIconButton(
            key: const ValueKey('login-server'),
            icon: HeroAppIcons.server,
            tooltip: 'Server',
            enabled: !auth.isWorking,
            onTap: _openServerSetup,
          ),
`,
      "            tooltip: 'Server',",
      "lib/auth/login_view.dart",
    );
    source = insertBeforeOnce(
      source,
      `        _sidebarRow(
          key: const ValueKey('login-terms'),`,
      `        if (!_showBotLogin)
          _sidebarRow(
            key: const ValueKey('login-server'),
            icon: HeroAppIcons.server,
            label: 'Server',
            onTap: _openServerSetup,
            wrap: duo,
          ),
`,
      "            label: 'Server',",
      "lib/auth/login_view.dart",
    );
    return insertBeforeOnce(
      source,
      "  Widget _proxyIconButton() => ProfileProxyButton(",
      `  Future<void> _openServerSetup() async {
    final auth = context.read<AuthManager>();
    await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => CrossgramServerView(onSaved: auth.retryStart),
      ),
    );
  }

`,
      "Future<void> _openServerSetup()",
      "lib/auth/login_view.dart",
    );
  });

  await editFile(root, "lib/settings/settings_view.dart", changedFiles, (source) => {
    source = insertBeforeOnce(
      source,
      "import 'desktop_hotkey_settings_view.dart';",
      "import 'crossgram_server_view.dart';\n",
      "import 'crossgram_server_view.dart';",
      "lib/settings/settings_view.dart",
    );
    source = insertBeforeOnce(
      source,
      `      _SettingsDestination(
        id: 'mithka-advanced',
        owner: _SettingsOwner.mithka,`,
      `      _SettingsDestination(
        id: 'crossgram-server',
        owner: _SettingsOwner.mithka,
        group: 7,
        order: 25,
        titleKey: 'Server',
        icon: HeroAppIcons.server,
        destination: () => const CrossgramServerView(),
        searchTerms: const [
          'server',
          'crossgram',
          'custom server',
          'telegram server',
          'datacenter',
        ],
      ),
`,
      "        id: 'crossgram-server',",
      "lib/settings/settings_view.dart",
    );
    return replaceOnce(
      source,
      `      'mithka-proxy',
      'mithka-advanced',`,
      `      'mithka-proxy',
      'crossgram-server',
      'mithka-advanced',`,
      "      'mithka-proxy',\n      'crossgram-server',\n      'mithka-advanced',",
      "lib/settings/settings_view.dart",
    );
  });

  await patchBranding(root, changedFiles);
  changedFiles.sort();
  return { changedFiles };
}

async function patchBranding(root: string, changedFiles: string[]): Promise<void> {
  await editFile(root, "android/app/build.gradle.kts", changedFiles, (source) => {
    source = replaceOnce(
      source,
      "ad\\\\.neko\\\\.mithka",
      "org\\\\.crossgram\\\\.mithka",
      "org\\\\.crossgram\\\\.mithka",
      "android/app/build.gradle.kts",
    );
    return replaceOnce(
      source,
      'applicationId = "ad.neko.mithka"',
      'applicationId = "org.crossgram.mithka"',
      'applicationId = "org.crossgram.mithka"',
      "android/app/build.gradle.kts",
    );
  });

  await editFile(root, "android/app/src/main/AndroidManifest.xml", changedFiles, (source) =>
    replaceEvery(
      source,
      'android:label="Mithka"',
      'android:label="Crossgram Mithka"',
      'android:label="Crossgram Mithka"',
      "android/app/src/main/AndroidManifest.xml",
    ));

  await editFile(root, "linux/CMakeLists.txt", changedFiles, (source) => {
    source = replaceOnce(
      source,
      'set(BINARY_NAME "mithka")',
      'set(BINARY_NAME "crossgram_mithka")',
      'set(BINARY_NAME "crossgram_mithka")',
      "linux/CMakeLists.txt",
    );
    return replaceOnce(
      source,
      'set(APPLICATION_ID "ad.neko.mithka")',
      'set(APPLICATION_ID "org.crossgram.mithka")',
      'set(APPLICATION_ID "org.crossgram.mithka")',
      "linux/CMakeLists.txt",
    );
  });

  await editFile(root, "windows/CMakeLists.txt", changedFiles, (source) => replaceOnce(
    source,
    'set(BINARY_NAME "mithka")',
    'set(BINARY_NAME "crossgram_mithka")',
    'set(BINARY_NAME "crossgram_mithka")',
    "windows/CMakeLists.txt",
  ));

  await editFile(root, "windows/runner/Runner.rc", changedFiles, (source) => {
    if (source.includes('VALUE "ProductName", "Crossgram Mithka"')) return source;
    for (const [from, to] of [
      ['VALUE "CompanyName", "ad.neko"', 'VALUE "CompanyName", "Crossgram Project"'],
      ['VALUE "FileDescription", "Mithka"', 'VALUE "FileDescription", "Crossgram Mithka"'],
      ['VALUE "InternalName", "mithka"', 'VALUE "InternalName", "crossgram_mithka"'],
      ['VALUE "OriginalFilename", "mithka.exe"', 'VALUE "OriginalFilename", "crossgram_mithka.exe"'],
      ['VALUE "ProductName", "Mithka"', 'VALUE "ProductName", "Crossgram Mithka"'],
    ] as const) {
      if (!source.includes(from)) throw new Error(`windows/runner/Runner.rc: missing ${from}`);
      source = source.replace(from, to);
    }
    return source;
  });

  await editFile(root, "windows/runner/main.cpp", changedFiles, (source) => {
    source = replaceOnce(
      source,
      'constexpr const wchar_t kPrimaryWindowTitle[] = L"mithka";',
      'constexpr const wchar_t kPrimaryWindowTitle[] = L"Crossgram Mithka";',
      'constexpr const wchar_t kPrimaryWindowTitle[] = L"Crossgram Mithka";',
      "windows/runner/main.cpp",
    );
    return replaceOnce(
      source,
      'child->Create(L"Mithka Video", child_origin, child_size)',
      'child->Create(L"Crossgram Mithka Video", child_origin, child_size)',
      'child->Create(L"Crossgram Mithka Video", child_origin, child_size)',
      "windows/runner/main.cpp",
    );
  });

  await editFile(root, "macos/Runner/Configs/AppInfo.xcconfig", changedFiles, (source) => {
    source = replaceOnce(
      source,
      "PRODUCT_NAME = Mithka",
      "PRODUCT_NAME = Crossgram Mithka",
      "PRODUCT_NAME = Crossgram Mithka",
      "macos/Runner/Configs/AppInfo.xcconfig",
    );
    source = replaceOnce(
      source,
      "PRODUCT_BUNDLE_IDENTIFIER = ad.neko.mithka",
      "PRODUCT_BUNDLE_IDENTIFIER = org.crossgram.mithka",
      "PRODUCT_BUNDLE_IDENTIFIER = org.crossgram.mithka",
      "macos/Runner/Configs/AppInfo.xcconfig",
    );
    return replaceOnce(
      source,
      "PRODUCT_COPYRIGHT = Copyright © 2026 ad.neko. All rights reserved.",
      "PRODUCT_COPYRIGHT = Copyright © 2026 Crossgram contributors.",
      "PRODUCT_COPYRIGHT = Copyright © 2026 Crossgram contributors.",
      "macos/Runner/Configs/AppInfo.xcconfig",
    );
  });

  await editFile(root, "ios/Runner/Info.plist", changedFiles, (source) => replaceEvery(
    source,
    "<string>Mithka</string>",
    "<string>Crossgram Mithka</string>",
    "<string>Crossgram Mithka</string>",
    "ios/Runner/Info.plist",
  ));

  await editFile(root, "ios/Runner.xcodeproj/project.pbxproj", changedFiles, (source) => {
    source = replaceEvery(
      source,
      "ad.neko.mithka",
      "org.crossgram.mithka",
      "org.crossgram.mithka",
      "ios/Runner.xcodeproj/project.pbxproj",
    );
    return replaceEvery(
      source,
      "INFOPLIST_KEY_CFBundleDisplayName = Mithka;",
      'INFOPLIST_KEY_CFBundleDisplayName = "Crossgram Mithka";',
      'INFOPLIST_KEY_CFBundleDisplayName = "Crossgram Mithka";',
      "ios/Runner.xcodeproj/project.pbxproj",
    );
  });
}

export async function patchMithkaTdjsonHelper(root: string): Promise<PatchResult> {
  const changedFiles: string[] = [];
  await editFile(root, "scripts/build-android-libs.sh", changedFiles, (source) => {
    source = insertBeforeOnce(
      source,
      "build_openssl() {",
      `apply_crossgram_patch() {
  local source="$1"
  : "\${CROSSGRAM_TDLIB_PATCHER:?CROSSGRAM_TDLIB_PATCHER is required}"
  (
    cd "$CROSSGRAM_TDLIB_PATCHER"
    corepack yarn install --immutable
    corepack yarn patch:source --source "$source"
  )
  test -f "$source/td/telegram/CrossgramDirectDownload.cpp"
  grep -q 'crossgram.getFileUrl' \
    "$source/td/generate/scheme/telegram_api.tl"
}

`,
      "apply_crossgram_patch()",
      "scripts/build-android-libs.sh",
    );
    return insertAfterOnce(
      source,
      "prepare_td_source\napply_mithka_patches",
      "\napply_crossgram_patch \"$TD_SRC\"",
      "apply_crossgram_patch \"$TD_SRC\"",
      "scripts/build-android-libs.sh",
    );
  });

  await editFile(root, "scripts/build-ios-xcframework.sh", changedFiles, (source) => {
    source = insertBeforeOnce(
      source,
      "patch_openssl_for_sim_arm64() {",
      `apply_crossgram_patch() {
  local source="$1"
  : "\${CROSSGRAM_TDLIB_PATCHER:?CROSSGRAM_TDLIB_PATCHER is required}"
  (
    cd "$CROSSGRAM_TDLIB_PATCHER"
    corepack yarn install --immutable
    corepack yarn patch:source --source "$source"
  )
  test -f "$source/td/telegram/CrossgramDirectDownload.cpp"
  grep -q 'crossgram.getFileUrl' \
    "$source/td/generate/scheme/telegram_api.tl"
}

`,
      "apply_crossgram_patch()",
      "scripts/build-ios-xcframework.sh",
    );
    return insertAfterOnce(
      source,
      `apply_mithka_patches "$GENERATED_TD_SRC"`,
      `
apply_crossgram_patch "$GENERATED_TD_SRC"`,
      "apply_crossgram_patch \"$GENERATED_TD_SRC\"",
      "scripts/build-ios-xcframework.sh",
    );
  });

  await editFile(root, "scripts/build-desktop-lib.sh", changedFiles, (source) => {
    source = insertBeforeOnce(
      source,
      "build_macos_openssl() {",
      `apply_crossgram_patch() {
  local source="$1"
  : "\${CROSSGRAM_TDLIB_PATCHER:?CROSSGRAM_TDLIB_PATCHER is required}"
  (
    cd "$CROSSGRAM_TDLIB_PATCHER"
    corepack yarn install --immutable
    corepack yarn patch:source --source "$source"
  )
  test -f "$source/td/telegram/CrossgramDirectDownload.cpp"
  grep -q 'crossgram.getFileUrl' \
    "$source/td/generate/scheme/telegram_api.tl"
}

`,
      "apply_crossgram_patch()",
      "scripts/build-desktop-lib.sh",
    );
    return insertAfterOnce(
      source,
      `  "$ROOT/scripts/apply-mithka-patches.sh" "$TD_SOURCE"`,
      `
apply_crossgram_patch "$TD_SOURCE"`,
      `apply_crossgram_patch "$TD_SOURCE"`,
      "scripts/build-desktop-lib.sh",
    );
  });
  changedFiles.sort();
  return { changedFiles };
}
