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
    expect(report.diagnostics.pathCacheSize).toBeGreaterThan(0);
    expect(report.diagnostics.pathCacheSize).toBeLessThanOrEqual(report.diagnostics.pathSearches);
    expect(report.diagnostics.pathFailures).toBe(0);
    expect(report.diagnostics.maxPathLength).toBeGreaterThan(0);
    expect(report.diagnostics.trafficMaxBlockedTicks).toBeGreaterThanOrEqual(0);
    expect(report.diagnostics.trafficDetourSegments).toBeGreaterThanOrEqual(report.diagnostics.trafficYieldRequests);
    expect(report.diagnostics.trafficBlockedUnits).toBeGreaterThanOrEqual(0);
    expect(report.diagnostics.trafficMaxBlockedUnits).toBeGreaterThanOrEqual(report.diagnostics.trafficBlockedUnits);
    expect(report.survivors[1].units + report.survivors[2].units).toBeGreaterThan(0);
  });

  it("keeps the default demo stress gate at full scale", () => {
    const report = runStressScenario();
    const expectedSamples = Math.ceil(report.openingTicks / 120) + Math.ceil(report.pressureTicks / 120);

    expect(report.scenarioId).toBe("qa_stress_40_combat_units");
    expect(report.injected).toEqual({
      combatUnits: 40,
      harvesters: 2,
      totalUnits: 42,
    });
    expect(report.result).toBe("running");
    expect(report.finalTick).toBe(report.openingTicks + report.pressureTicks);
    expect(report.measurement.totalSimulatedTicks).toBe(report.finalTick);
    expect(report.economySamples).toHaveLength(expectedSamples);
    expect(report.economySamples.at(-1)?.tick).toBe(report.finalTick);
    expect(report.economySamples.every((sample, index, samples) => index === 0 || sample.tick > samples[index - 1].tick)).toBe(true);
    expect(report.diagnostics.pathFailures).toBe(0);
    expect(report.diagnostics.maxPathLength).toBeGreaterThan(0);
    expect(report.diagnostics.maxPathLength).toBeLessThanOrEqual(192);
    expect(report.diagnostics.pathRequests).toBeGreaterThanOrEqual(report.diagnostics.commandsExecuted);
    expect(report.diagnostics.pathRequests).toBeLessThanOrEqual(5000);
    expect(report.diagnostics.pathRequests).toBe(report.diagnostics.pathSearches + report.diagnostics.pathCacheHits);
    expect(report.diagnostics.trafficMaxBlockedTicks).toBeLessThanOrEqual(140);
    expect(report.diagnostics.trafficDetourSegments).toBeGreaterThan(0);
    expect(report.diagnostics.trafficYieldRequests).toBeGreaterThan(0);
    expect(report.diagnostics.trafficDetourSegments).toBeGreaterThanOrEqual(report.diagnostics.trafficYieldRequests);
    expect(report.diagnostics.trafficBlockedUnits).toBeLessThanOrEqual(report.diagnostics.unitCount);
    expect(report.diagnostics.trafficMaxBlockedUnits).toBeLessThanOrEqual(report.injected.totalUnits);
    expect(report.diagnostics.trafficMaxBlockedUnits).toBeGreaterThanOrEqual(report.diagnostics.trafficBlockedUnits);
    expect(report.survivors[1].combatUnits + report.survivors[2].combatUnits).toBeLessThan(report.injected.combatUnits);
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
    expect(second.economySamples).toEqual(first.economySamples);
    expect(second.diagnostics.pathRequests).toBe(first.diagnostics.pathRequests);
    expect(second.diagnostics.pathSearches).toBe(first.diagnostics.pathSearches);
    expect(second.diagnostics.pathCacheHits).toBe(first.diagnostics.pathCacheHits);
    expect(second.diagnostics.pathFailures).toBe(first.diagnostics.pathFailures);
    expect(second.diagnostics.trafficMaxBlockedTicks).toBe(first.diagnostics.trafficMaxBlockedTicks);
    expect(second.diagnostics.trafficDetourSegments).toBe(first.diagnostics.trafficDetourSegments);
    expect(second.diagnostics.trafficYieldRequests).toBe(first.diagnostics.trafficYieldRequests);
    expect(second.diagnostics.trafficBlockedUnits).toBe(first.diagnostics.trafficBlockedUnits);
    expect(second.diagnostics.trafficMaxBlockedUnits).toBe(first.diagnostics.trafficMaxBlockedUnits);
    expect(second.diagnostics.commandsAccepted).toBe(first.diagnostics.commandsAccepted);
    expect(second.diagnostics.commandsExecuted).toBe(first.diagnostics.commandsExecuted);
    expect(second.diagnostics.aiDecisions).toEqual(first.diagnostics.aiDecisions);
  });
});
