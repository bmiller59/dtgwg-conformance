// SPDX-License-Identifier: Apache-2.0
// Group BH-HCP, tranche 6 (docs/47, BH-HCP-153 onward, the rules that need a moving clock) against the reference HCP provider: every scenario ends as specified, every mutant the T6 watch
// table names ends its scenario failed, and every clock mutant that has a scenario is in the table. Never a statement about a platform, never a conformance count.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_BEHAVIOURAL_WATCH_T6, HCP_CLOCK_MUTANT_IDS, HCP_PROVIDER_MUTANTS } from "../src/adapters/reference/hcp-provider.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateScenarioFile } from "../src/ceremony/scenario.ts";
import { ROOT } from "./helpers.ts";
import { bhFiles, playOracle } from "./hcp-play.ts";

// the scenarios that rest on a rule the specification marks pending HCP confirmation (questions 16 and 19)
const CLARIFIED = ["BH-HCP-162", "BH-HCP-163"];
const t6 = bhFiles[0]!.scenarios.filter((s) => Number(s.id.slice(-3)) >= 153 && Number(s.id.slice(-3)) <= 166);

describe("BH-HCP tranche 6: the clock scenarios against the reference HCP provider", () => {
  it("the scenarios continue the numbering from BH-HCP-153 with no gap, and each names its census row, its spec lines and its mutants", () => {
    assert.deepEqual(t6.map((s) => s.id), Array.from({ length: t6.length }, (_, i) => `BH-HCP-${String(153 + i).padStart(3, "0")}`));
    assert.deepEqual(Object.keys(HCP_BEHAVIOURAL_WATCH_T6), t6.map((s) => s.id));
    for (const s of t6) {
      assert.ok(s.spec.some((x) => /^Census [A-Z0-9]+-\d+/.test(x) && x.endsWith("(docs/47)")), `${s.id}: census row`);
      assert.ok(s.spec.some((x) => x.startsWith("TF specs/hcp/")), `${s.id}: a specification line`);
      const line = s.spec.find((x) => x.startsWith("Oracle mutants") && x.includes("docs/47"));
      assert.ok(line !== undefined, s.id);
      for (const m of HCP_BEHAVIOURAL_WATCH_T6[s.id]!) { assert.ok(line.includes(m), `${s.id}: ${m}`); assert.ok(m in HCP_PROVIDER_MUTANTS, m); }
      assert.ok(HCP_BEHAVIOURAL_WATCH_T6[s.id]!.length > 0, `${s.id}: a scenario no mutant breaks is not proven`);
    }
  });
  it("a scenario that rests on a rule the specification marks pending HCP confirmation carries the CLARIFY line", () => {
    const clarified = t6.filter((s) => s.spec.some((x) => x.startsWith("CLARIFY (pending HCP confirmation)"))).map((s) => s.id);
    assert.deepEqual(clarified, CLARIFIED);
  });
  it("every scenario ends as specified against the oracle, never a conformance count", async () => {
    const { run } = await playOracle([], t6.map((s) => s.id), bhFiles);
    assert.equal(run.results.length, t6.length);
    for (const r of run.results) { assert.ok(["completed", "ended-as-specified"].includes(r.status), `${r.id} ${r.status}: ${JSON.stringify(r.steps?.filter((x: any) => !x.ok)).slice(0, 700)}`); assert.equal(r.countedAsConformance, false); }
  });
  for (const [id, mutants] of Object.entries(HCP_BEHAVIOURAL_WATCH_T6)) for (const m of mutants) {
    it(`${m} ends ${id} failed`, async () => {
      const { run } = await playOracle([m], [id], bhFiles);
      assert.equal(run.results[0]!.status, "failed", `${m} should end ${id} failed, got ${run.results[0]!.status}`);
    });
  }
  it("every clock mutant is caught by a scenario except the one only a model probe can catch (the time of each attempt against the first, noticeRetriedPast24h) (test/hcp-clock.test.ts catches each on its own)", () => {
    const watched = new Set(Object.values(HCP_BEHAVIOURAL_WATCH_T6).flat());
    assert.deepEqual(HCP_CLOCK_MUTANT_IDS.filter((m) => !watched.has(m)).sort(), ["noticeRetriedPast24h"]);
  });
  it("a provider that cannot move its clock skips every clock scenario with the reason 'needs a test clock' (reach, never failure)", async () => {
    const { run } = await playOracle([], t6.map((s) => s.id), bhFiles, { clock: false });
    assert.equal(run.results.length, t6.length);
    for (const r of run.results) { assert.equal(r.status, "skipped", r.id); assert.equal(r.reason, "needs a test clock"); }
  });
  it("the scenario validator accepts the clock step and the atLeast and atMost checks, and refuses a malformed one", () => {
    const f = JSON.parse(readFileSync(join(ROOT, "vectors", "bh-hcp", "bh-hcp.json"), "utf8")) as any;
    assert.deepEqual(validateScenarioFile(f), []);
    const withClock = (c: unknown): string => { const g = JSON.parse(JSON.stringify(f)); g.scenarios[152].steps[2].do = { clock: c }; return validateScenarioFile(g).join("\n"); };
    assert.equal(withClock({ by: "P", advanceMs: 1000 }), "");
    assert.equal(withClock({ by: "P", toInstant: { $received: { at: "C", type: "t", member: "m" } }, offsetMs: -1000 }), "");
    assert.match(withClock({ by: "P" }), /do\.clock/);
    assert.match(withClock({ by: "P", advanceMs: 1, toInstant: { $received: { at: "C", type: "t", member: "m" } } }), /do\.clock/);
    assert.match(withClock({ by: "X", advanceMs: 1 }), /do\.clock/);
  });
});
