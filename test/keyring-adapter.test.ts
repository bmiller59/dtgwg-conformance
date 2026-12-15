// SPDX-License-Identifier: Apache-2.0
// The keyring adapter (src/adapters/keyring) and the HCP producer class (src/hcp/emit.ts, src/hcp/build-emit.ts, vectors/hcp-emit). None of
// these tests needs keyring or a yarn install: they check the launch plan, the declaration, the classification of the 54 HCP versions and
// the engine's emit check with a stand-in adapter. The real run is recorded in a run folder, not here. Temporary directories only.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { KeyringAdapter } from "../src/adapters/keyring/adapter.ts";
import { KEYRING_EXPECTED_HCP_EMITS, NOT_BUILT_YET, PAYLOAD_VALIDATE_NOT_OFFERED, ROLE_ABSENT, keyringCapabilities } from "../src/adapters/keyring/capabilities.ts";
import { launchPlan } from "../src/adapters/keyring/launcher.ts";
import { ReferenceAdapter } from "../src/adapters/reference/reference.ts";
import { notOfferedEvidence } from "../src/adapter/contract.ts";
import type { Capabilities } from "../src/adapter/contract.ts";
import { loadHcpTasks } from "../src/hcp/catalog.ts";
import { hcpEmitPolicy, hcpEmittedErrors } from "../src/hcp/emit.ts";
import { runSuite } from "../src/runner/suite.ts";
import { loadSuite } from "../src/vectors/load.ts";
import { FIXTURES, ROOT, VECTORS, tempDir } from "./helpers.ts";

const tasks = loadHcpTasks();
const types = tasks.map((t) => t.typeUri);
const build = { commit: "91118184d", ref: "origin/release/tessero", emits: KEYRING_EXPECTED_HCP_EMITS, hcpTypes: types, tfCommit: "b8e0c6a4a59482b0d5fe1854144adc67f0902b95" };

describe("keyring adapter: launch plan", () => {
  it("runs keyring's own jest from its core package, under nice, with the node it is given", () => {
    const p = launchPlan("/x/kr", "/t/port", "/t/cache", "/n/node20", "/h/here", "/t/tmp");
    assert.equal(p.command, "nice");
    assert.deepEqual(p.args.slice(0, 4), ["-n", "10", "/n/node20", "/x/kr/node_modules/jest/bin/jest.js"]);
    assert.ok(p.args.includes("/h/here/jest.config.cjs") && p.args.includes("--runInBand"));
    assert.equal(p.cwd, "/x/kr/packages/core");
    assert.equal(p.env.KR_ROOT, "/x/kr");
    assert.equal(p.env.KR_HOST_PORT_FILE, "/t/port");
    assert.equal(p.env.KR_JEST_CACHE, "/t/cache");
    assert.equal(p.env.TZ, "GMT");
  });
});

describe("keyring adapter: declaration", () => {
  it("the 54 HCP versions are split exactly into emitted (30), role absent (6) and not built yet (18), with no overlap", () => {
    const e = new Set(KEYRING_EXPECTED_HCP_EMITS);
    const a = new Set(Object.keys(ROLE_ABSENT));
    const n = new Set(NOT_BUILT_YET);
    assert.equal(tasks.length, 54);
    assert.deepEqual([e.size, a.size, n.size], [30, 6, 18]);
    for (const t of types) assert.equal([e.has(t), a.has(t), n.has(t)].filter(Boolean).length, 1, t);
  });
  it("declares emit and the emitted types, no carrier, no send, and the right notOffered split", () => {
    const c = keyringCapabilities(build);
    assert.ok(c.optional.includes("emit"));
    assert.equal(c.emits?.length, 30);
    assert.deepEqual(c.supportedTypes, []);
    assert.deepEqual(c.carriers, []);
    const absent = Object.entries(c.notOffered ?? {}).filter(([k, v]) => k.startsWith("emit:") && notOfferedEvidence(v) !== undefined);
    const unbuilt = Object.entries(c.notOffered ?? {}).filter(([k, v]) => k.startsWith("emit:") && notOfferedEvidence(v) === undefined);
    assert.equal(absent.length, 6, "role absent is a cited notOffered entry: a not-applicable SKIP");
    assert.equal(unbuilt.length, 18, "not built yet is an uncited entry: a not-reached SKIP, never not-applicable");
    for (const [, v] of unbuilt) assert.match(typeof v === "string" ? v : v.reason, /^not built yet/);
    for (const [, v] of absent) assert.match(typeof v === "string" ? v : v.reason, /^role absent/);
  });
  it("payloadValidate is not offered, with evidence, so the 220 schema vectors are SKIP and not pass", () => {
    const c = keyringCapabilities(build);
    assert.ok(!c.optional.includes("payloadValidate"));
    assert.equal(c.notOffered?.["optional:payloadValidate"], PAYLOAD_VALIDATE_NOT_OFFERED);
    assert.ok(PAYLOAD_VALIDATE_NOT_OFFERED.evidence.length > 20);
  });
  it("refuses to declare when a version is neither emitted nor classified (a source change must be read, not guessed)", () => {
    assert.throws(() => keyringCapabilities({ ...build, emits: build.emits.slice(1) }), /neither emitted nor classified/);
  });
  it("declares nothing it does not do: the wrapper composes from the host's report and refuses the rest", async () => {
    const upstream = { capabilities: async () => ({ emits: build.emits, commit: "91118184d", ref: "origin/release/tessero" }), emit: async () => ({ documents: [] }), provision: async () => ({}), observe: async () => ({ value: 0 }) } as never;
    const a = new KeyringAdapter(upstream);
    const c = await a.capabilities();
    assert.equal(c.emits?.length, 30);
    assert.match(c.version, /91118184d/);
    await assert.rejects(() => a.send({} as never), /serves nothing/);
  });
});

