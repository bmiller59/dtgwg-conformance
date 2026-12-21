// SPDX-License-Identifier: Apache-2.0
// Test helper: play the FC-HCP scenarios in process against the reference HCP provider (src/adapters/reference/hcp-reference.ts), optionally with mutants of it.
import { join } from "node:path";
import { ROOT } from "./helpers.ts";
import { loadScenarios } from "../src/ceremony/scenario.ts";
import { runScenarios } from "../src/ceremony/runner.ts";
import type { Adapter } from "../src/adapter/contract.ts";
import { HcpActor } from "../src/adapters/vti-hcp/adapter.ts";
import { HcpOracle, HcpOracleProvider } from "../src/adapters/reference/hcp-reference.ts";

export const bhFiles = loadScenarios(join(ROOT, "vectors", "bh-hcp")).files.map((f) => f.file);
export const hcpFiles = loadScenarios(join(ROOT, "vectors", "ceremony-scenarios")).files.map((f) => f.file).filter((f) => f.group === "FC-HCP");

/** Run FC-HCP scenarios (all, or `only`) against the oracle with `mutants`; the actors are the harness's own (class D), the provider is the oracle. */
export async function playOracle(mutants: string[] = [], only?: string[], files = hcpFiles, o: { clock?: boolean } = {}) {
  const oracle = new HcpOracle({ mutants });
  const make = async (slot: string): Promise<Adapter> => (slot === "P" ? new HcpOracleProvider(oracle, mutants, o.clock === false ? { clock: false } : {}) : new HcpActor(slot === "C" ? "client" : "manager", oracle.ctl, "test", 0, 1));
  const run = await runScenarios(files, { make, specs: { P: "reference-hcp-provider", C: "harness-client", K: "harness-manager" }, today: "2026-12-12", ...(only === undefined ? {} : { only }) });
  return { oracle, run };
}
