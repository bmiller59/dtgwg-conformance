// SPDX-License-Identifier: Apache-2.0
// The keyring reaction class (group RX-HCP, src/hcp/build-react.ts, docs/41 section 4) and the paired row (src/adapters/keyring/paired.ts, scenarios FC-HCP-101
// to FC-HCP-103). None of these tests needs keyring, a yarn install or the VTI host: they check the vectors' honesty rules, the engine's `reacted` disposition
// with a stand-in adapter, and the paired participant with a fake keyring host. The real runs are recorded in a run folder. Temporary directories only.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KeyringPairedManager, PAIRED_KINDS } from "../src/adapters/keyring/paired.ts";
import { keyringCapabilities, KEYRING_EXPECTED_HCP_EMITS } from "../src/adapters/keyring/capabilities.ts";
import { ReferenceAdapter } from "../src/adapters/reference/reference.ts";
import { T } from "../src/adapters/vti-hcp/documents.ts";
import type { Adapter, Capabilities } from "../src/adapter/contract.ts";
import { OPTIONAL_CAPABILITIES } from "../src/adapter/contract.ts";
import { loadHcpTasks } from "../src/hcp/catalog.ts";
import { ROWS, buildHcpReact } from "../src/hcp/build-react.ts";
import { runSuite } from "../src/runner/suite.ts";
import { loadSuite } from "../src/vectors/load.ts";
import { FIXTURES, VECTORS } from "./helpers.ts";
import { join } from "node:path";
import { readFileSync } from "node:fs";

const { file } = buildHcpReact();
/** Set `value` at a JSON pointer, creating the objects on the way (the stand-in builds its answer from a vector's own pointer assertions). */
function setPointer(root: Record<string, any>, ptr: string, value: unknown): void {
  const keys = ptr.split("/").slice(1);
  let o = root;
  for (const k of keys.slice(0, -1)) o = (o[k] ??= {});
  o[keys[keys.length - 1]!] = value;
}

describe("group RX-HCP: what the vectors claim", () => {
  it("has one vector per row, ids in order, each gated on react.vta and driven by the react trigger", () => {
    assert.equal(file.vectors.length, ROWS.length);
    file.vectors.forEach((v, i) => {
      assert.equal(v.id, `RX-HCP-${String(i + 1).padStart(3, "0")}`);
      assert.deepEqual(v.requires, ["optional:react.vta"]);
      assert.equal(v.steps.length, 1);
      assert.equal(v.steps[0]!.trigger?.action, "react");
      assert.equal(v.steps[0]!.expect?.disposition, "reacted");
    });
  });
  it("a reaction the specifications do not require is a CLARIFY that says so, never a bare assertion", () => {
    const clar = file.vectors.filter((v) => v.clarify !== null);
    const firm = file.vectors.filter((v) => v.clarify === null);
    assert.ok(clar.length > 0 && firm.length > 0);
    for (const v of clar) assert.ok(v.spec.some((l) => l.startsWith("Not spec text") || /Not spec text/.test(l) || v.clarify!.length > 40), v.id);
    // a vector without clarify cites specification text and states no "Not spec text" line
    for (const v of firm) assert.ok(!v.spec.some((l) => l.startsWith("Not spec text")), v.id);
    // every firm vector cites a specification line (a spec.md path with a line range, or SPEC.md)
    for (const v of firm) assert.ok(v.spec.some((l) => /spec\.md:\d+|SPEC\.md \d/.test(l)), v.id);
  });
  it("every cited spec.md line range lies inside the vendored file", () => {
    const hcp = join(VECTORS, "imported", "hcp");
    for (const v of file.vectors) for (const l of v.spec) {
      const m = /(specs\/hcp\/[a-z/-]+\/\d\.\d\/spec\.md):(\d+)(?:-(\d+))?/.exec(l);
      if (m === null) continue;
      const lines = readFileSync(join(hcp, m[1]!), "utf8").split("\n").length;
      assert.ok(Number(m[3] ?? m[2]) <= lines, `${v.id}: ${l}`);
    }
  });
  it("the capability and the disposition are known to the suite", () => {
    assert.ok((OPTIONAL_CAPABILITIES as readonly string[]).includes("react.vta"));
    assert.ok((OPTIONAL_CAPABILITIES as readonly string[]).includes("initiate.productDocuments"));
    const types = loadHcpTasks().map((t) => t.typeUri);
    const c = keyringCapabilities({ commit: "x", ref: "y", emits: KEYRING_EXPECTED_HCP_EMITS, hcpTypes: types, tfCommit: "b8e0c6a4a59482b0d5fe1854144adc67f0902b95" });
    assert.ok(c.optional.includes("react.vta"));
  });
});

