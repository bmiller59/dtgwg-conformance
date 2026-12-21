// SPDX-License-Identifier: Apache-2.0
// Writes the behavioural HCP group BH-HCP (docs/42) into its own folder with its own manifest, like vectors/hcp-emit. Run:
//   node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/generate-bh-hcp.ts [outDir]
// The scenarios are authored in scripts/ceremony-hcp-behavioural.ts (tranche 1, docs/42) scripts/ceremony-hcp-entries.ts (tranche 2, docs/43) scripts/ceremony-hcp-audit.ts (tranche 3, docs/44) and scripts/ceremony-hcp-governance.ts (tranche 4, docs/45) and are read only by the ceremony runner (src/ceremony), never by the default suite run.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SCENARIO_MANIFEST, SCENARIO_MANIFEST_FORMAT } from "../src/ceremony/scenario.ts";
import { withScenarioRecord } from "../src/vectors/record.ts";
import { bhFileAll as bhFile } from "./ceremony-hcp-governance.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.argv[2] === undefined ? join(resolve(here, ".."), "vectors", "bh-hcp") : resolve(process.argv[2]);
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "bh-hcp.json"), JSON.stringify(withScenarioRecord(bhFile), null, 2) + "\n");
writeFileSync(join(outDir, SCENARIO_MANIFEST), JSON.stringify({ format: SCENARIO_MANIFEST_FORMAT, files: ["bh-hcp.json"] }, null, 2) + "\n");
console.log(`group BH-HCP: ${bhFile.scenarios.length} behavioural scenarios`);
