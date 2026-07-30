import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("Crossgram Mithka release startup contract", () => {
  it("never marks missing Telegram API credentials as configured", async () => {
    const workflow = await readFile(path.resolve(".github/workflows/release.yml"), "utf8");

    expect(workflow).toContain("CROSSGRAM_TELEGRAM_API_ID");
    expect(workflow).toContain("CROSSGRAM_TELEGRAM_API_HASH");
    expect(workflow).toContain("cp upstream/lib/config/secrets_example.dart");
    expect(workflow).not.toContain("static const int apiId = 1;");
    expect(workflow).not.toContain("00000000000000000000000000000000");
    expect(workflow).toContain("opens its Telegram API credential setup on first launch");
  });
});