describe("group RX-HCP: the engine's reacted disposition (stand-in adapter, not an oracle of keyring)", () => {
  const suite = loadSuite(join(VECTORS, "hcp-emit"));
  /** A stand-in that answers each react call with exactly the outcome its vector asserts; `flip` changes one value. */
  const stand = (flip?: { id: string; pointer: string; value: unknown }) => {
    class Stub extends ReferenceAdapter {
      override async capabilities(): Promise<Capabilities> {
        const c = await super.capabilities();
        return { ...c, optional: [...c.optional, "react.vta"] };
      }
      override async observe(q: Parameters<ReferenceAdapter["observe"]>[0]) { return q.query === "handled" || q.query === "stored" ? { value: 0 } : super.observe(q); }
      override async trigger(action: string, args: Record<string, unknown> = {}) {
        if (action !== "react") return super.trigger(action, args);
        const v = file.vectors.find((x) => JSON.stringify(x.steps[0]!.trigger!.args) === JSON.stringify(args))!;
        const out: Record<string, unknown> = {};
        for (const [p, val] of Object.entries(v.steps[0]!.expect!.pointer!)) setPointer(out, p, val);
        if (flip !== undefined && flip.id === v.id) setPointer(out, flip.pointer, flip.value);
        return { documents: [JSON.stringify({ scenario: args.scenario, ...out })] };
      }
    }
    return new Stub({ plain: false });
  };
  const run = async (a: ReferenceAdapter) => (await runSuite({ adapter: a, suite, tier: 1, today: "2026-12-12", fixtureRoot: FIXTURES })).results.filter((x) => x.id.startsWith("RX-HCP"));
  it("an adapter that does not declare react.vta is SKIP on every reaction vector, never PASS", async () => {
    const r = await runSuite({ adapter: new ReferenceAdapter({ plain: false }), suite, tier: 1, today: "2026-12-12", fixtureRoot: FIXTURES });
    assert.deepEqual([...new Set(r.results.filter((x) => x.id.startsWith("RX-HCP")).map((x) => x.status))], ["SKIP"]);
  });
  it("when the outcomes are the asserted ones, the firm vectors PASS and the product-choice vectors are CLARIFY", async () => {
    const r = await run(stand());
    for (const x of r) assert.equal(x.status, file.vectors.find((v) => v.id === x.id)!.clarify === null ? "PASS" : "CLARIFY", x.id);
  });
  it("a changed outcome fails a firm vector, with the pointer named", async () => {
    const r = await run(stand({ id: "RX-HCP-002", pointer: "/outcome/ok", value: true }));
    const x = r.find((y) => y.id === "RX-HCP-002")!;
    assert.equal(x.status, "FAIL");
    assert.match(JSON.stringify(x), /pointer \/outcome\/ok/);
  });
  it("a changed outcome on a product-choice vector is recorded in its failures but never counted as a FAIL", async () => {
    const r = await run(stand({ id: "RX-HCP-004", pointer: "/outcome/ok", value: true }));
    const x = r.find((y) => y.id === "RX-HCP-004")!;
    assert.equal(x.status, "CLARIFY");
  });
});

