import { describe, expect, it } from "vitest";
import { validateContentBundle } from "../src/content/validateContentBundle";

describe("content bundle validation", () => {
  it("accepts gameplay definitions, map data, asset registry, and license ledger", () => {
    expect(validateContentBundle()).toEqual({
      assets: 19,
      runtimeGlbAssets: 17,
      licenses: 19,
      mapId: "mingxi_plateau",
    });
  });
});
