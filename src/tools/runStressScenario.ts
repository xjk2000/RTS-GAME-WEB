import { runStressScenario } from "../simulation/scenarios/stressScenario";

const report = runStressScenario();

console.log(JSON.stringify(report, null, 2));
