// SPDX-License-Identifier: Apache-2.0
// Ceremony scenario status `clarify` and the labelled difference (docs/25): the validator, the runner, and the tables that count them. Two reference parties and the
// HCP oracle: this shows the engine works, never anything about a platform.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { validateScenarioFile } from "../src/ceremony/scenario.ts";
import type { Scenario, ScenarioFile } from "../src/ceremony/scenario.ts";
import { countStatuses, markdownTable } from "../src/ceremony/counts.ts";
import { addTally, combineScenarios, emptyTally, completion } from "../src/glance/rollup.ts";
import { ceremonyBlock } from "../src/glance/ceremonies.ts";
import { bhFiles, playOracle } from "./hcp-play.ts";
import { tempDir } from "./helpers.ts";

const scenarioOf = (id: string): Scenario => bhFiles[0]!.scenarios.find((s) => s.id === id)!;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const only = (id: string, edit: (s: Scenario) => void): ScenarioFile => { const s = clone(scenarioOf(id)); edit(s); return { ...clone(bhFiles[0]!), scenarios: [s] }; };

describe("clarify status and labelled differences: validator", () => {
  it("accepts the committed BH-HCP file, and names a malformed clarify note or difference list", () => {
    assert.deepEqual(validateScenarioFile(bhFiles[0]), []);
    const bad = (id: string, edit: (s: Scenario) => void): string => validateScenarioFile(only(id, edit)).join("\n");
    assert.match(bad("BH-HCP-188", (s) => { s.completion.assert[1]!.clarify = ""; }), /clarify: a non-empty note/);
    assert.match(bad("BH-HCP-022", (s) => { s.steps.at(-1)!.expect![0]!.received!.difference = ["notFound"]; }), /difference: a non-empty list of codes that received.code also lists/);
    assert.match(bad("BH-HCP-022", (s) => { s.steps.at(-1)!.expect![0]!.received!.difference = []; }), /difference/);
  });
});

describe("clarify status and labelled differences: runner", () => {
  it("BH-HCP-188 against the oracle agrees, and the same check failing alone ends clarify, not failed", async () => {
    const ok = (await playOracle([], ["BH-HCP-188"], bhFiles)).run.results[0]!;
    assert.deepEqual([ok.status, ok.agreement, ok.differences], ["completed", "agree", undefined]);
    const f = only("BH-HCP-188", (s) => { s.completion.assert[1]!.payload!.member = "events.5"; }); // an answer the oracle does not give, on a marked check
    const r = (await playOracle([], ["BH-HCP-188"], [f])).run.results[0]!;
    assert.equal(r.status, "clarify");
    assert.equal(r.agreement, "CLARIFY");
    assert.equal(r.failedStep, "completion");
    assert.match(r.reason, /CLARIFY: /);
    assert.equal(r.differences!.length, 1);
  });
  it("an unmarked check that fails on an opted-in scenario ends failed with agreement differ", async () => {
    const f = only("BH-HCP-188", (s) => { s.completion.assert[0]!.ceremony = "refused"; });
    const r = (await playOracle([], ["BH-HCP-188"], [f])).run.results[0]!;
    assert.deepEqual([r.status, r.agreement], ["failed", "differ"]);
  });
  it("a failed marked check beside a failed unmarked one is failed, not clarify", async () => {
    const f = only("BH-HCP-188", (s) => { s.completion.assert[0]!.ceremony = "refused"; s.completion.assert[1]!.payload!.member = "events.5"; });
    assert.equal((await playOracle([], ["BH-HCP-188"], [f])).run.results[0]!.status, "failed");
  });
  it("a code listed as a difference passes, the scenario keeps its own end status, and the result records it", async () => {
    const f = only("BH-HCP-022", (s) => { for (const st of s.steps) for (const c of st.expect ?? []) if (c.received?.difference !== undefined) c.received.difference = ["unsupportedVersion"]; });
    const r = (await playOracle([], ["BH-HCP-022"], [f])).run.results[0]!;
    assert.equal(r.status, "ended-as-specified"); // the scenario's own end state is a refusal; the difference does not change it
    assert.equal(r.agreement, "CLARIFY");
    assert.match(r.differences!.join(), /accepted unsupportedVersion as a labelled difference/);
    // the oracle's own answer, unchanged scenario: agree, nothing recorded
    const plain = (await playOracle([], ["BH-HCP-022"], bhFiles)).run.results[0]!;
    assert.deepEqual([plain.status, plain.agreement, plain.differences], ["ended-as-specified", "agree", undefined]);
  });
  it("a scenario that does not opt in carries no agreement and no differences, so an older record reads as before", async () => {
    const r = (await playOracle([], ["BH-HCP-001"], bhFiles)).run.results[0]!;
    assert.equal("agreement" in r, false);
    assert.equal("differences" in r, false);
  });
  it("the three scenarios that accept a host-gate refusal (022, 087, 152) opt in, and 188 is the one that marks a clarify check", () => {
    const diff = (id: string): number => scenarioOf(id).steps.flatMap((s) => s.expect ?? []).filter((c) => c.received?.difference?.includes("permissionDenied") === true).length;
    for (const id of ["BH-HCP-022", "BH-HCP-087", "BH-HCP-152"]) assert.ok(diff(id) > 0, id);
    const marked = bhFiles[0]!.scenarios.filter((s) => [...s.steps.flatMap((x) => x.expect ?? []), ...s.completion.assert].some((c) => c.clarify !== undefined)).map((s) => s.id);
    assert.deepEqual(marked, ["BH-HCP-188"]);
  });
});

