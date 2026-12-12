// SPDX-License-Identifier: Apache-2.0
// The HCP row (src/adapters/vti-hcp, docs/40): the two harness actors and the FC-HCP scenarios, run against an in-memory stand-in for the host's control routes
// and for the provider (`StubHcp`, test only: it is not an oracle of the HCP specifications, it implements just what the scenarios exercise). It shows that the
// scenarios are playable end to end, that the actors build documents that verify with the suite's own proof code, and that each deliberate defect of the stand-in
// ends the scenario that watches for it `failed`. No host binary is needed; the real row is run by hand (docs/40, section 4).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { join } from "node:path";
import { ROOT } from "./helpers.ts";
import { loadScenarios } from "../src/ceremony/scenario.ts";
import { runScenarios } from "../src/ceremony/runner.ts";
import type { Adapter, Capabilities, ConnectParams, InitiateParams, ObserveQuery, SendParams } from "../src/adapter/contract.ts";
import { ed25519Signer, seedOf } from "../src/crypto/didkey.ts";
import { verifyDocumentProof } from "../src/crypto/proof.ts";
import { HcpActor } from "../src/adapters/vti-hcp/adapter.ts";
import { SEEDS, T, buildDocument, signerFor } from "../src/adapters/vti-hcp/documents.ts";
import { createAdapter } from "../src/adapters/vti-hcp/index.ts";
import { makeAdapter } from "../src/runner/adapters.ts";
import type { Ctl } from "../src/adapters/vti-hcp/host.ts";

const VTA = "did:example:vta";
const AGENT = "did:webvh:test:agent.example";
const MANAGER = ed25519Signer(seedOf(SEEDS.manager)).did;
type Doc = Record<string, any>;

/** The host's control routes and a small provider behind them (hold, consent, grant, query, revoke, notice), with deliberate defects. */
class StubHcp {
  inbox: Record<string, Doc[]> = { client: [], manager: [] };
  readonly sent: Doc[] = [];
  private managementClient: string | null = null;
  private readonly holds = new Map<string, { state: "pending" | "approved" | "declined" | "granted"; consent: string }>();
  private readonly grants = new Map<string, { token: string; revoked: boolean }>();
  /** A fresh provider, as the host's reset gives one. */
  reset(): void { this.inbox.client = []; this.inbox.manager = []; this.holds.clear(); this.grants.clear(); this.managementClient = null; }
  private readonly defects: string[];
  constructor(defects: string[] = []) { this.defects = defects; }

  readonly ctl: Ctl = async (path, body = {}) => {
    const b = body as Doc;
    switch (path) {
      case "hcp/actor": return b.kind === "agent" ? { did: AGENT, verificationMethod: `${AGENT}#key-0`, kind: "agent" } : { did: MANAGER, verificationMethod: ed25519Signer(seedOf(SEEDS.manager)).verificationMethod, kind: "keyring" };
      case "hcp/configure": this.managementClient = b.managementClient ?? null; return { ok: true };
      case "hcp/inbox": return { documents: this.inbox[b.as === AGENT || b.as === "client" ? "client" : "manager"] };
      case "hcp/send": return { reply: this.handle(String(b.as), b.doc as Doc) };
      default: throw new Error(`stub host: no route ${path}`);
    }
  };

  private reply(req: Doc, type: string, payload: unknown): Doc {
    return { id: `urn:uuid:${this.sent.length}-r`, type, issuer: VTA, recipient: req.issuer, issuedAt: "2026-12-11T10:00:00Z", threadId: req.threadId, payload };
  }
  private err(req: Doc, code: string): Doc { return this.reply(req, T.error, { code, message: "refused", retryable: false }); }

