import { copyFile, mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { patchMithka } from "../src/patch.js";

const sourceRoot = process.env.CROSSGRAM_MITHKA_SOURCE;
const inputs = [
  ".github/workflows/google-play.yml",
  ".github/workflows/release.yml",
  "ios/ci_scripts/ci_post_clone.sh",
  "lib/auth/login_view.dart",
  "lib/settings/settings_view.dart",
  "lib/tdlib/td_client.dart",
  "scripts/build-tdjson-android.sh",
  "scripts/build-tdjson-desktop.sh",
  "scripts/build-tdjson-ios.sh",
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
      "ios/ci_scripts/ci_post_clone.sh",
      "lib/auth/login_view.dart",
      "lib/settings/crossgram_server_config.dart",
      "lib/settings/crossgram_server_view.dart",
      "lib/settings/settings_view.dart",
      "lib/tdlib/td_client.dart",
      "scripts/build-tdjson-android.sh",
      "scripts/build-tdjson-desktop.sh",
      "scripts/build-tdjson-ios.sh",
      "test/crossgram_server_config_test.dart",
    ]);
    expect((await patchMithka(root)).changedFiles).toEqual([]);

    const client = (await readFile(path.join(root, "lib/tdlib/td_client.dart"), "utf8"))
      .replaceAll("\r\n", "\n");
    const login = await readFile(path.join(root, "lib/auth/login_view.dart"), "utf8");
    const settings = await readFile(path.join(root, "lib/settings/settings_view.dart"), "utf8");
    const desktop = await readFile(path.join(root, "scripts/build-tdjson-desktop.sh"), "utf8");
    const android = await readFile(path.join(root, "scripts/build-tdjson-android.sh"), "utf8");

    const option = client.indexOf("await queryTo(\n        crossgramTdlibOptionRequest");
    const parameters = client.indexOf("'@type': 'setTdlibParameters'", option);
    expect(option).toBeGreaterThan(-1);
    expect(parameters).toBeGreaterThan(option);
    expect(client).toContain("Future<void> applyServerConfiguration(");
    expect(client).toContain("CrossgramServerConfigurationStore.databaseDirectory(");
    expect(login).toContain("const CrossgramServerView()");
    expect(settings).toContain("HeroAppIcons.server");
    expect(desktop).toContain("apply_crossgram_tdlib_patch");
    expect(desktop).toContain("CrossgramDirectDownload.cpp");
    expect(android).toContain("mithka-session-backup.patch");
    expect(android).toContain("corepack yarn patch:source --source");
  });
});
