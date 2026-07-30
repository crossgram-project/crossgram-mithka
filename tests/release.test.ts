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
    expect(readme).toContain("use the Crossgram Telegram API identity by default");
    expect(readme).not.toContain("release maintainers must supply");
  });
});