  private handle(as: string, doc: Doc): Doc | null {
    this.sent.push(doc);
    const key = doc.issuer === AGENT ? "client" : "manager";
    if (typeof doc.proof?.proofValue !== "string") return this.err(doc, "proofRequired");
    switch (doc.type) {
      case T.grantsRequest: {
        const h = this.holds.get(doc.threadId);
        if (h === undefined) {
          const consent = `urn:uuid:consent-${doc.threadId}`;
          this.holds.set(doc.threadId, { state: "pending", consent });
          this.inbox.manager!.push({ id: consent, type: T.consentRequest, issuer: VTA, recipient: MANAGER, parentThreadId: doc.threadId, threadId: consent, payload: { challenge: "c1", payloadDigest: "d1" } });
          return this.reply(doc, T.nextStep, { continuation: "resubmit", expects: [{ typeUri: T.grantsRequest, hint: { retryAfter: 1 } }] });
        }
        if (h.state === "pending") return this.reply(doc, T.nextStep, { continuation: "resubmit" });
        if (h.state === "declined") return this.err(doc, "permissionDenied");
        h.state = "granted";
        const grantId = `urn:uuid:grant-${doc.threadId}`;
        this.grants.set(grantId, { token: "hcp_at_stub", revoked: false });
        return this.reply(doc, `${T.grantsRequest}#response`, { accessToken: "hcp_at_stub", tokenExpiresAt: "2026-12-11T14:00:00Z", grant: { grantId, status: "active" } });
      }
      case T.consentDecision: {
        const hold = [...this.holds.values()].find((x) => x.consent !== undefined);
        const parent = [...this.holds.entries()].find(([, x]) => x.state === "pending");
        if (this.managementClient === null || doc.issuer !== this.managementClient || hold === undefined || parent === undefined) return this.err(doc, "permissionDenied");
        parent[1].state = doc.payload.decision === "approve" ? "approved" : "declined";
        return this.reply(doc, `${T.consentDecision}#response`, { status: doc.payload.decision === "approve" ? "granted" : "declined" });
      }
      case T.entriesCreate: return doc.issuer === this.managementClient ? this.reply(doc, `${T.entriesCreate}#response`, { entry: { record: { version: 1 } } }) : this.err(doc, "permissionDenied");
      case T.entriesQuery: {
        const g = [...this.grants.values()].find((x) => x.token === doc.payload.accessToken);
        if (g === undefined || (g.revoked && !this.defects.includes("revokedTokenStillWorks"))) return this.err(doc, "hcp:invalidToken");
        return this.reply(doc, `${T.entriesQuery}#response`, { entries: [], minimization: { method: "lexical" } });
      }
      case T.grantsRevoke: {
        const g = this.grants.get(doc.payload.grantId);
        if (doc.issuer !== this.managementClient || g === undefined) return this.err(doc, "permissionDenied");
        g.revoked = true;
        if (!this.defects.includes("noNotice")) this.inbox.client!.push({ id: `urn:uuid:notice-${doc.payload.grantId}`, type: T.grantsRevoked, issuer: VTA, recipient: AGENT, threadId: "urn:uuid:notice-1", payload: { noticeId: "urn:uuid:notice-1", grantId: doc.payload.grantId, revokedAt: "2026-12-11T10:00:00Z" } });
        return this.reply(doc, `${T.grantsRevoke}#response`, {});
      }
      default:
        void key; void as;
        return String(doc.type).endsWith("#response") ? null : this.err(doc, "unsupportedType");
    }
  }
}

/** The provider slot for the scenario runner, in front of the stand-in (the real one is VtiHcpProvider over the host). */
class StubProvider implements Adapter {
  private peers = new Set<string>();
  private readonly stub: StubHcp;
  constructor(stub: StubHcp) { this.stub = stub; }
  async capabilities(): Promise<Capabilities> {
    return { name: "stub-hcp-provider", version: "test", tierMax: 1, bindings: ["https", "tsp", "didcomm-v2"], supportedTypes: [T.grantsRequest, T.entriesQuery, T.entriesCreate, T.grantsRevoke], carriers: [], cryptosuites: [], optional: ["trigger.hcpSetup"], notOffered: {}, window: { maxAgeSeconds: 600, clockSkewSeconds: 60, expiryHorizonSeconds: 1 }, pins: { framework: "0.6.0", error: "0.6", binding: "x" }, ceremonyRoles: [{ ceremony: "FC-HCP", roles: ["provider"] }] } as Capabilities;
  }
  async provision() { return { peer: { vid: VTA, transportAddress: "none", keyCustody: "iut" as const } }; }
  async trust() {} async setClock() {} async advance() {} async snapshot() { return ""; } async diff() { return { changed: false }; } async restart() {}
  async verifyProof() { return { valid: true }; }
  async reset() { this.peers.clear(); this.stub.reset(); }
  async connect(p: ConnectParams) { this.peers.add(p.peer.vid); return { connected: true }; }
  async trigger(action: string, args: Record<string, unknown> = {}) { if (action === "hcp.configure") await this.stub.ctl("hcp/configure", args); return { documents: [] }; }
  async observe(q: ObserveQuery): Promise<never> { throw new Error(`observe ${q.query}`); }
  async send(p: SendParams) {
    assert.ok(p.from.kind === "actor" && this.peers.has(p.from.vid), "documents come from a connected actor");
    const r = (await this.stub.ctl("hcp/send", { as: p.from.vid, doc: JSON.parse(p.bytes) })).reply;
    return { replies: r === null || r === undefined ? [] : [JSON.stringify(r)], transport: { kind: "document" as const }, quiescentAfterMs: 0 };
  }
}

const files = loadScenarios(join(ROOT, "vectors", "ceremony-scenarios")).files.map((f) => f.file).filter((f) => f.group === "FC-HCP");
const play = async (defects: string[] = [], only?: string[]) => {
  const stub = new StubHcp(defects);
  const make = async (slot: string): Promise<Adapter> => (slot === "P" ? new StubProvider(stub) : new HcpActor(slot === "C" ? "client" : "manager", stub.ctl, "test", 0, 1));
  const run = await runScenarios(files, { make, specs: { P: "stub", C: "stub-client", K: "stub-manager" }, today: "2026-12-11", ...(only === undefined ? {} : { only }) });
  return { stub, run };
};

