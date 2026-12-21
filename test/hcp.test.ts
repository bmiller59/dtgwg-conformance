// SPDX-License-Identifier: Apache-2.0
// Group HCP: the payload-schema tier of the Human Context Protocol trust tasks (src/hcp, vectors/hcp, vectors/imported/hcp).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ReferenceAdapter } from "../src/adapters/reference/reference.ts";
import { MUTANTS } from "../src/adapters/reference/mutants.ts";
import { extractExamples, HCP_DIR, loadHcpTasks, TYPE_GATED_SLUGS } from "../src/hcp/catalog.ts";
import { classifyInvalidExample } from "../src/plain/invalid-examples.ts";
import { foldSchemas, HCP_MUTANT_IDS, payloadErrors } from "../src/hcp/validate.ts";
import { checkNonVacuity, runSuite } from "../src/runner/suite.ts";
import { loadSuite } from "../src/vectors/load.ts";
import { FIXTURES, ROOT, VECTORS, tempDir } from "./helpers.ts";

const HCP = join(VECTORS, "hcp");
const suite = loadSuite(HCP);
// the schema tier (hcp.json); the REST refusal (hcp-rest.json, group HCP-REST) is tested in test/vti-hcp.test.ts
const vectors = suite.files.filter((f) => f.file.group === "HCP").flatMap((f) => f.file.vectors);
const tasks = loadHcpTasks();
const today = "2026-11-15";
const verdicts = vectors.flatMap((v) => v.steps.map((s) => ({ v, role: String(s.validatePayload!.document["type"]).endsWith("#response") ? "response" : "request", expect: s.validatePayload!.expect })));

describe("group HCP: vendored sources", () => {
  it("every vendored file matches the checksum in PROVENANCE.json, and the commit is a full SHA", () => {
    const prov = JSON.parse(readFileSync(join(HCP_DIR, "PROVENANCE.json"), "utf8")) as { commit: string; taskVersions: number; files: { path: string; sha256: string }[] };
    assert.match(prov.commit, /^[0-9a-f]{40}$/);
    assert.ok(prov.files.length > 0);
    for (const f of prov.files) assert.equal(createHash("sha256").update(readFileSync(join(HCP_DIR, f.path))).digest("hex"), f.sha256, f.path);
    assert.equal(prov.taskVersions, tasks.length);
  });
  it("every vector records the same task-force commit as the provenance", () => {
    const prov = JSON.parse(readFileSync(join(HCP_DIR, "PROVENANCE.json"), "utf8")) as { commit: string };
    for (const v of vectors) assert.equal(v.source?.tfCommit, prov.commit, v.id);
  });
  it("every task version has a request payload schema and at least one example under Request and Response", () => {
    for (const t of tasks) {
      assert.ok(t.examples.some((e) => e.role === "request"), `${t.slug} ${t.version}: no request example`);
      assert.ok(t.examples.some((e) => e.role === "response"), `${t.slug} ${t.version}: no response example`);
    }
  });
});

describe("group HCP: example extraction", () => {
  const md = [
    "## Abstract", "```json", "{\"type\":\"x#request\",\"payload\":{}}", "```",
    "## Request", "### Leg A", "```json", "{\"type\":\"https://t.example/a/0.1#request\",\"payload\":{\"a\":1}}", "```", "```text", "not json", "```",
    "## Response", "```json", "{\"type\":\"https://t.example/a/0.1#response\",\"payload\":{}}", "```",
    "```json", "{\"type\":\"https://t.example/error/0.6\",\"payload\":{}}", "```", "```json", "{oops", "```",
    "## Errors", "```json", "{\"type\":\"https://t.example/a/0.1#response\",\"payload\":{}}", "```",
  ].join("\n");
  it("collects only json blocks under Request and Response that are this task's documents", () => {
    const r = extractExamples(md, "https://t.example/a/0.1");
    assert.deepEqual(r.examples.map((e) => [e.section, e.role, e.line]), [["Request", "request", 7], ["Response", "response", 14]]);
    assert.deepEqual(r.uncollected.map((u) => u.line), [17, 20]);
  });
  it("takes a bare type under Request as a one-way request, and not under Response", () => {
    const bare = "## Request\n```json\n{\"type\":\"https://t.example/a/0.1\",\"payload\":{}}\n```\n## Response\n```json\n{\"type\":\"https://t.example/a/0.1\",\"payload\":{}}\n```";
    const r = extractExamples(bare, "https://t.example/a/0.1");
    assert.deepEqual(r.examples.map((e) => e.role), ["request"]);
    assert.equal(r.uncollected.length, 1);
  });
  it("collects every spec.md the same way twice", () => {
    assert.deepEqual(loadHcpTasks(HCP_DIR).map((t) => t.examples.length), tasks.map((t) => t.examples.length));
  });
});