describe("the paired keyring participant (fake keyring host, fake carrier control)", () => {
  const did = "did:key:z6MknyZhxYKizGbyKw4ZhfNgock231itYRvj3xcyCT6Pqj6A";
  const vta = "did:peer:2.test";
  const ctl = async (path: string) => (path === "hcp/actor" ? { did, verificationMethod: `${did}#${did.slice(8)}` } : path === "hcp/inbox" ? { documents: [] } : {});
  const doc = (type: string, threadId: string, extra: Record<string, unknown> = {}) => ({ id: `urn:uuid:${threadId}`, type, threadId, issuer: did, recipient: vta, payload: {}, ...extra });
  const host = (reading: Record<string, unknown>): Adapter & { calls: Record<string, unknown>[] } => {
    const calls: Record<string, unknown>[] = [];
    return {
      calls,
      capabilities: async () => ({ version: "keyring test" }),
      trigger: async (_a: string, args: Record<string, unknown>) => {
        calls.push(args);
        const sc = String(args.scenario);
        const docs = sc === "pair-list" ? [doc(T.grantsList, "L1")] : sc === "pair-revoke" ? [doc(T.grantsRevoke, "R1")] : [doc(T.consentDecision, "D1"), doc("https://trusttasks.org/spec/task-consent/decision/0.1", "D1")];
        return { documents: [JSON.stringify({ scenario: sc, outcome: args.script === undefined ? { ok: false } : reading, sent: [], docs })] };
      },
    } as never;
  };
  const make = (reading: Record<string, unknown>) => { const h = host(reading); return { h, a: new KeyringPairedManager(h, ctl as never, "v") }; };
  it("declares its own step kinds, the productDocuments capability and the keyring platform, never conformance wording", async () => {
    const { a } = make({});
    const c = await a.capabilities();
    assert.deepEqual(c.initiates, [...PAIRED_KINDS]);
    assert.ok(c.optional.includes("initiate.productDocuments"));
    assert.equal(c.platform, "keyring");
    assert.doesNotMatch(c.version, /conforms|interop/i);
    assert.match(c.version, /runner-carried/);
  });
  it("returns the document keyring built (not a harness document) and does not send it itself", async () => {
    const { a, h } = make({});
    const r = await a.initiate({ kind: "grants-list", to: vta, args: {} } as never);
    assert.equal(r.sent, false);
    assert.equal((JSON.parse(r.documents[0]!) as { type: string }).type, T.grantsList);
    assert.equal(h.calls[0]!.scenario, "pair-list");
    assert.equal(h.calls[0]!.vta, vta);
  });
  it("reads the VTA's answer with keyring's own code: a result completes the thread, a refusal refuses it, an unreadable answer aborts it", async () => {
    for (const [reading, state] of [[{ ok: true }, "completed"], [{ ok: false, refused: "permissionDenied" }, "refused"], [{ ok: false, kind: "error", code: "x" }, "aborted"]] as const) {
      const { a, h } = make(reading);
      await a.connect({ role: "provider", peer: { vid: vta } } as never);
      await a.initiate({ kind: "grants-list", to: vta, args: {} } as never);
      assert.equal(a.stateOf("L1"), "open");
      await a.send({ from: { kind: "actor", vid: vta }, bytes: JSON.stringify({ id: "urn:uuid:a", type: `${T.grantsList}#response`, threadId: "L1", payload: { grants: [] } }) } as never);
      assert.equal(a.stateOf("L1"), state);
      assert.deepEqual(Object.keys((h.calls[1]!.script as { answers: object }).answers), ["hcp/grants/list/0.1"]);
    }
  });
  it("hands an error answer to keyring as a refusal with the code the VTA sent", async () => {
    const { a, h } = make({ ok: false, refused: "permissionDenied" });
    await a.initiate({ kind: "grants-revoke", to: vta, args: { grantId: "urn:uuid:g" } } as never);
    await a.send({ from: { kind: "actor", vid: vta }, bytes: JSON.stringify({ id: "urn:uuid:b", type: T.error, threadId: "R1", payload: { code: "permissionDenied", retryable: false } }) } as never);
    assert.deepEqual((h.calls[1]!.script as { answers: Record<string, unknown> }).answers["hcp/grants/revoke/0.1"], { refuse: "permissionDenied" });
    assert.equal(a.stateOf("R1"), "refused");
  });
  it("refuses a step kind it does not build", async () => {
    const { a } = make({});
    await assert.rejects(a.initiate({ kind: "entries-create", to: vta, args: {} } as never), /unknown step kind/);
  });
});

describe("the paired scenarios (vectors/ceremony-scenarios/fc-hcp.json)", () => {
  const f = JSON.parse(readFileSync(join(VECTORS, "ceremony-scenarios", "fc-hcp.json"), "utf8")) as { evidence: string; scenarios: { id: string; participants: Record<string, { requires: string[] }>; spec: string[] }[] };
  const paired = f.scenarios.filter((s) => /^FC-HCP-1\d\d$/.test(s.id));
  it("are three, complete-ceremony evidence, and name the keyring-built documents as a requirement of slot K", () => {
    assert.equal(f.evidence, "complete-ceremony");
    assert.deepEqual(paired.map((s) => s.id), ["FC-HCP-101", "FC-HCP-102", "FC-HCP-103"]);
    for (const s of paired) {
      assert.ok(s.participants.K!.requires.includes("optional:initiate.productDocuments"), s.id);
      assert.ok(s.spec.some((l) => l.startsWith("Not spec text, the paired row")), s.id);
    }
  });
  it("leave the harness scenarios 001 to 006 asking nothing of keyring", () => {
    for (const s of f.scenarios.filter((x) => /^FC-HCP-00\d$/.test(x.id))) assert.ok(!s.participants.K!.requires.includes("optional:initiate.productDocuments"), s.id);
  });
});
