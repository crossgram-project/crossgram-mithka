import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("Crossgram Mithka release startup contract", () => {
  it("embeds the project API identity and keeps secrets as an override", async () => {
    const [workflow, readme] = await Promise.all([
      readFile(path.resolve(".github/workflows/release.yml"), "utf8"),
      readFile(path.resolve("README.md"), "utf8"),
    ]);

    expect(workflow).toContain("CROSSGRAM_TELEGRAM_API_ID");
    expect(workflow).toContain("CROSSGRAM_TELEGRAM_API_HASH");
    expect(workflow).toContain("CROSSGRAM_DEFAULT_API_ID: '24862414'");
    expect(workflow).toContain(
      "CROSSGRAM_DEFAULT_API_HASH: '1745670d4621f50d831db069ecc40285'",
    );
    expect(workflow).toContain("cp upstream/lib/config/secrets_example.dart");
    expect(workflow).not.toContain("static const int apiId = 1;");
    expect(workflow).not.toContain("00000000000000000000000000000000");
    expect(workflow).toContain("repository secrets can override it");
    expect(readme).toContain("CROSSGRAM_TELEGRAM_API_ID");
    expect(readme).not.toContain("release maintainers must supply");
  });

  it("pins the TDLib 1.8.71 combined native release and installs its desktop assets", async () => {
    const [releaseWorkflow, nativeWorkflow, checkWorkflow] = await Promise.all([
      readFile(path.resolve(".github/workflows/release.yml"), "utf8"),
      readFile(path.resolve(".github/workflows/native-release.yml"), "utf8"),
      readFile(path.resolve(".github/workflows/check.yml"), "utf8"),
    ]);
    const tdjsonReleaseTag =
      "tdlib-1.8.71-d18edaa2992e-mithka-93baff483f92-crossgram-c684aea5c360";
    const mithkaTdjsonRef =
      "tdlib-1.8.71-d18edaa2992e-mithka-93baff483f92-build-fd9a506cd6c4-v2";

    expect(releaseWorkflow).toContain(
      "MITHKA_REF: c53057530423e5b754c138b96729aca6bbdb1ee8",
    );
    expect(releaseWorkflow).toContain(`TDJSON_RELEASE_TAG: ${tdjsonReleaseTag}`);
    expect(releaseWorkflow).toContain(
      "CROSSGRAM_TDLIB_REF: c684aea5c360b936191e697b41e183cf64924c5e",
    );
    expect(releaseWorkflow).not.toContain("scripts/build-tdjson-desktop.sh");
    for (const asset of [
      "tdjson-linux-x64",
      "tdjson-macos-universal",
      "tdjson-windows-x64",
    ]) {
      expect(releaseWorkflow).toContain(`asset: ${asset}`);
    }

    expect(nativeWorkflow).toContain(`MITHKA_TDJSON_REF: ${mithkaTdjsonRef}`);
    expect(nativeWorkflow).toContain(
      "TD_COMMIT: d18edaa2992e9caf2968d44b5fb8bec52ebd1e66",
    );
    expect(nativeWorkflow).toContain(
      "CROSSGRAM_TDLIB_REF: c684aea5c360b936191e697b41e183cf64924c5e",
    );
    expect(nativeWorkflow).toContain(`RELEASE_TAG: ${tdjsonReleaseTag}`);
    for (const asset of [
      "tdjson-linux-x64.zip",
      "tdjson-macos-universal.zip",
      "tdjson-windows-x64.zip",
    ]) {
      expect(nativeWorkflow).toContain(asset);
    }
    expect(nativeWorkflow).toContain("scripts/build-desktop-lib.sh");

    expect(checkWorkflow).toContain(`--branch ${mithkaTdjsonRef}`);
    expect(checkWorkflow).toContain("bash -n native-helper/scripts/build-desktop-lib.sh");
  });

  it("keeps the desktop release workflow compatible with current hosted runners", async () => {
    const [releaseWorkflow, nativeReleaseWorkflow] = await Promise.all([
      readFile(path.resolve(".github/workflows/release.yml"), "utf8"),
      readFile(path.resolve(".github/workflows/native-release.yml"), "utf8"),
    ]);

    expect(releaseWorkflow).toMatch(/os:\s*macos-26\b/);
    expect(releaseWorkflow).not.toMatch(/os:\s*macos-15\b/);
    expect(releaseWorkflow).toContain("Select Xcode 26");
    expect(releaseWorkflow).toContain("flutter config --enable-swift-package-manager");
    expect(releaseWorkflow).toContain("libgstreamer1.0-dev");
    expect(releaseWorkflow).toContain("libgstreamer-plugins-base1.0-dev");
    expect(releaseWorkflow).toContain("Install combined desktop tdjson (Windows)");
    expect(releaseWorkflow).toContain("Expand-Archive");
    expect(releaseWorkflow).toContain("flutter build windows --release --no-pub");
    expect(releaseWorkflow).toContain("/D_SILENCE_EXPERIMENTAL_COROUTINE_DEPRECATION_WARNINGS");
    expect(releaseWorkflow).toContain("--dart-define=I_DONT_FUCKING_CARE_ABOUT_TOS=false");
    expect(releaseWorkflow).toContain("Use short source path (Windows)");
    expect(releaseWorkflow).toContain("workdir: C:/m");
    expect(releaseWorkflow).toContain("New-Item -ItemType Junction -Path C:\\m");
    expect(releaseWorkflow).not.toContain("flutter build windows --release --no-pub -v");
    expect(releaseWorkflow).not.toContain("Install Windows dependencies");
    expect(releaseWorkflow).not.toContain("vcpkg.exe");
    expect(nativeReleaseWorkflow).toContain("runs-on: macos-26");
    expect(nativeReleaseWorkflow).toMatch(/os:\s*macos-26\b/);
    expect(nativeReleaseWorkflow).not.toContain("macos-15");
    expect(nativeReleaseWorkflow).not.toContain("macos-latest");
  });
});
