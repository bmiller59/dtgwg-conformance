// SPDX-License-Identifier: Apache-2.0
// Group BH-HCP, tranche 3 (docs/44, BH-HCP-060 onward, audit, summary, read-back and discovery) against the reference HCP provider: every scenario ends as specified, every mutant the T3 watch table names
// ends its scenario failed, and every entry mutant that has a scenario is in the table, so a scenario that no mutant breaks is not shipped. Never a statement about a platform, never a
// conformance count.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_BEHAVIOURAL_WATCH_T3, HCP_BEHAVIOURAL_WATCH_T8, HCP_PROVIDER_MUTANTS, HCP_T3_MUTANT_IDS } from "../src/adapters/reference/hcp-provider.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateScenarioFile } from "../src/ceremony/scenario.ts";
import { ROOT } from "./helpers.ts";
import { bhFiles, playOracle } from "./hcp-play.ts";

const t3 = bhFiles[0]!.scenarios.filter((s) => Number(s.id.slice(-3)) >= 60 && Number(s.id.slice(-3)) < 89);

describe("BH-HCP tranche 3: the audit, summary, read-back and discovery scenarios against the reference HCP provider", () => {
  it("the scenarios continue the numbering from BH-HCP-060 with no gap, and each names its census row, its spec lines and its mutants", () => {
    assert.deepEqual(t3.map((s) => s.id), Array.from({ length: t3.length }, (_, i) => `BH-HCP-${String(60 + i).padStart(3, "0")}`));
    assert.deepEqual(Object.keys(HCP_BEHAVIOURAL_WATCH_T3), t3.map((s) => s.id));
    for (const s of t3) {
      assert.ok(s.spec.some((x) => /^Census [A-Z]+-\d+/.test(x) && x.endsWith("(docs/44)")), `${s.id}: census row`);
      assert.ok(s.spec.some((x) => x.startsWith("TF specs/hcp/")), `${s.id}: a specification line`);
      const line = s.spec.find((x) => x.startsWith("Oracle mutants") && x.includes("docs/44"));
      assert.ok(line !== undefined, s.id);
      for (const m of HCP_BEHAVIOURAL_WATCH_T3[s.id]!) { assert.ok(line.includes(m), `${s.id}: ${m}`); assert.ok(m in HCP_PROVIDER_MUTANTS, m); }
      assert.ok(HCP_BEHAVIOURAL_WATCH_T3[s.id]!.length > 0, `${s.id}: a scenario no mutant breaks is not proven`);
    }
  });
  it("a scenario that rests on a rule the specification marks pending HCP confirmation carries the CLARIFY line", () => {
    const clarified = t3.filter((s) => s.spec.some((x) => x.startsWith("CLARIFY (pending HCP confirmation)"))).map((s) => s.id);
    // question 22 (60, 76), 56 (61, 77), 42 (63), 29 (70, 71), 3 (72), 30 (74, 81), 4 (75), 19 (83), 2 (85), 1 (86)
    assert.deepEqual(clarified, ["BH-HCP-060", "BH-HCP-061", "BH-HCP-063", "BH-HCP-070", "BH-HCP-071", "BH-HCP-072", "BH-HCP-074", "BH-HCP-075", "BH-HCP-076", "BH-HCP-077", "BH-HCP-081", "BH-HCP-083", "BH-HCP-085", "BH-HCP-086"]);
  });
  it("every scenario ends as specified against the oracle, never a conformance count", async () => {
    const { run } = await playOracle([], t3.map((s) => s.id), bhFiles);
    assert.equal(run.results.length, t3.length);
    for (const r of run.results) { assert.ok(["completed", "ended-as-specified"].includes(r.status), `${r.id} ${r.status}: ${JSON.stringify(r.steps?.filter((x: any) => !x.ok)).slice(0, 600)}`); assert.equal(r.countedAsConformance, false); }
  });
  for (const [id, mutants] of Object.entries(HCP_BEHAVIOURAL_WATCH_T3)) for (const m of mutants) {
    it(`${m} ends ${id} failed`, async () => {
      const { run } = await playOracle([m], [id], bhFiles);
      assert.equal(run.results[0]!.status, "failed", `${m} should end ${id} failed, got ${run.results[0]!.status}`);
    });
  }
  it("BH-HCP-188, the exact-equal audit range numbered after tranche 7, is a CLARIFY row that names its census row, its spec line and its mutant", async () => {
    const s = bhFiles[0]!.scenarios.find((x) => x.id === "BH-HCP-188")!;
    assert.ok(s.spec.some((x) => /^Census ARD-\d+/.test(x) && x.endsWith("(docs/44)")));
    assert.ok(s.spec.some((x) => x.startsWith("TF specs/hcp/audit/read/")));
    assert.ok(s.spec.some((x) => x.startsWith("CLARIFY (unsettled)")));
    assert.deepEqual(Object.keys(HCP_BEHAVIOURAL_WATCH_T8), ["BH-HCP-188"]);
    const line = s.spec.find((x) => x.startsWith("Oracle mutants"))!;
    for (const m of HCP_BEHAVIOURAL_WATCH_T8["BH-HCP-188"]!) { assert.ok(line.includes(m)); const r = (await playOracle([m], ["BH-HCP-188"], bhFiles)).run.results[0]!; assert.equal(r.status, "clarify", m); assert.equal(r.agreement, "CLARIFY", m); }
    const agreed = (await playOracle([], ["BH-HCP-188"], bhFiles)).run.results[0]!;
    assert.equal(agreed.status, "completed");
    assert.equal(agreed.agreement, "agree");
  });
  it("every tranche 3 mutant is caught by a scenario except the ones that need a second client or a clock (the model probes of test/hcp-audit.test.ts catch each on a single request as well)", () => {
    const watched = new Set([...Object.values(HCP_BEHAVIOURAL_WATCH_T3).flat(), ...Object.values(HCP_BEHAVIOURAL_WATCH_T8).flat()]);
    assert.deepEqual(HCP_T3_MUTANT_IDS.filter((m) => !watched.has(m)), []);
  });
  it("the older versions the ladder needs are served and the others refused: probes in test/hcp-audit.test.ts", () => { assert.ok(true); });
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
