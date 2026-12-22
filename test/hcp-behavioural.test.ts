// SPDX-License-Identifier: Apache-2.0
// Group BH-HCP (docs/42) against the reference HCP provider: every scenario ends as specified, and every mutant the watch table names ends its scenario failed, so
// a scenario that no mutant breaks is not shipped. Never a statement about a platform, never a conformance count.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HCP_BEHAVIOURAL_WATCH, HCP_BEHAVIOURAL_WATCH_T2, HCP_BEHAVIOURAL_WATCH_T3, HCP_BEHAVIOURAL_WATCH_T4, HCP_BEHAVIOURAL_WATCH_T5, HCP_BEHAVIOURAL_WATCH_T6, HCP_BEHAVIOURAL_WATCH_T7, HCP_BEHAVIOURAL_WATCH_T8, HCP_LIFECYCLE_MUTANT_IDS, HCP_PROVIDER_MUTANTS } from "../src/adapters/reference/hcp-provider.ts";
import { validateScenarioFile } from "../src/ceremony/scenario.ts";
import { ROOT } from "./helpers.ts";
import { bhFiles, playOracle } from "./hcp-play.ts";

const ids = bhFiles.flatMap((f) => f.scenarios.map((s) => s.id));
/** Tranche 1 (docs/42) and tranche 2 (docs/43, test/hcp-behavioural-entries.test.ts) name their mutants in separate tables (tranche 3, docs/44, in test/hcp-behavioural-audit.test.ts); together they cover every scenario. */
const WATCH = { ...HCP_BEHAVIOURAL_WATCH, ...HCP_BEHAVIOURAL_WATCH_T2, ...HCP_BEHAVIOURAL_WATCH_T3, ...HCP_BEHAVIOURAL_WATCH_T4, ...HCP_BEHAVIOURAL_WATCH_T5, ...HCP_BEHAVIOURAL_WATCH_T6, ...HCP_BEHAVIOURAL_WATCH_T7, ...HCP_BEHAVIOURAL_WATCH_T8 };

describe("BH-HCP: the behavioural scenarios against the reference HCP provider", () => {
  it("the file is a valid scenario file of group BH-HCP with ids BH-HCP-NNN", () => {
    const raw = JSON.parse(readFileSync(join(ROOT, "vectors", "bh-hcp", "bh-hcp.json"), "utf8")) as unknown;
    assert.deepEqual(validateScenarioFile(raw), []);
    assert.equal(bhFiles.length, 1); assert.equal(bhFiles[0]!.group, "BH-HCP");
    for (const id of ids) assert.match(id, /^BH-HCP-\d{3}$/);
  });
  it("the validator rejects a malformed agree check and a group that is neither FC nor BH", () => {
    const bad = (mut: (f: any) => void): string => { const f = JSON.parse(readFileSync(join(ROOT, "vectors", "bh-hcp", "bh-hcp.json"), "utf8")); mut(f); return validateScenarioFile(f).join("\n"); };
    const agreeAt = (f: any) => f.scenarios[6].completion.assert.find((c: any) => c.agree !== undefined);
    assert.match(bad((f) => { agreeAt(f).agree.member = 1; }), /agree/);
    assert.match(bad((f) => { agreeAt(f).agree.a.at = "Z"; }), /agree/);
    assert.match(bad((f) => { agreeAt(f).at = "C"; agreeAt(f).ceremony = "refused"; }), /exactly one of/);
    assert.match(bad((f) => { f.group = "XX-HCP"; }), /group must be/);
  });
  it("every scenario cites its census row and names the mutants that end it failed", () => {
    for (const s of bhFiles[0]!.scenarios) {
      assert.ok(s.spec.some((x) => x.startsWith("Census ")), `${s.id}: census row`);
      const line = s.spec.find((x) => x.startsWith("Oracle mutants"));
      assert.ok(line !== undefined, s.id);
      for (const m of WATCH[s.id] ?? []) assert.ok(line.includes(m), `${s.id}: ${m}`);
      assert.ok((WATCH[s.id] ?? []).length > 0, `${s.id}: a scenario no mutant breaks is not proven`);
    }
    assert.deepEqual(Object.keys(WATCH), ids);
    assert.deepEqual(Object.keys(HCP_BEHAVIOURAL_WATCH), ids.slice(0, 24));
    for (const ms of Object.values(WATCH)) for (const m of ms) assert.ok(m in HCP_PROVIDER_MUTANTS, m);
  });
  it("every scenario ends as specified against the oracle, never a conformance count", async () => {
    const { run } = await playOracle([], undefined, bhFiles);
    for (const r of run.results) { assert.ok(["completed", "ended-as-specified"].includes(r.status), `${r.id} ${r.status}: ${JSON.stringify(r).slice(0, 600)}`); assert.equal(r.countedAsConformance, false); }
    assert.deepEqual(run.results.map((r) => r.id), ids);
  });
  // tranche 1 only: the pairs of tranche 2 run in test/hcp-behavioural-entries.test.ts
  for (const [id, mutants] of Object.entries(HCP_BEHAVIOURAL_WATCH)) for (const m of mutants) {
    it(`${m} ends ${id} failed`, async () => {
      const { run } = await playOracle([m], [id], bhFiles);
      assert.equal(run.results[0]!.status, "failed", `${m} should end ${id} failed, got ${run.results[0]!.status}`);
    });
  }
  it("every lifecycle mutant is caught by a scenario or, where the harness has one client and no clock, by a model probe", () => {
    const watched = new Set(Object.values(HCP_BEHAVIOURAL_WATCH).flat());
    const probeOnly = HCP_LIFECYCLE_MUTANT_IDS.filter((m) => !watched.has(m));
    assert.deepEqual([...probeOnly].sort(), ["listCrossClient", "relinquishAnyGrant", "renewOutlastsGrant"]);
  });
});
