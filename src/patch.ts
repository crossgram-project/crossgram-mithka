import path from "node:path";
import { fileURLToPath } from "node:url";

import { readUtf8, writeUtf8IfChanged } from "./core/files.js";
import {
  insertAfterOnce,
  insertBeforeOnce,
  replaceAllExact,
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

const parametersAnchor = `  void _sendParameters(int clientId) {
    final slot = _slotForClient[clientId];
    if (slot == null) return;

    final dbDir = _databaseDirectory(slot);
    final filesDir = '$dbDir/files';
    final api = ApiCredentialsConfig.fromPrefs(_prefs);
    final useCustomApi = api.isUsable;

    _bindings.send(
      clientId,
      jsonEncode({
        '@type': 'setTdlibParameters',
        'use_test_dc': false,
        'database_directory': dbDir,
        'files_directory': filesDir,
        'use_file_database': true,
        'use_chat_info_database': true,
        'use_message_database': true,
        'use_secret_chats': true,
        'api_id': useCustomApi ? api.apiId : Secrets.apiId,
        'api_hash': useCustomApi ? api.apiHash.trim() : Secrets.apiHash,
        'system_language_code': _safeSystemLanguageCode(),
        'device_model': api.resolvedDeviceModel(
          Platform.isIOS ? 'iPhone' : 'Android',
        ),
        'system_version': api.resolvedSystemVersion(_safeSystemVersion()),
        'application_version': api.resolvedApplicationVersion('1.0'),
      }),
    );
    // Ask Telegram's transport for an early server acknowledgement. TDLib
    // emits updateMessageSendAcknowledged only while this option is enabled;
    // without it the delivery indicator must wait for the slower final result.
    _bindings.send(clientId, jsonEncode(quickAckTdlibOptionRequest()));
    if (clientId == _activeClientId) {
      _applySavedProxyToClientOnce(clientId);
    }
  }`;

const parametersReplacement = `  Future<void> _sendParameters(int clientId) async {
    final slot = _slotForClient[clientId];
    if (slot == null) return;

    final serverConfiguration = serverConfigurationForSlot(slot);
    // TDLib preserves request order for each client, so enqueue the server
    // option immediately before setTdlibParameters. Waiting for the setOption
    // response here deadlocks startup because Mithka's response pump is not
    // guaranteed to be running until after TDLib parameters are submitted.
    _bindings.send(
      clientId,
      jsonEncode(crossgramTdlibOptionRequest(serverConfiguration)),
    );

    final dbDir = _databaseDirectory(slot);
    final filesDir = joinCrossgramPath(dbDir, 'files');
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

    _bindings.send(
      clientId,
      jsonEncode({
        '@type': 'setTdlibParameters',
        'use_test_dc': false,
        'database_directory': dbDir,
        'files_directory': filesDir,
        'use_file_database': true,
        'use_chat_info_database': true,
        'use_message_database': true,
        'use_secret_chats': true,
        'api_id': identity.apiId,
        'api_hash': identity.apiHash,
        'system_language_code': _safeSystemLanguageCode(),
        'device_model': api.resolvedDeviceModel(
          Platform.isIOS ? 'iPhone' : 'Android',
        ),
        'system_version': api.resolvedSystemVersion(_safeSystemVersion()),
        'application_version': api.resolvedApplicationVersion('1.0'),
      }),
    );
    // Ask Telegram's transport for an early server acknowledgement. TDLib
    // emits updateMessageSendAcknowledged only while this option is enabled;
    // without it the delivery indicator must wait for the slower final result.
    _bindings.send(clientId, jsonEncode(quickAckTdlibOptionRequest()));
    if (clientId == _activeClientId) {
      _applySavedProxyToClientOnce(clientId);
    }
  }`;

const credentialGateAnchor = `  Future<void> _startAfterCredentialCheck() async {
    final customApi = await ApiCredentialsConfig.load();
    if (!Secrets.isConfigured && !customApi.isUsable) {
      _set(const AuthMissingCredentials());
      return;
    }

`;

const credentialGateReplacement = `  Future<void> _startAfterCredentialCheck() async {
    final customApi = await ApiCredentialsConfig.load();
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
    if (identity == null) {
      _set(const AuthMissingCredentials());
      return;
    }

`;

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
    if (configuration == null) {
      await CrossgramServerConfigurationStore.clear(_prefs, slot);
    } else {
      await CrossgramServerConfigurationStore.save(_prefs, slot, configuration);
    }

    final oldClientId = _clientForSlot[slot];
    if (oldClientId == null) return;
    final closed = Completer<void>();
    _clientClosedWaiters[oldClientId] = closed;
    _bindings.send(oldClientId, jsonEncode({'@type': 'close'}));
    try {
      await closed.future.timeout(const Duration(seconds: 15));
    } on TimeoutException catch (error) {
      // A client whose initialization never completed may not acknowledge
      // close. Continue with local cleanup so the user can recover by changing
      // the server instead of leaving the Server page disabled forever.
      debugPrint(
        '🌐 [Crossgram] forcing client recreation after close timeout: $error',
      );
    } finally {
      if (identical(_clientClosedWaiters[oldClientId], closed)) {
        _clientClosedWaiters.remove(oldClientId);
      }
    }

    if (_clientForSlot[slot] == oldClientId) {
      _clientForSlot.remove(slot);
    }
    _slotForClient.remove(oldClientId);
    TdUserIndex.shared.clearSlot(slot);
    _latestChatFoldersByClient.remove(oldClientId);
    _latestEmojiChatThemesByClient.remove(oldClientId);
    _latestTextCompositionStylesByClient.remove(oldClientId);
    _latestCommunitiesByClient.remove(oldClientId);
    _proxyAppliedClients.remove(oldClientId);

    final newClientId = _bindings.createClientId();
    _clientForSlot[slot] = newClientId;
    _slotForClient[newClientId] = slot;
    if (slot == _activeSlot) _activeClientId = newClientId;
    _persist();
    if (kDebugMode) unawaited(_persistDebugLiveClientIds());
    _bindings.send(
      newClientId,
      jsonEncode({'@type': 'getOption', 'name': 'version'}),
    );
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
      "import '../settings/api_credentials_config.dart';",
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
    source = insertBeforeOnce(
      source,
      "  // MARK: - Routing (on the main isolate)",
      serverManagementMethods,
      "Future<void> applyServerConfiguration(",
      "lib/tdlib/td_client.dart",
    );
    source = replaceOnce(
      source,
      `  void _closeAndForgetSlot(int slot) {
    _closeClientForSlot(slot);
    _slots.remove(slot);
  }`,
      `  void _closeAndForgetSlot(int slot) {
    _closeClientForSlot(slot);
    _slots.remove(slot);
    unawaited(CrossgramServerConfigurationStore.clear(_prefs, slot));
  }`,
      "CrossgramServerConfigurationStore.clear(_prefs, slot)",
      "lib/tdlib/td_client.dart",
    );
    source = replaceOnce(
      source,
      parametersAnchor,
      parametersReplacement,
      "final serverConfiguration = serverConfigurationForSlot(slot);",
      "lib/tdlib/td_client.dart",
    );
    return replaceAllExact(
      source,
      "_sendParameters(clientId);",
      "unawaited(_sendParameters(clientId));",
      6,
      "unawaited(_sendParameters(clientId));",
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
    source = insertAfterOnce(
      source,
      "import '../settings/api_credentials_config.dart';",
      "\nimport '../settings/crossgram_server_config.dart';",
      "import '../settings/crossgram_server_config.dart';",
      "lib/auth/auth_manager.dart",
    );
    source = replaceOnce(
      source,
      credentialGateAnchor,
      credentialGateReplacement,
      "final identity = resolveCrossgramTelegramApiIdentity(",
      "lib/auth/auth_manager.dart",
    );
    source = replaceOnce(
      source,
      "    await _client.start();",
      `    // Start the watchdog before awaiting TDLib startup. A damaged or
    // incompatible persisted profile can stall inside start(), so scheduling
    // recovery afterwards would leave the splash screen up forever.
    unawaited(_recoverInitializingState());
    await _client.start();`,
      "unawaited(_recoverInitializingState())",
      "lib/auth/auth_manager.dart",
    );
    return insertBeforeOnce(
      source,
      "  void retryStart() {",
      `  Future<void> _recoverInitializingState() async {
    await Future<void>.delayed(const Duration(seconds: 8));
    if (_step is! AuthInitializing) return;

    if (!_client.hasActiveClient) {
      debugPrint(
        '🌐 [Crossgram] TDLib startup still has no active client; exposing recovery UI',
      );
      _set(const AuthWaitPhoneNumber());
      return;
    }

    try {
      final state = await _client
          .query({'@type': 'getAuthorizationState'})
          .timeout(const Duration(seconds: 2));
      if (_step is AuthInitializing) _handle(state);
    } catch (error) {
      debugPrint('🌐 [Crossgram] initial authorization state timed out: $error');
      _client.sendParametersForActiveClient();
      if (_step is AuthInitializing) {
        _set(const AuthWaitPhoneNumber());
      }
    }
  }

`,
      "Future<void> _recoverInitializingState()",
      "lib/auth/auth_manager.dart",
    );
  });

  await editFile(root, "lib/notifications/notification_controller.dart", changedFiles, (source) => {
    return replaceOnce(
      source,
      `    await _plugin.initialize(
      settings: const InitializationSettings(
        android: AndroidInitializationSettings('@mipmap/ic_launcher'),
        iOS: DarwinInitializationSettings(
          requestAlertPermission: false,
          requestBadgePermission: false,
          requestSoundPermission: false,
          defaultPresentBanner: false,
          defaultPresentList: false,
          defaultPresentSound: false,
          defaultPresentBadge: false,
        ),
        macOS: DarwinInitializationSettings(
          requestAlertPermission: false,
          requestBadgePermission: false,
          requestSoundPermission: false,
          defaultPresentBanner: false,
          defaultPresentList: false,
          defaultPresentSound: false,
          defaultPresentBadge: false,
        ),
      ),
      onDidReceiveNotificationResponse: _openNotification,
    );`,
      `    try {
      await _plugin.initialize(
        settings: const InitializationSettings(
          android: AndroidInitializationSettings('@mipmap/ic_launcher'),
          iOS: DarwinInitializationSettings(
            requestAlertPermission: false,
            requestBadgePermission: false,
            requestSoundPermission: false,
            defaultPresentBanner: false,
            defaultPresentList: false,
            defaultPresentSound: false,
            defaultPresentBadge: false,
          ),
          macOS: DarwinInitializationSettings(
            requestAlertPermission: false,
            requestBadgePermission: false,
            requestSoundPermission: false,
            defaultPresentBanner: false,
            defaultPresentList: false,
            defaultPresentSound: false,
            defaultPresentBadge: false,
          ),
          windows: WindowsInitializationSettings(
            appName: 'Crossgram Mithka',
            appUserModelId: 'CrossgramProject.CrossgramMithka',
            guid: '91476cab-1c37-54a5-a107-03952c21983a',
          ),
        ),
        onDidReceiveNotificationResponse: _openNotification,
      );
    } catch (error, stackTrace) {
      _notificationsAvailable = false;
      debugPrint(
        '🔔 [Crossgram] local notification initialization failed: $error',
      );
      debugPrintStack(stackTrace: stackTrace);
      _sub = _client.subscribeAll().listen(_handle);
      _ready = true;
      return;
    }`,
      "WindowsInitializationSettings(",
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
    source = insertAfterOnce(
      source,
      "import '../settings/api_credentials_view.dart';",
      "\nimport '../settings/crossgram_server_view.dart';",
      "import '../settings/crossgram_server_view.dart';",
      "lib/auth/login_view.dart",
    );
    source = insertBeforeOnce(
      source,
      "        _proxyIconButton(),",
      "        _serverIconButton(),\n",
      "_serverIconButton(),",
      "lib/auth/login_view.dart",
    );
    return insertBeforeOnce(
      source,
      "  Widget _proxyIconButton() {",
      `  Widget _serverIconButton() {
    final colors = context.colors;
    return Tooltip(
      message: 'Server',
      child: AppInteractiveSurface(
        semanticLabel: 'Server',
        onTap: _openServerSetup,
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: AppIcon(
            HeroAppIcons.server,
            size: 25,
            color: colors.textPrimary,
          ),
        ),
      ),
    );
  }

  Future<void> _openServerSetup() async {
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
    source = insertAfterOnce(
      source,
      "import 'blocking_settings_view.dart';",
      "\nimport 'crossgram_server_view.dart';",
      "import 'crossgram_server_view.dart';",
      "lib/settings/settings_view.dart",
    );
    return insertBeforeOnce(
      source,
      `                    _navRow(
                      context,
                      HeroAppIcons.globe,
                      AppStrings.t(AppStringKeys.proxyTitle),`,
      `                    _navRow(
                      context,
                      HeroAppIcons.server,
                      'Server',
                      const Color(0xFF7467F0),
                      () => const CrossgramServerView(),
                    ),
                    const InsetDivider(leadingInset: 56),
`,
      "() => const CrossgramServerView()",
      "lib/settings/settings_view.dart",
    );
  });

  await patchBranding(root, changedFiles);
  await patchAppNativeBuilds(root, changedFiles);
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
      'window.Create(L"mithka", origin, size)',
      'window.Create(L"Crossgram Mithka", origin, size)',
      'window.Create(L"Crossgram Mithka", origin, size)',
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

async function patchAppNativeBuilds(root: string, changedFiles: string[]): Promise<void> {
  await editFile(root, "scripts/build-tdjson-desktop.sh", changedFiles, (source) => {
    source = insertAfterOnce(
      source,
      `TDJSON_RELEASE_TAG="\${TDJSON_RELEASE_TAG:-tdlib-1.8.66-1b08c83bc078-rebuild-29623073124-1}"`,
      `
MITHKA_TDJSON_REF="\${MITHKA_TDJSON_REF:-d08c607300da55f3086b50ef76ff28802d2b881d}"`,
      "MITHKA_TDJSON_REF=",
      "scripts/build-tdjson-desktop.sh",
    );
    source = insertAfterOnce(
      source,
      `CACHED_LIBRARY="$BUILD_ROOT/artifacts/$(basename "$OUTPUT_LIBRARY")"`,
      `
CROSSGRAM_TDLIB_PATCHER="\${CROSSGRAM_TDLIB_PATCHER:-$BUILD_ROOT/crossgram-tdlib}"
CROSSGRAM_TDLIB_REPO="\${CROSSGRAM_TDLIB_REPO:-https://github.com/crossgram-project/crossgram-tdlib.git}"
CROSSGRAM_TDLIB_REF="\${CROSSGRAM_TDLIB_REF:-main}"`,
      "CROSSGRAM_TDLIB_PATCHER=",
      "scripts/build-tdjson-desktop.sh",
    );
    source = replaceOnce(
      source,
      `if [[ ! -d "$HELPER_ROOT/patches" ]]; then
  rm -rf "$HELPER_ROOT"
  git clone --depth 1 --branch "$TDJSON_RELEASE_TAG" \\
    https://github.com/iebb/mithka-tdjson.git "$HELPER_ROOT"
fi`,
      `if [[ ! -d "$HELPER_ROOT/.git" ]]; then
  rm -rf "$HELPER_ROOT"
  git init "$HELPER_ROOT"
  git -C "$HELPER_ROOT" remote add origin \\
    https://github.com/iebb/mithka-tdjson.git
fi
git -C "$HELPER_ROOT" config core.autocrlf false
git -C "$HELPER_ROOT" fetch --depth 1 origin "$MITHKA_TDJSON_REF"
git -C "$HELPER_ROOT" reset --hard FETCH_HEAD
git -C "$HELPER_ROOT" clean -fdx`,
      "git -C \"$HELPER_ROOT\" fetch --depth 1 origin \"$MITHKA_TDJSON_REF\"",
      "scripts/build-tdjson-desktop.sh",
    );
    source = insertBeforeOnce(
      source,
      `git -C "$TD_SOURCE" fetch --depth 1 origin "$TD_COMMIT"`,
      `git -C "$TD_SOURCE" config core.autocrlf false
`,
      `git -C "$TD_SOURCE" config core.autocrlf false`,
      "scripts/build-tdjson-desktop.sh",
    );
    source = insertBeforeOnce(
      source,
      "build_macos_openssl() {",
      `apply_crossgram_tdlib_patch() {
  if [[ ! -d "$CROSSGRAM_TDLIB_PATCHER/.git" ]]; then
    rm -rf "$CROSSGRAM_TDLIB_PATCHER"
    git init "$CROSSGRAM_TDLIB_PATCHER"
    git -C "$CROSSGRAM_TDLIB_PATCHER" remote add origin \
      "$CROSSGRAM_TDLIB_REPO"
  fi
  git -C "$CROSSGRAM_TDLIB_PATCHER" fetch --depth 1 origin \
    "$CROSSGRAM_TDLIB_REF"
  git -C "$CROSSGRAM_TDLIB_PATCHER" reset --hard FETCH_HEAD
  git -C "$CROSSGRAM_TDLIB_PATCHER" clean -fdx
  (
    cd "$CROSSGRAM_TDLIB_PATCHER"
    corepack yarn install --immutable
    corepack yarn patch:source --source "$TD_SOURCE"
  )
  test -f "$TD_SOURCE/td/telegram/CrossgramDirectDownload.cpp"
  grep -q 'crossgram.getFileUrl' \
    "$TD_SOURCE/td/generate/scheme/telegram_api.tl"
}

`,
      "apply_crossgram_tdlib_patch()",
      "scripts/build-tdjson-desktop.sh",
    );
    return insertBeforeOnce(
      source,
      "build_macos_openssl() {",
      "apply_crossgram_tdlib_patch\n\n",
      "apply_crossgram_tdlib_patch\n\nbuild_macos_openssl()",
      "scripts/build-tdjson-desktop.sh",
    );
  });

  await editFile(root, "scripts/build-tdjson-android.sh", changedFiles, (source) => {
    source = insertAfterOnce(
      source,
      `JNI_DIR="$REPO_ROOT/android/app/src/main/jniLibs"`,
      `
TDJSON_RELEASE_TAG="\${TDJSON_RELEASE_TAG:-tdlib-1.8.66-1b08c83bc078-rebuild-29623073124-1}"
TD_COMMIT="\${TD_COMMIT:-1b08c83bc07888e4b0a6150d36c1364ff03cf930}"
TD_REPO="\${TD_REPO:-https://github.com/tdlib/td.git}"
HELPER_ROOT="\${NATIVE_HELPER_ROOT:-$BUILD_DIR/mithka-tdjson}"
CROSSGRAM_TDLIB_PATCHER="\${CROSSGRAM_TDLIB_PATCHER:-$BUILD_DIR/crossgram-tdlib}"
CROSSGRAM_TDLIB_REPO="\${CROSSGRAM_TDLIB_REPO:-https://github.com/crossgram-project/crossgram-tdlib.git}"
CROSSGRAM_TDLIB_REF="\${CROSSGRAM_TDLIB_REF:-main}"`,
      "CROSSGRAM_TDLIB_PATCHER=",
      "scripts/build-tdjson-android.sh",
    );
    return replaceOnce(
      source,
      `mkdir -p "$BUILD_DIR"
if [[ ! -d "$BUILD_DIR/td" ]]; then
  echo "Cloning TDLib..."
  git clone --depth 1 https://github.com/tdlib/td.git "$BUILD_DIR/td"
fi`,
      `mkdir -p "$BUILD_DIR"
if [[ ! -d "$HELPER_ROOT/patches" ]]; then
  rm -rf "$HELPER_ROOT"
  git clone --depth 1 --branch "$TDJSON_RELEASE_TAG" \
    https://github.com/iebb/mithka-tdjson.git "$HELPER_ROOT"
fi
if [[ ! -d "$BUILD_DIR/td/.git" ]]; then
  rm -rf "$BUILD_DIR/td"
  git init "$BUILD_DIR/td"
  git -C "$BUILD_DIR/td" remote add origin "$TD_REPO"
fi
git -C "$BUILD_DIR/td" fetch --depth 1 origin "$TD_COMMIT"
git -C "$BUILD_DIR/td" reset --hard FETCH_HEAD
git -C "$BUILD_DIR/td" clean -fdx
for patch_name in \
  mithka-session-backup.patch \
  mithka-installed-cloud-themes.patch \
  mithka-community-full-info.patch \
  mithka-transfer-boost.patch; do
  patch_file="$HELPER_ROOT/patches/$patch_name"
  git -C "$BUILD_DIR/td" apply --unidiff-zero --check "$patch_file"
  git -C "$BUILD_DIR/td" apply --unidiff-zero "$patch_file"
done
if [[ ! -d "$CROSSGRAM_TDLIB_PATCHER/.git" ]]; then
  rm -rf "$CROSSGRAM_TDLIB_PATCHER"
  git init "$CROSSGRAM_TDLIB_PATCHER"
  git -C "$CROSSGRAM_TDLIB_PATCHER" remote add origin \
    "$CROSSGRAM_TDLIB_REPO"
fi
git -C "$CROSSGRAM_TDLIB_PATCHER" fetch --depth 1 origin \
  "$CROSSGRAM_TDLIB_REF"
git -C "$CROSSGRAM_TDLIB_PATCHER" reset --hard FETCH_HEAD
git -C "$CROSSGRAM_TDLIB_PATCHER" clean -fdx
(
  cd "$CROSSGRAM_TDLIB_PATCHER"
  corepack yarn install --immutable
  corepack yarn patch:source --source "$BUILD_DIR/td"
)
test -f "$BUILD_DIR/td/td/telegram/CrossgramDirectDownload.cpp"`,
      "mithka-session-backup.patch",
      "scripts/build-tdjson-android.sh",
    );
  });

  for (const relative of ["scripts/build-tdjson-ios.sh", "ios/ci_scripts/ci_post_clone.sh"]) {
    await editFile(root, relative, changedFiles, (source) => source
      .replaceAll(
        "TDJSON_RELEASE_TAG=\"tdlib-1.8.66-1b08c83bc078-rebuild-29623073124-1\"",
        "TDJSON_RELEASE_TAG=\"tdlib-1.8.66-1b08c83bc078-crossgram-a48b045\"",
      )
      .replaceAll("github.com/iebb/mithka-tdjson/releases/download/${TDJSON_RELEASE_TAG}",
        "github.com/crossgram-project/crossgram-mithka/releases/download/${TDJSON_RELEASE_TAG}"));
  }

  for (const relative of [".github/workflows/release.yml", ".github/workflows/google-play.yml"]) {
    await editFile(root, relative, changedFiles, (source) => source
      .replaceAll(
        "TDJSON_RELEASE_TAG: tdlib-1.8.66-1b08c83bc078-rebuild-29623073124-1",
        "TDJSON_RELEASE_TAG: tdlib-1.8.66-1b08c83bc078-crossgram-a48b045",
      )
      .replaceAll("TDJSON_REPO: iebb/mithka-tdjson", "TDJSON_REPO: crossgram-project/crossgram-mithka"));
  }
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
  changedFiles.sort();
  return { changedFiles };
}