describe("the HCP row: the FC-HCP scenarios against a stand-in host and provider", () => {
  it("there are six harness scenarios and three paired keyring ones (docs/41 section 5), each with the provider, the Context Client and the Management Client", () => {
    assert.deepEqual(files[0]!.scenarios.map((s) => s.id), ["FC-HCP-001", "FC-HCP-002", "FC-HCP-003", "FC-HCP-004", "FC-HCP-005", "FC-HCP-006", "FC-HCP-101", "FC-HCP-102", "FC-HCP-103"]);
    for (const s of files[0]!.scenarios) assert.deepEqual(Object.keys(s.participants), ["P", "C", "K"]);
  });
  it("every scenario ends as specified against the stand-in: completed, or refused where the scenario names the refusal", async () => {
    const { run } = await play();
    assert.deepEqual(run.results.map((r) => `${r.id} ${r.status}${r.reason === "" ? "" : ` ${r.reason}`}`), [
      "FC-HCP-001 completed", "FC-HCP-002 completed", "FC-HCP-003 completed", "FC-HCP-004 ended-as-specified", "FC-HCP-005 completed", "FC-HCP-006 ended-as-specified",
      // the paired scenarios need a Management Client whose documents are built by the product (`initiate.productDocuments`) and a provider that lists grants/list:
      // the stand-in offers neither, so they are skipped, never completed (docs/41 section 5)
      "FC-HCP-101 skipped P (stub-hcp-provider) does not offer https://trusttasks.org/spec/hcp/grants/list/0.1",
      "FC-HCP-102 skipped P (stub-hcp-provider) does not offer https://trusttasks.org/spec/hcp/grants/list/0.1",
      "FC-HCP-103 skipped P (stub-hcp-provider) does not offer https://trusttasks.org/spec/hcp/grants/list/0.1",
    ]);
    for (const r of run.results) assert.equal(r.countedAsConformance, false);
  });
  it("the documents the actors send carry a proof that verifies, are signed for the purpose the task needs and address the provider", async () => {
    const { stub } = await play([], ["FC-HCP-001"]);
    const kinds = stub.sent.map((d) => `${String(d.type).split("/").slice(-3).join("/")}:${d.proof.proofPurpose}`);
    assert.deepEqual(kinds, ["grants/request/0.1:authentication", "task-consent/decision/0.2:assertionMethod", "grants/request/0.1:authentication"]);
    for (const d of stub.sent) {
      assert.equal(d.recipient, VTA);
      const signer = d.issuer === AGENT ? signerFor(SEEDS.client, AGENT, `${AGENT}#key-0`) : ed25519Signer(seedOf(SEEDS.manager));
      assert.equal(d.proof.verificationMethod, signer.verificationMethod);
      const verdict = verifyDocumentProof(d, { nowMs: Date.now(), resolve: (vm) => (vm === signer.verificationMethod ? { publicKey: signer.publicKey, purposes: ["authentication", "assertionMethod"] } : null) });
      assert.equal(verdict.valid, true, verdict.detail);
    }
    assert.equal(stub.sent[1]!.threadId === stub.sent[0]!.threadId, false, "the decision is its own thread; it names the held thread through the consent request");
    assert.equal(stub.sent[2]!.threadId, stub.sent[0]!.threadId, "the resubmission keeps the held request's thread and has a fresh id");
    assert.notEqual(stub.sent[2]!.id, stub.sent[0]!.id);
  });
  it("a provider that keeps honouring a revoked token ends FC-HCP-004 failed", async () => {
    const { run } = await play(["revokedTokenStillWorks"], ["FC-HCP-004"]);
    assert.equal(run.results[0]!.status, "failed");
  });
  it("a provider that sends no revocation notice ends FC-HCP-005 failed", async () => {
    const { run } = await play(["noNotice"], ["FC-HCP-005"]);
    assert.equal(run.results[0]!.status, "failed");
  });
  it("the actors' identities are the host's: a did:key signer for the manager, the key-0 method for the agent", () => {
    assert.equal(signerFor(SEEDS.manager, MANAGER, "x").did, MANAGER);
    assert.equal(signerFor(SEEDS.client, AGENT, `${AGENT}#key-0`).verificationMethod, `${AGENT}#key-0`);
    const d = buildDocument(signerFor(SEEDS.client, AGENT, `${AGENT}#key-0`), { type: T.entriesQuery, recipient: VTA, payload: {} });
    assert.equal(d.threadId, d.id);
  });
});

describe("the HCP row: adapter specs and options", () => {
  it("module specs pass their options to createAdapter", async () => {
    assert.equal(typeof createAdapter, "function");
    await assert.rejects(() => makeAdapter("module:src/adapters/vti-hcp/index.ts?role=C"), /VTI_INPROCESS_BIN/);
  });
});
