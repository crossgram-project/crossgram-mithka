import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");

describe("Mithka server switch feature", () => {
  it("ships the shared option, normalization vectors and database isolation", async () => {
    const config = await readFile(
      path.join(root, "features/server-switch/files/lib/settings/crossgram_server_config.dart"),
      "utf8",
    );
    const tests = await readFile(
      path.join(root, "features/server-switch/files/test/crossgram_server_config_test.dart"),
      "utf8",
    );

    expect(config).toContain("x_crossgram_server_configuration");
    expect(config).toContain("sha256.convert");
    expect(config).toContain("optionValueEmpty");
    expect(config).toContain("crossgramFallbackApiId = 1");
    expect(config).toContain("resolveCrossgramTelegramApiIdentity");
    expect(config).toContain(
      "String joinCrossgramPath(String parent, String child) =>",
    );
    expect(config).toContain(
      "final base = joinCrossgramPath(supportDirectory, 'tdlib');",
    );
    expect(config).toContain(
      "joinCrossgramPath(official, 'crossgram')",
    );
    expect(config).not.toContain("package:path/path.dart");
    expect(config).not.toContain("'$official/crossgram/");
    expect(tests).toContain("crossgram-7d278243600017a2");
    expect(tests).toContain("347c7018a8b923139e47");
    expect(tests).toContain("uses fallback API identity only for custom servers");
  });

  it("keeps server setup usable before TDLib and credentials start", async () => {
    const view = await readFile(
      path.join(root, "features/server-switch/files/lib/settings/crossgram_server_view.dart"),
      "utf8",
    );
    const patcher = await readFile(path.join(root, "src/patch.ts"), "utf8");

    expect(view).toContain("SharedPreferences.getInstance()");
    expect(view).toContain("TdClient.shared.hasActiveClient");
    expect(view).toContain("widget.onSaved?.call()");
    expect(patcher).toContain("CrossgramServerView(onSaved: auth.retryStart)");
    expect(patcher).toContain("TDLib preserves request order for each client");
    expect(patcher).toContain(
      "jsonEncode(crossgramTdlibOptionRequest(serverConfiguration))",
    );
    expect(patcher).toContain("final filesDir = joinCrossgramPath(dbDir, 'files');");
    expect(patcher).not.toContain("path: ^1.9.0");
    expect(patcher).not.toContain(".timeout(const Duration(seconds: 10))");
    expect(patcher).toContain("Future<void> _recoverInitializingState()");
    const watchdog = patcher.indexOf("unawaited(_recoverInitializingState())");
    const start = patcher.indexOf("await _client.start()", watchdog);
    expect(watchdog).toBeGreaterThan(-1);
    expect(start).toBeGreaterThan(watchdog);
    expect(patcher).toContain(
      "await Future<void>.delayed(const Duration(seconds: 8))",
    );
    expect(patcher).toContain("if (!_client.hasActiveClient)");
    expect(patcher).toContain("exposing recovery UI");
    expect(patcher).toContain("_set(const AuthWaitPhoneNumber())");
    expect(patcher).toContain("forcing client recreation after close timeout");
  });

  it("uses project-owned server icons in login and settings patches", async () => {
    const patcher = await readFile(path.join(root, "src/patch.ts"), "utf8");
    expect(patcher).toContain("HeroAppIcons.server");
    expect(patcher).not.toMatch(/Icons\.dns|CupertinoIcons/);
  });

  it("gives installable builds an independent Crossgram identity", async () => {
    const patcher = await readFile(path.join(root, "src/patch.ts"), "utf8");
    expect(patcher).toContain("org.crossgram.mithka");
    expect(patcher).toContain("crossgram_mithka");
    expect(patcher).toContain("Crossgram Mithka");
  });
});
