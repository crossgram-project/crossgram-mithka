import { copyFile, mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { patchMithkaTdjsonHelper } from "../src/patch.js";

const sourceRoot = process.env.CROSSGRAM_MITHKA_TDJSON_SOURCE;

describe("current mithka-tdjson helper patch", () => {
  let root = "";

  beforeAll(async () => {
    if (!sourceRoot) {
      throw new Error("CROSSGRAM_MITHKA_TDJSON_SOURCE must point to mithka-tdjson");
    }
    root = await mkdtemp(path.join(os.tmpdir(), "crossgram-mithka-native-e2e-"));
    for (const relative of [
      "scripts/build-android-libs.sh",
      "scripts/build-ios-xcframework.sh",
    ]) {
      const target = path.join(root, relative);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(path.join(sourceRoot, relative), target);
    }
  });

  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("applies Crossgram after every Mithka patch set and remains idempotent", async () => {
    expect((await patchMithkaTdjsonHelper(root)).changedFiles).toEqual([
      "scripts/build-android-libs.sh",
      "scripts/build-ios-xcframework.sh",
    ]);
    expect((await patchMithkaTdjsonHelper(root)).changedFiles).toEqual([]);

    for (const relative of [
      "scripts/build-android-libs.sh",
      "scripts/build-ios-xcframework.sh",
    ]) {
      const source = await readFile(path.join(root, relative), "utf8");
      expect(source.indexOf("apply_crossgram_patch")).toBeGreaterThan(-1);
      expect(source).toContain("CrossgramDirectDownload.cpp");
      expect(source).toContain("crossgram.getFileUrl");
      expect(source).toContain("td/generate/scheme/telegram_api.tl");
      expect(source.indexOf("apply_crossgram_patch", source.lastIndexOf("apply_mithka_patches")))
        .toBeGreaterThan(source.lastIndexOf("apply_mithka_patches"));
    }
  });
});