describe("group HCP: schema folding and the oracle's check", () => {
  it("folds relative $refs into the vendored shared files without editing them", () => {
    const t = tasks.find((x) => x.slug === "hcp/grants/request" && x.version === "0.3")!;
    const f = foldSchemas(t);
    assert.ok(Object.keys(f.request["$defs"] as object).some((k) => k.endsWith("common.schema.json")), "the shared common.schema.json is folded in");
    assert.ok(!JSON.stringify(f.request).includes("../"), "no relative reference is left");
    assert.ok(f.response !== undefined);
  });
  it("every valid example of every task validates, and every refused invalid example is refused, under its own schema", () => {
    for (const t of tasks) {
      for (const e of t.examples) assert.deepEqual(payloadErrors(t, e.role, e.document["payload"]), [], `${t.slug} ${t.version} line ${e.line}`);
      const f = foldSchemas(t);
      for (const i of t.invalid) {
        const c = classifyInvalidExample({ request: f.request, ...(f.response === undefined ? {} : { response: f.response }) }, i).class;
        if (c === "refused") assert.ok(payloadErrors(t, i.variant === "response" ? "response" : "request", i.payload).length > 0, `${t.slug} ${t.version}: ${i.note}`);
      }
    }
  });
  it("a closed payload refuses an unknown member and a missing required member; the matching mutants accept them", () => {
    const t = tasks.find((x) => x.slug === "hcp/grants/fetch-request")!;
    const ok = { requestId: "u3Zq7Xb1Kc9VmT2pNw4Lr8Hs6Ye0Ja5Fd" };
    assert.deepEqual(payloadErrors(t, "request", ok), []);
    assert.ok(payloadErrors(t, "request", { ...ok, extra: 1 }).length > 0);
    assert.ok(payloadErrors(t, "request", {}).length > 0);
    assert.deepEqual(payloadErrors(t, "request", { ...ok, extra: 1 }, { mutant: "hcpOpenPayload" }), []);
    assert.deepEqual(payloadErrors(t, "request", {}, { mutant: "hcpIgnoreRequired" }), []);
    assert.deepEqual(payloadErrors(t, "request", { requestId: "short" }, { mutant: "hcpLooseValues" }), []);
    assert.ok(payloadErrors(t, "request", { requestId: "short" }).length > 0);
    assert.deepEqual(payloadErrors(t, "request", {}, { mutant: "hcpNoValidation" }), []);
    assert.ok(payloadErrors(t, "request", ok, { mutant: "hcpRejectAll" }).length > 0);
  });
  it("a payload keeps a member named like a schema keyword when a mutant strips the keyword", () => {
    const t = tasks.find((x) => x.slug === "hcp/grants/fetch-request")!;
    assert.ok(payloadErrors(t, "request", { requestId: "u3Zq7Xb1Kc9VmT2pNw4Lr8Hs6Ye0Ja5Fd", required: true }, { mutant: "hcpIgnoreRequired" }).length > 0);
  });
  it("hcpWrongRole checks a response under the request schema", () => {
    const t = tasks.find((x) => x.slug === "hcp/grants/fetch-request")!;
    const resp = { requestThreadId: "urn:uuid:4b8e2d6a-1c3f-4e7a-9d5b-2a0f6c8e1d47" };
    assert.deepEqual(payloadErrors(t, "response", resp), []);
    assert.ok(payloadErrors(t, "response", resp, { mutant: "hcpWrongRole" }).length > 0);
  });
  it("every HCP mutant is registered with the reference adapter's mutants", () => {
    for (const m of HCP_MUTANT_IDS) assert.ok(m in MUTANTS, m);
  });
});

