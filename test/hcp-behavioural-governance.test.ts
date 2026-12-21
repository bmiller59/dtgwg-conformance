// SPDX-License-Identifier: Apache-2.0
// Group BH-HCP, tranche 4 (docs/45, BH-HCP-089 onward, the governance tasks) against the reference HCP provider: every scenario ends as specified, every mutant the T4 watch table names
// ends its scenario failed, and every entry mutant that has a scenario is in the table, so a scenario that no mutant breaks is not shipped. Never a statement about a platform, never a
// conformance count.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_BEHAVIOURAL_WATCH_T4, HCP_PROVIDER_MUTANTS, HCP_T4_MUTANT_IDS } from "../src/adapters/reference/hcp-provider.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateScenarioFile } from "../src/ceremony/scenario.ts";
import { ROOT } from "./helpers.ts";
import { bhFiles, playOracle } from "./hcp-play.ts";

// the scenarios that rest on a rule the specification marks pending HCP confirmation (questions 56, 27, 29, 79, 74/82/83, 17/31)
const CLARIFIED = ["BH-HCP-089", "BH-HCP-090", "BH-HCP-094", "BH-HCP-095", "BH-HCP-099", "BH-HCP-101", "BH-HCP-105", "BH-HCP-106", "BH-HCP-107", "BH-HCP-108", "BH-HCP-109", "BH-HCP-110", "BH-HCP-111", "BH-HCP-112", "BH-HCP-113"];
const t4 = bhFiles[0]!.scenarios.filter((s) => Number(s.id.slice(-3)) >= 89 && Number(s.id.slice(-3)) < 116);

describe("BH-HCP tranche 4: the governance scenarios against the reference HCP provider", () => {
  it("the scenarios continue the numbering from BH-HCP-089 with no gap, and each names its census row, its spec lines and its mutants", () => {
    assert.deepEqual(t4.map((s) => s.id), Array.from({ length: t4.length }, (_, i) => `BH-HCP-${String(89 + i).padStart(3, "0")}`));
    assert.deepEqual(Object.keys(HCP_BEHAVIOURAL_WATCH_T4), t4.map((s) => s.id));
    for (const s of t4) {
      assert.ok(s.spec.some((x) => /^Census [A-Z]+-\d+/.test(x) && x.endsWith("(docs/45)")), `${s.id}: census row`);
      assert.ok(s.spec.some((x) => x.startsWith("TF specs/hcp/")), `${s.id}: a specification line`);
      const line = s.spec.find((x) => x.startsWith("Oracle mutants") && x.includes("docs/45"));
      assert.ok(line !== undefined, s.id);
      for (const m of HCP_BEHAVIOURAL_WATCH_T4[s.id]!) { assert.ok(line.includes(m), `${s.id}: ${m}`); assert.ok(m in HCP_PROVIDER_MUTANTS, m); }
      assert.ok(HCP_BEHAVIOURAL_WATCH_T4[s.id]!.length > 0, `${s.id}: a scenario no mutant breaks is not proven`);
    }
  });
  it("a scenario that rests on a rule the specification marks pending HCP confirmation carries the CLARIFY line", () => {
    const clarified = t4.filter((s) => s.spec.some((x) => x.startsWith("CLARIFY (pending HCP confirmation)"))).map((s) => s.id);
        assert.deepEqual(clarified, CLARIFIED);
  });
  it("every scenario ends as specified against the oracle, never a conformance count", async () => {
    const { run } = await playOracle([], t4.map((s) => s.id), bhFiles);
    assert.equal(run.results.length, t4.length);
    for (const r of run.results) { assert.ok(["completed", "ended-as-specified"].includes(r.status), `${r.id} ${r.status}: ${JSON.stringify(r.steps?.filter((x: any) => !x.ok)).slice(0, 600)}`); assert.equal(r.countedAsConformance, false); }
  });
  for (const [id, mutants] of Object.entries(HCP_BEHAVIOURAL_WATCH_T4)) for (const m of mutants) {
    it(`${m} ends ${id} failed`, async () => {
      const { run } = await playOracle([m], [id], bhFiles);
      assert.equal(run.results[0]!.status, "failed", `${m} should end ${id} failed, got ${run.results[0]!.status}`);
    });
  }
  it("every tranche 4 mutant is caught by a scenario except the ones that need a second administrator (the model probes of test/hcp-governance.test.ts catch each on a single request as well)", () => {
    const watched = new Set(Object.values(HCP_BEHAVIOURAL_WATCH_T4).flat());
    assert.deepEqual(HCP_T4_MUTANT_IDS.filter((m) => !watched.has(m)), ["mcSetByUnlisted"]);
  });
  it("the scenario validator accepts the payload check (with includes and excludes) and refuses a malformed one", () => {
    const f = JSON.parse(readFileSync(join(ROOT, "vectors", "bh-hcp", "bh-hcp.json"), "utf8")) as any;
    assert.deepEqual(validateScenarioFile(f), []);
    const withCheck = (c: unknown): string => { const g = JSON.parse(JSON.stringify(f)); g.scenarios[60].steps.at(-1).expect.push(c); return validateScenarioFile(g).join("\n"); };
    assert.match(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a" } }), /payload/);
    assert.match(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a", present: true, absent: true } }), /payload/);
    assert.match(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a", length: 1.5 } }), /payload/);
    assert.match(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a", equals: null }, ceremony: "held" }), /exactly one of/);
    assert.equal(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a", equals: null } }), "");
    assert.equal(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a", includes: "u" } }), "");
    assert.equal(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a", excludes: "u" } }), "");
    assert.match(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a", includes: "u", excludes: "v" } }), /payload/);
  });
});