describe("clarify status: counts and rollup", () => {
  it("counts a clarify result and shows its column only when one exists", () => {
    const withC = countStatuses({ results: [{ id: "A", status: "completed", terminal: null, reason: "" }, { id: "B", status: "clarify", terminal: null, reason: "" }] });
    assert.equal(withC.clarify, 1);
    assert.match(markdownTable([{ label: "x", counts: withC }]), /\| skipped \| clarify \| total \|/);
    const without = countStatuses({ results: [{ id: "A", status: "completed", terminal: null, reason: "" }] });
    assert.equal(markdownTable([{ label: "x", counts: without }]).split("\n")[0], "| Run | completed | ended-as-specified | failed | inconclusive | incomplete | skipped | total |");
  });
  it("a clarify scenario is run, never completed and never failed", () => {
    const t = emptyTally();
    for (const s of ["completed", "clarify", "skipped"]) addTally(t, s);
    assert.equal(t.clarify, 1);
    assert.equal(completion(t), 0.5);
    const none = emptyTally();
    addTally(none, "completed");
    assert.equal("clarify" in none, false); // a tally of older records reads as before
    assert.equal(combineScenarios([{ scenarios: new Map([["A", "clarify"]]) }, { scenarios: new Map([["A", "completed"]]) }] as never).get("A"), "clarify");
    assert.equal(combineScenarios([{ scenarios: new Map([["A", "clarify"]]) }, { scenarios: new Map([["A", "failed"]]) }] as never).get("A"), "failed");
  });
  it("the ceremony block adds the clarify and labelled-difference columns only for a record that has one", () => {
    const tmp = tempDir(), root = tmp.dir;
    const put = (row: string, results: object[]): void => { const d = join(root, "ceremonies", row, "g"); mkdirSync(d, { recursive: true }); writeFileSync(join(d, "scenario-result.json"), JSON.stringify({ results })); };
    const cfg = (row: string) => ({ rows: [{ row, pair: "A + B", kind: "oracle" }] }) as never;
    put("plain", [{ id: "FC-AAA-001", status: "completed" }]);
    put("diff", [{ id: "FC-AAA-001", status: "completed", agreement: "CLARIFY" }, { id: "FC-AAA-002", status: "clarify", agreement: "CLARIFY" }]);
    assert.doesNotMatch(ceremonyBlock(root, cfg("plain")), /clarify|Labelled/);
    const t = ceremonyBlock(root, cfg("diff"));
    assert.match(t, /Labelled differences \(CLARIFY\)/);
    assert.match(t, /FC-AAA-001, FC-AAA-002/);
    tmp.cleanup();
  });
});

