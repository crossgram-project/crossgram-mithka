import { describe, expect, it } from "vitest";

import {
  PatchError,
  insertAfterOnce,
  insertBeforeOnce,
  replaceAllExact,
  replaceEvery,
  replaceOnce,
} from "../src/core/text-edit.js";

describe("semantic text edits", () => {
  it("inserts and replaces exactly once", () => {
    expect(insertAfterOnce("a\nb", "a", "!", "!", "x")).toBe("a!\nb");
    expect(insertBeforeOnce("a\nb", "b", "!", "!", "x")).toBe("a\n!b");
    expect(replaceOnce("a\nb", "b", "c", "c", "x")).toBe("a\nc");
    expect(replaceAllExact("x x", "x", "y", 2, "never", "x")).toBe("y y");
    expect(replaceEvery("x x", "x", "y", "never", "x")).toBe("y y");
  });

  it("is idempotent when the marker already exists", () => {
    expect(insertAfterOnce("marker", "missing", "x", "marker", "x")).toBe("marker");
    expect(replaceAllExact("marker", "missing", "x", 4, "marker", "x")).toBe("marker");
  });

  it("rejects missing, ambiguous and unexpected anchors", () => {
    expect(() => replaceOnce("a", "b", "c", "c", "x")).toThrow(PatchError);
    expect(() => insertBeforeOnce("aa", "a", "x", "x", "x")).toThrow(/ambiguous/);
    expect(() => replaceAllExact("a", "a", "b", 2, "z", "x")).toThrow(/found 1/);
  });
});