describe("group HCP: the vectors", () => {
  it("is exactly what scripts/generate-vectors.ts produces", () => {
    const { dir, cleanup } = tempDir();
    try {
      mkdirSync(join(dir, "o"));
      const r = spawnSync(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", join(ROOT, "scripts", "generate-vectors.ts"), join(dir, "o")], { cwd: ROOT, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      for (const rel of ["hcp.json", "hcp-rest.json", "manifest.json", "not-generated.json"]) assert.equal(readFileSync(join(dir, "o", "hcp", rel), "utf8"), readFileSync(join(HCP, rel), "utf8"), rel);
    } finally {
      cleanup();
    }
  });
  it("is a separate suite: family hcp, group HCP, registry channel, tier 1, no send step", () => {
    assert.deepEqual(suite.files.map((f) => f.file.group), ["HCP", "HCP-REST"]);
    for (const v of vectors) {
      assert.equal(v.source?.channel, "registry", v.id);
      assert.equal(v.tier, 1, v.id);
      assert.ok(v.steps.every((s) => s.validatePayload !== undefined && s.send === undefined), v.id);
      const gated = TYPE_GATED_SLUGS.some((slug) => v.title.startsWith(`${slug} `));
      assert.deepEqual(v.requires, gated ? ["optional:payloadValidate", `https://trusttasks.org/spec/${v.title.split(" ")[0]}/${v.title.split(" ")[1]!.replace(":", "")}`] : ["optional:payloadValidate"], v.id);
    }
    assert.ok(suite.files.every((f) => f.file.family === "hcp"));
  });
  it("the checks are the schema-refused invalid examples plus the extracted valid examples, counted from the sources", () => {
    let refusedOrFormat = 0, accepted = 0, valid = 0;
    for (const t of tasks) {
      const f = foldSchemas(t);
      for (const i of t.invalid) {
        const c = classifyInvalidExample({ request: f.request, ...(f.response === undefined ? {} : { response: f.response }) }, i).class;
        if (c === "refused" || c === "format-only") refusedOrFormat++; else accepted++;
      }
      valid += t.examples.length;
    }
    assert.equal(verdicts.length, refusedOrFormat + valid);
    assert.equal(verdicts.filter((x) => x.expect === "valid").length, valid);
    const ng = JSON.parse(readFileSync(join(HCP, "not-generated.json"), "utf8")) as { invalidExamplesTheirSchemaAccepts: unknown[]; blocksNotCollected: unknown[]; rulesNotGenerated: { tasks: string[] }[] };
    assert.equal(ng.invalidExamplesTheirSchemaAccepts.length, accepted);
    assert.equal(ng.blocksNotCollected.length, tasks.reduce((n, t) => n + t.uncollected.length, 0));
    assert.ok(ng.rulesNotGenerated.length > 0);
  });
  it("a vector's invalid and valid checks are never mixed, and every vector cites the example it rests on", () => {
    for (const v of vectors) {
      assert.equal(new Set(v.steps.map((s) => s.validatePayload!.expect)).size, 1, v.id);
      assert.ok(v.spec.length >= v.steps.length, v.id);
    }
  });
  it("the reference oracle passes every vector", async () => {
    const run = await runSuite({ adapter: new ReferenceAdapter(), suite, tier: 1, today, fixtureRoot: FIXTURES });
    // HCP-REST-001 (the REST refusal) has no oracle: the reference serves no hcp/* type, so it is a SKIP (reach), never a pass
    const rest = run.results.filter((r) => r.id.startsWith("HCP-REST-"));
    assert.deepEqual(rest.map((r) => r.status), ["SKIP"]);
    const schema = run.results.filter((r) => !r.id.startsWith("HCP-REST-"));
    assert.deepEqual(schema.filter((r) => r.status !== "PASS" && r.status !== "CLARIFY"), []);
    assert.equal(schema.length, vectors.length);
  });
  it("the delegations vectors name their task type: an adapter that holds no such task and cites a notOffered entry skips them with the evidence, never fails them", async () => {
    const gatedIds = vectors.filter((v) => TYPE_GATED_SLUGS.some((slug) => v.title.startsWith(`${slug} `))).map((v) => v.id);
    assert.deepEqual(gatedIds, ["HCP-014", "HCP-015", "HCP-016", "HCP-017", "HCP-018", "HCP-019", "HCP-020", "HCP-021"]);
    const types = loadHcpTasks().filter((t) => TYPE_GATED_SLUGS.includes(t.slug)).map((t) => t.typeUri);
    const a = new ReferenceAdapter();
    const caps = await a.capabilities();
    const notOffered = Object.fromEntries(types.map((t) => [t, { reason: "VTI holds no such task", evidence: "VTI source" }]));
    const bare = Object.assign(Object.create(a) as ReferenceAdapter, { capabilities: async () => ({ ...caps, unlistedTypes: [], notOffered }) });
    const run = await runSuite({ adapter: bare, suite, tier: 1, today, fixtureRoot: FIXTURES });
    for (const r of run.results.filter((x) => gatedIds.includes(x.id))) {
      assert.equal(r.status, "SKIP", r.id);
      assert.equal(r.evidence, "VTI source", r.id);
    }
    assert.deepEqual(run.results.filter((x) => !gatedIds.includes(x.id) && !x.id.startsWith("HCP-REST-") && x.status !== "PASS" && x.status !== "CLARIFY"), []);
    // the reference serves the types (unlisted in discovery), so it runs them
    const ref = await runSuite({ adapter: a, suite, tier: 1, today, fixtureRoot: FIXTURES });
    for (const r of ref.results.filter((x) => gatedIds.includes(x.id))) assert.ok(r.status === "PASS" || r.status === "CLARIFY", r.id);
  });
  it("an adapter that does not declare payloadValidate skips every vector, never passes it", async () => {
    const a = new ReferenceAdapter();
    const caps = await a.capabilities();
    const bare = Object.assign(Object.create(a) as ReferenceAdapter, { capabilities: async () => ({ ...caps, optional: caps.optional.filter((o) => o !== "payloadValidate") }) });
    const run = await runSuite({ adapter: bare, suite, tier: 1, today, fixtureRoot: FIXTURES });
    assert.ok(run.results.every((r) => r.status === "SKIP"));
  });
  it("every mutant a vector names is caught by it, and each invalid vector names at least one", async () => {
    const rows = await checkNonVacuity(suite, FIXTURES);
    assert.ok(rows.length > 0);
    assert.deepEqual(rows.filter((r) => !r.caught), []);
    for (const v of vectors) if (v.clarify === null && v.steps[0]!.validatePayload!.expect === "invalid") assert.ok((v.mutants ?? []).length > 0, v.id);
  });
  it("the oracle's mutants that stand for a missing check are each caught by some vector", () => {
    const named = new Set(vectors.flatMap((v) => v.mutants ?? []));
    for (const m of HCP_MUTANT_IDS) assert.ok(named.has(m), `no vector catches ${m}`);
  });
});
