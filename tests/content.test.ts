import { describe, expect, it } from "vitest";
import { validateContentBundle } from "../src/content/validateContentBundle";

describe("content bundle validation", () => {
  it("accepts gameplay definitions, map data, asset registry, and license ledger", () => {
    expect(validateContentBundle()).toEqual({
      assets: 23,
      runtimeGlbAssets: 21,
      licenses: 23,
      mapId: "mingxi_plateau",
    });
  });
});
