import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("Mithka Windows startup safety", () => {
  it("initializes Windows notifications without allowing plugin failures to block the UI", async () => {
    const patcher = await readFile(path.resolve("src/patch.ts"), "utf8");

    expect(patcher).toContain("WindowsInitializationSettings(");
    expect(patcher).toContain("appName: 'Crossgram Mithka'");
    expect(patcher).toContain(
      "appUserModelId: 'CrossgramProject.CrossgramMithka'",
    );
    expect(patcher).toContain("guid: '91476cab-1c37-54a5-a107-03952c21983a'");
    expect(patcher).toContain("_notificationsAvailable = false");
    expect(patcher).toContain("local notification initialization failed");
    expect(patcher).toContain(
      "NotificationController.shared.start(widget.prefs).catchError",
    );
    expect(patcher).toContain("notification startup failed");
  });
});
