// SPDX-License-Identifier: Apache-2.0
// Group BH-HCP, tranche 7 (docs/48, BH-HCP-167 onward, the four families a single scan reaches) against the reference HCP provider: every scenario ends as specified, every mutant the T7 watch
// table names ends its scenario failed, and every share mutant that has a scenario is in the table. Never a statement about a platform, never a conformance count.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_BEHAVIOURAL_WATCH_T7, HCP_PROVIDER_MUTANTS } from "../src/adapters/reference/hcp-provider.ts";
import { HCP_SHARE_MUTANT_IDS } from "../src/adapters/reference/hcp-onescan.ts";
import { bhFiles, playOracle } from "./hcp-play.ts";

// the scenarios that rest on a rule the specification marks pending HCP confirmation (questions 2 and 22)
const CLARIFIED = ["BH-HCP-172", "BH-HCP-173"];
const t7 = bhFiles[0]!.scenarios.filter((s) => Number(s.id.slice(-3)) >= 167);
// the share mutants only a model probe catches (what a scenario cannot compare: the log's entry names against the report's refs, and the log's initiator)
const PROBE_ONLY = ["shareEventNamesRef", "shareReportedBy"];

describe("BH-HCP tranche 7: the single-scan scenarios against the reference HCP provider", () => {
  it("the scenarios continue the numbering from BH-HCP-167 with no gap, and each names its census row, its spec lines and its mutants", () => {
    assert.deepEqual(t7.map((s) => s.id), Array.from({ length: t7.length }, (_, i) => `BH-HCP-${String(167 + i).padStart(3, "0")}`));
    assert.deepEqual(Object.keys(HCP_BEHAVIOURAL_WATCH_T7), t7.map((s) => s.id));
    for (const s of t7) {
      assert.ok(s.spec.some((x) => /^Census [A-Z0-9]+-\d+/.test(x) && x.endsWith("(docs/48)")), `${s.id}: census row`);
      assert.ok(s.spec.some((x) => x.startsWith("TF specs/hcp/")), `${s.id}: a specification line`);
      const line = s.spec.find((x) => x.startsWith("Oracle mutants") && x.includes("docs/48"));
      assert.ok(line !== undefined, s.id);
      for (const m of HCP_BEHAVIOURAL_WATCH_T7[s.id]!) { assert.ok(line.includes(m), `${s.id}: ${m}`); assert.ok(m in HCP_PROVIDER_MUTANTS, m); }
      assert.ok(HCP_BEHAVIOURAL_WATCH_T7[s.id]!.length > 0, `${s.id}: a scenario no mutant breaks is not proven`);
    }
  });
  it("a scenario that rests on a rule the specification marks pending HCP confirmation carries the CLARIFY line", () => {
    const clarified = t7.filter((s) => s.spec.some((x) => x.startsWith("CLARIFY (pending HCP confirmation)"))).map((s) => s.id);
    assert.deepEqual(clarified, CLARIFIED);
  });
  it("every scenario ends as specified against the oracle, never a conformance count", async () => {
    const { run } = await playOracle([], t7.map((s) => s.id), bhFiles);
    assert.equal(run.results.length, t7.length);
    for (const r of run.results) { assert.ok(["completed", "ended-as-specified"].includes(r.status), `${r.id} ${r.status}: ${JSON.stringify(r.steps?.filter((x: any) => !x.ok)).slice(0, 700)}`); assert.equal(r.countedAsConformance, false); }
  });
  for (const [id, mutants] of Object.entries(HCP_BEHAVIOURAL_WATCH_T7)) for (const m of mutants) {
    it(`${m} ends ${id} failed`, async () => {
      const { run } = await playOracle([m], [id], bhFiles);
      assert.equal(run.results[0]!.status, "failed", `${m} should end ${id} failed, got ${run.results[0]!.status}`);
    });
  }
  it("every share mutant is caught by a scenario except the ones only a model probe can catch (test/hcp-onescan.test.ts catches each on its own)", () => {
    const watched = new Set(Object.values(HCP_BEHAVIOURAL_WATCH_T7).flat());
    assert.deepEqual(HCP_SHARE_MUTANT_IDS.filter((m) => !watched.has(m)).sort(), [...PROBE_ONLY].sort());
  });
});
