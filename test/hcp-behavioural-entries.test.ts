// SPDX-License-Identifier: Apache-2.0
// Group BH-HCP, tranche 2 (docs/43, BH-HCP-025 onward, the entries/* tasks) against the reference HCP provider: every scenario ends as specified, every mutant the T2 watch table names
// ends its scenario failed, and every entry mutant that has a scenario is in the table, so a scenario that no mutant breaks is not shipped. Never a statement about a platform, never a
// conformance count.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_ENTRY_MUTANT_IDS } from "../src/adapters/reference/hcp-entries.ts";
import { HCP_BEHAVIOURAL_WATCH_T2, HCP_PROVIDER_MUTANTS } from "../src/adapters/reference/hcp-provider.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateScenarioFile } from "../src/ceremony/scenario.ts";
import { ROOT } from "./helpers.ts";
import { bhFiles, playOracle } from "./hcp-play.ts";

const t2 = bhFiles[0]!.scenarios.filter((s) => Number(s.id.slice(-3)) >= 25 && Number(s.id.slice(-3)) < 60);

describe("BH-HCP tranche 2: the entries/* scenarios against the reference HCP provider", () => {
  it("the scenarios continue the numbering from BH-HCP-025 with no gap, and each names its census row, its spec lines and its mutants", () => {
    assert.deepEqual(t2.map((s) => s.id), Array.from({ length: t2.length }, (_, i) => `BH-HCP-${String(25 + i).padStart(3, "0")}`));
    assert.deepEqual(Object.keys(HCP_BEHAVIOURAL_WATCH_T2), t2.map((s) => s.id));
    for (const s of t2) {
      assert.ok(s.spec.some((x) => /^Census [A-Z]+-\d+/.test(x) && x.endsWith("(docs/43)")), `${s.id}: census row`);
      assert.ok(s.spec.some((x) => x.startsWith("TF specs/hcp/")), `${s.id}: a specification line`);
      const line = s.spec.find((x) => x.startsWith("Oracle mutants") && x.includes("docs/43"));
      assert.ok(line !== undefined, s.id);
      for (const m of HCP_BEHAVIOURAL_WATCH_T2[s.id]!) { assert.ok(line.includes(m), `${s.id}: ${m}`); assert.ok(m in HCP_PROVIDER_MUTANTS, m); }
      assert.ok(HCP_BEHAVIOURAL_WATCH_T2[s.id]!.length > 0, `${s.id}: a scenario no mutant breaks is not proven`);
    }
  });
  it("a scenario that rests on a rule the specification marks pending HCP confirmation carries the CLARIFY line", () => {
    const clarified = t2.filter((s) => s.spec.some((x) => x.startsWith("CLARIFY (pending HCP confirmation)"))).map((s) => s.id);
    // question 7 (26), question 6 (30, 31, 36, 43), question 56 (34, 46 to 49), question 9 (40), question 10 (42)
    assert.deepEqual(clarified, ["BH-HCP-026", "BH-HCP-030", "BH-HCP-031", "BH-HCP-034", "BH-HCP-036", "BH-HCP-040", "BH-HCP-042", "BH-HCP-043", "BH-HCP-046", "BH-HCP-047", "BH-HCP-048", "BH-HCP-049"]);
  });
  it("every scenario ends as specified against the oracle, never a conformance count", async () => {
    const { run } = await playOracle([], t2.map((s) => s.id), bhFiles);
    assert.equal(run.results.length, t2.length);
    for (const r of run.results) { assert.ok(["completed", "ended-as-specified"].includes(r.status), `${r.id} ${r.status}: ${JSON.stringify(r.steps?.filter((x: any) => !x.ok)).slice(0, 600)}`); assert.equal(r.countedAsConformance, false); }
  });
  for (const [id, mutants] of Object.entries(HCP_BEHAVIOURAL_WATCH_T2)) for (const m of mutants) {
    it(`${m} ends ${id} failed`, async () => {
      const { run } = await playOracle([m], [id], bhFiles);
      assert.equal(run.results[0]!.status, "failed", `${m} should end ${id} failed, got ${run.results[0]!.status}`);
    });
  }
  it("every entry mutant is caught by a scenario (the model probes of test/hcp-entries.test.ts catch each on a single request as well)", () => {
    const watched = new Set(Object.values(HCP_BEHAVIOURAL_WATCH_T2).flat());
    assert.deepEqual(HCP_ENTRY_MUTANT_IDS.filter((m) => !watched.has(m)), []);
  });
  it("the scenario validator accepts the payload check and refuses a malformed one", () => {
    const f = JSON.parse(readFileSync(join(ROOT, "vectors", "bh-hcp", "bh-hcp.json"), "utf8")) as any;
    assert.deepEqual(validateScenarioFile(f), []);
    const withCheck = (c: unknown): string => { const g = JSON.parse(JSON.stringify(f)); g.scenarios[26].steps.at(-1).expect.push(c); return validateScenarioFile(g).join("\n"); };
    assert.match(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a" } }), /payload/);
    assert.match(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a", present: true, absent: true } }), /payload/);
    assert.match(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a", length: 1.5 } }), /payload/);
    assert.match(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a", equals: null }, ceremony: "held" }), /exactly one of/);
    assert.equal(withCheck({ at: "C", thread: "t", payload: { type: "x", member: "a", equals: null } }), "");
  });
});