describe("HCP producer class: the emit check", () => {
  const revoke = tasks.find((t) => t.slug === "hcp/grants/revoke" && t.version === "0.1")!;
  const example = revoke.examples.find((x) => x.role === "request")!.document;
  const doc = (over: Record<string, unknown> = {}): string => JSON.stringify({ ...example, type: revoke.typeUri, issuer: "did:web:mc.example", recipient: "did:web:vta.example", issuedAt: "2026-11-12T10:00:00Z", proof: { type: "DataIntegrityProof" }, ...over });
  const should = (): void => undefined;
  it("reads the envelope policy from the task's front matter", () => {
    assert.deepEqual(hcpEmitPolicy(revoke), { proofRequired: true, issuedAtRequired: true, recipientRequired: true });
  });
  it("accepts a conforming document, with the bare type or #request", () => {
    assert.deepEqual(hcpEmittedErrors(revoke, revoke.typeUri, [doc()], { should }), []);
    assert.deepEqual(hcpEmittedErrors(revoke, revoke.typeUri, [doc({ type: `${revoke.typeUri}#request` })], { should }), []);
  });
  it("refuses a bad payload, a missing proof, recipient or issuedAt, a wrong type and non-JSON", () => {
    const bad = (over: Record<string, unknown>): string[] => hcpEmittedErrors(revoke, revoke.typeUri, [doc(over)], { should });
    assert.match(bad({ payload: { grantId: "not-a-uuid" } }).join(), /payload/);
    assert.match(bad({ proof: undefined }).join(), /proof is REQUIRED/);
    assert.match(bad({ recipient: undefined, proof: undefined }).join(), /recipient is REQUIRED/);
    assert.match(bad({ issuedAt: undefined }).join(), /issuedAt is REQUIRED/);
    assert.match(bad({ type: "https://trusttasks.org/spec/hcp/grants/list/0.1" }).join(), /emitted type/);
    assert.match(hcpEmittedErrors(revoke, revoke.typeUri, ["{"], { should }).join(), /not JSON/);
  });
  it("notes a non-whole-second issuedAt as an advisory, not an error", () => {
    const notes: string[] = [];
    assert.deepEqual(hcpEmittedErrors(revoke, revoke.typeUri, [doc({ issuedAt: "2026-11-12T10:00:00.123Z" })], { should: (m) => void notes.push(m) }), []);
    assert.match(notes.join(), /whole-second/);
  });
});

describe("group EM-HCP (vectors/hcp-emit)", () => {
  const dir0 = join(VECTORS, "hcp-emit");
  const suite = loadSuite(dir0);
  const vectors = suite.files.filter((f) => f.file.group === "EM-HCP").flatMap((f) => f.file.vectors);
  it("is exactly what scripts/generate-vectors.ts produces", () => {
    const { dir, cleanup } = tempDir();
    try {
      mkdirSync(join(dir, "o"));
      const r = spawnSync(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", join(ROOT, "scripts", "generate-vectors.ts"), join(dir, "o")], { cwd: ROOT, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      for (const rel of ["manifest.json", "em-hcp.json", "rx-hcp.json"]) assert.equal(readFileSync(join(dir, "o", "hcp-emit", rel), "utf8"), readFileSync(join(dir0, rel), "utf8"), rel);
    } finally {
      cleanup();
    }
  });
  it("has one emit vector per HCP task version, each gated on `emit:<type>`", () => {
    assert.equal(vectors.length, 54);
    assert.deepEqual(vectors.map((v) => v.requires?.[1]).sort(), types.map((t) => `emit:${t}`).sort());
    for (const v of vectors) assert.deepEqual((v.requires ?? []).slice(0, 1), ["optional:emit"]);
  });
  it("an adapter that declares no emit is SKIP on every vector, never PASS", async () => {
    const r = await runSuite({ adapter: new ReferenceAdapter({ plain: false }), suite, tier: 1, today: "2026-11-15", fixtureRoot: FIXTURES });
    assert.equal(r.results.filter((x) => x.status !== "SKIP").length, 0);
  });
  it("the engine checks an emitted HCP document: a conforming one passes, a bad payload fails, a version not declared is SKIP", async () => {
    const t = tasks.find((x) => x.slug === "hcp/grants/revoke" && x.version === "0.1")!;
    const good: Record<string, any> = { ...t.examples.find((x) => x.role === "request")!.document, type: t.typeUri, issuer: "did:web:mc.example", recipient: "did:web:vta.example", issuedAt: "2026-11-12T10:00:00Z", proof: { type: "DataIntegrityProof" } };
    const run = async (payload: unknown) => {
      class Stub extends ReferenceAdapter {
        override async capabilities(): Promise<Capabilities> {
          const c = await super.capabilities();
          return { ...c, optional: [...c.optional, "emit"], emits: [t.typeUri] };
        }
        override async emit() {
          return { documents: [JSON.stringify({ ...good, payload })] };
        }
      }
      const r = await runSuite({ adapter: new Stub({ plain: false }), suite, tier: 1, today: "2026-11-15", fixtureRoot: FIXTURES });
      return r.results.filter((x) => x.status !== "SKIP");
    };
    const pass = await run(good.payload);
    assert.deepEqual(pass.map((x) => `${x.id}:${x.status}`), [`${vectors.find((v) => v.requires?.[1] === `emit:${t.typeUri}`)!.id}:PASS`]);
    const fail = await run({ grantId: "nope" });
    assert.equal(fail[0]!.status, "FAIL");
    assert.match(JSON.stringify(fail[0]), /payload/);
  });
});
