import { describe, expect, it } from "vitest";
import { runStressScenario } from "../src/simulation/scenarios/stressScenario";

describe("QA stress scenario", () => {
  it("builds a representative 40-combat-unit pressure report", () => {
    const report = runStressScenario({
      seed: 5151,
      openingTicks: 240,
      pressureTicks: 360,
      sampleEveryTicks: 120,
    });

    expect(report.scenarioId).toBe("qa_stress_40_combat_units");
    expect(report.injected.combatUnits).toBe(40);
    expect(report.injected.harvesters).toBe(2);
    expect(report.finalHash).toMatch(/^[0-9a-f]{8}$/);
    expect(report.economySamples.length).toBeGreaterThanOrEqual(2);
    expect(report.diagnostics.pathRequests).toBeGreaterThan(0);
    expect(report.diagnostics.pathSearches).toBeGreaterThan(0);
    expect(report.diagnostics.pathCacheHits).toBeGreaterThan(0);
    expect(report.diagnostics.pathRequests).toBe(report.diagnostics.pathSearches + report.diagnostics.pathCacheHits);
    expect(report.diagnostics.pathCacheSize).toBe(report.diagnostics.pathSearches);
    expect(report.diagnostics.maxPathLength).toBeGreaterThan(0);
    expect(report.survivors[1].units + report.survivors[2].units).toBeGreaterThan(0);
  });

  it("keeps authoritative results reproducible for the same seed and timing", () => {
    const options = {
      seed: 6161,
      openingTicks: 240,
      pressureTicks: 360,
      sampleEveryTicks: 120,
    };
    const first = runStressScenario(options);
    const second = runStressScenario(options);

    expect(second.finalTick).toBe(first.finalTick);
    expect(second.result).toBe(first.result);
    expect(second.finalHash).toBe(first.finalHash);
    expect(second.survivors).toEqual(first.survivors);
  });
});
