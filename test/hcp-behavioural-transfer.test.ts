// SPDX-License-Identifier: Apache-2.0
// Group BH-HCP, tranche 5 (docs/46, BH-HCP-116 onward, export, import and the chunked transfer) against the reference HCP provider: every scenario ends as specified, every mutant the T5 watch
// table names ends its scenario failed, and every transfer mutant that has a scenario is in the table. Never a statement about a platform, never a conformance count.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_BEHAVIOURAL_WATCH_T5, HCP_PROVIDER_MUTANTS, HCP_T5_MUTANT_IDS } from "../src/adapters/reference/hcp-provider.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateScenarioFile } from "../src/ceremony/scenario.ts";
import { ROOT } from "./helpers.ts";
import { bhFiles, playOracle } from "./hcp-play.ts";

// the scenarios that rest on a rule the specification marks pending HCP confirmation (questions 19, 20, 21)
const CLARIFIED = ["BH-HCP-121", "BH-HCP-128", "BH-HCP-129", "BH-HCP-138", "BH-HCP-151"];
const t5 = bhFiles[0]!.scenarios.filter((s) => Number(s.id.slice(-3)) >= 116 && Number(s.id.slice(-3)) <= 152);

describe("BH-HCP tranche 5: the export, import and transfer scenarios against the reference HCP provider", () => {
  it("the scenarios continue the numbering from BH-HCP-116 with no gap, and each names its census row, its spec lines and its mutants", () => {
    assert.deepEqual(t5.map((s) => s.id), Array.from({ length: t5.length }, (_, i) => `BH-HCP-${String(116 + i).padStart(3, "0")}`));
    assert.deepEqual(Object.keys(HCP_BEHAVIOURAL_WATCH_T5), t5.map((s) => s.id));
    for (const s of t5) {
      assert.ok(s.spec.some((x) => /^Census [A-Z0-9]+-\d+/.test(x) && x.endsWith("(docs/46)")), `${s.id}: census row`);
      assert.ok(s.spec.some((x) => x.startsWith("TF specs/hcp/")), `${s.id}: a specification line`);
      const line = s.spec.find((x) => x.startsWith("Oracle mutants") && x.includes("docs/46"));
      assert.ok(line !== undefined, s.id);
      for (const m of HCP_BEHAVIOURAL_WATCH_T5[s.id]!) { assert.ok(line.includes(m), `${s.id}: ${m}`); assert.ok(m in HCP_PROVIDER_MUTANTS, m); }
      assert.ok(HCP_BEHAVIOURAL_WATCH_T5[s.id]!.length > 0, `${s.id}: a scenario no mutant breaks is not proven`);
    }
  });
  it("a scenario that rests on a rule the specification marks pending HCP confirmation carries the CLARIFY line", () => {
    const clarified = t5.filter((s) => s.spec.some((x) => x.startsWith("CLARIFY (pending HCP confirmation)"))).map((s) => s.id);
    assert.deepEqual(clarified, CLARIFIED);
  });
  it("every scenario ends as specified against the oracle, never a conformance count", async () => {
    const { run } = await playOracle([], t5.map((s) => s.id), bhFiles);
    assert.equal(run.results.length, t5.length);
    for (const r of run.results) { assert.ok(["completed", "ended-as-specified"].includes(r.status), `${r.id} ${r.status}: ${JSON.stringify(r.steps?.filter((x: any) => !x.ok)).slice(0, 700)}`); assert.equal(r.countedAsConformance, false); }
  });
  for (const [id, mutants] of Object.entries(HCP_BEHAVIOURAL_WATCH_T5)) for (const m of mutants) {
    it(`${m} ends ${id} failed`, async () => {
      const { run } = await playOracle([m], [id], bhFiles);
      assert.equal(run.results[0]!.status, "failed", `${m} should end ${id} failed, got ${run.results[0]!.status}`);
    });
  }
  it("every tranche 5 mutant is caught by a scenario except the four only a model probe can catch (the size limits and a manifest lie are provider- and carrier-dependent, class E) (test/hcp-transfer.test.ts catches each on a single request)", () => {
    const watched = new Set(Object.values(HCP_BEHAVIOURAL_WATCH_T5).flat());
    assert.deepEqual(HCP_T5_MUTANT_IDS.filter((m) => !watched.has(m)).sort(), ["endRepeatFails", "exportTooLargeEvent", "exportTooLargeStages", "putLengthUnchecked"]);
  });
  it("the scenario validator accepts the transfer check (and lacks, oneOf) and refuses a malformed one", () => {
    const f = JSON.parse(readFileSync(join(ROOT, "vectors", "bh-hcp", "bh-hcp.json"), "utf8")) as any;
    assert.deepEqual(validateScenarioFile(f), []);
    const withCheck = (c: unknown): string => { const g = JSON.parse(JSON.stringify(f)); g.scenarios[120].steps.at(-1).expect = [c]; return validateScenarioFile(g).join("\n"); };
    assert.equal(withCheck({ at: "K", thread: "t", transfer: { kind: "export" } }), "");
    assert.equal(withCheck({ at: "K", thread: "t", transfer: { kind: "result", member: "outcomes.0.outcome", equals: "imported" } }), "");
    assert.equal(withCheck({ at: "K", thread: "t", payload: { type: "x", member: "a", lacks: "u" } }), "");
    assert.equal(withCheck({ at: "K", thread: "t", payload: { type: "x", member: "a", oneOf: ["u", "v"] } }), "");
    assert.match(withCheck({ at: "K", thread: "t", transfer: { kind: "other" } }), /transfer/);
    assert.match(withCheck({ at: "K", thread: "t", transfer: { kind: "export", member: "a" } }), /transfer/);
    assert.match(withCheck({ at: "K", thread: "t", transfer: { kind: "export" }, ceremony: "held" }), /exactly one of/);
  });
});
