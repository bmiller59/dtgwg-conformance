// SPDX-License-Identifier: Apache-2.0
// The reference HCP provider (src/adapters/reference/hcp-provider.ts, docs/40): the FC-HCP scenarios end as specified against it, every rule it implements is probed
// directly, and every deliberate mutant is caught: by a probe here, and where a ceremony step watches for the rule, by the scenario named in HCP_CEREMONY_WATCH.
// The probes build their own documents (they do not use the VTI adapter's builders), so the oracle and the VTI row cannot agree by construction. Never a statement
// about a platform, never a conformance count.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ed25519Signer, ed25519SignerAs, seedOf } from "../src/crypto/didkey.ts";
import { signDocument } from "../src/crypto/proof.ts";
import { hcpTaskFor } from "../src/hcp/catalog.ts";
import { payloadErrors } from "../src/hcp/validate.ts";
import { HcpOracle } from "../src/adapters/reference/hcp-reference.ts";
import { FIXED_DENIED_MESSAGE, HCP_CEREMONY_WATCH, HCP_PROVIDER_MUTANTS, HCP_PROVIDER_MUTANT_IDS, HCP_URI } from "../src/adapters/reference/hcp-provider.ts";
import type { HcpProviderMutant } from "../src/adapters/reference/hcp-provider.ts";
import { ROOT } from "./helpers.ts";
import { playOracle } from "./hcp-play.ts";

type Doc = Record<string, any>;
const PURPOSE = "https://purposes.example/travel-booking";
const ACCESS = [{ type: "https://hcp.example/spec/authorization/context-access", actions: ["read"], categories: ["preferences"], purposes: [{ code: PURPOSE, description: "Book travel" }] }];
const ENTRY = (value: string) => ({
  schema: "https://hcp.example/spec/entry/2.0", subject: { id: "urn:uuid:5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6a80" }, content: { profile: "https://hcp.example/spec/content/text", value },
  assertion: { declarationType: "person-declared" }, classification: { categories: ["preferences"] }, record: { provenance: { source: "person-input" } },
});
const HOUR = 3_600_000;

/** An oracle with three registered actors of the test's own (a Context Client, the Management Client, and a second registered client) and a clock the test moves. */
class World {
  t = Date.parse("2026-12-12T10:00:00Z");
  readonly oracle: HcpOracle;
  client!: { did: string; sign: ReturnType<typeof ed25519SignerAs> };
  other!: { did: string; sign: ReturnType<typeof ed25519SignerAs> };
  manager!: { did: string; sign: ReturnType<typeof ed25519Signer> };
  private n = 0;
  constructor(mutants: string[] = [], holdLifetimeMs?: number) { this.oracle = new HcpOracle({ mutants, now: () => this.t, ...(holdLifetimeMs === undefined ? {} : { holdLifetimeMs }) }); }
  static async make(mutants: string[] = [], holdLifetimeMs?: number): Promise<World> {
    const w = new World(mutants, holdLifetimeMs);
    const agent = async (name: string, seed: number) => { const r = await w.oracle.ctl("hcp/actor", { name, kind: "agent", seed }); return { did: String(r.did), sign: ed25519SignerAs(seedOf(seed), String(r.did), "key-0") }; };
    w.client = await agent("probe-client", 0x31);
    w.other = await agent("probe-other", 0x33);
    const m = await w.oracle.ctl("hcp/actor", { name: "probe-manager", kind: "keyring", seed: 0x32 });
    w.manager = { did: String(m.did), sign: ed25519Signer(seedOf(0x32)) };
    await w.oracle.ctl("hcp/configure", { managementClient: w.manager.did });
    return w;
  }
  doc(as: { did: string; sign: any }, type: string, payload: unknown, o: { thread?: string; parent?: string; signed?: boolean; recipient?: string; purpose?: "authentication" | "assertionMethod" } = {}): Doc {
    const id = `urn:uuid:00000000-0000-4000-8000-${String(++this.n).padStart(12, "0")}`;
    const body = { id, type, issuer: as.did, recipient: o.recipient ?? this.oracle.did, issuedAt: new Date(this.t).toISOString().replace(".000Z", "Z"), threadId: o.thread ?? id, ...(o.parent === undefined ? {} : { parentThreadId: o.parent }), payload };
    return o.signed === false ? body : (signDocument(body, as.sign, { created: this.t, purpose: o.purpose ?? "authentication" }) as Doc);
  }
  async send(d: Doc): Promise<Doc | null> { return ((await this.oracle.ctl("hcp/send", { doc: d })).reply as Doc | null); }
  async inbox(as: string): Promise<Doc[]> { return (await this.oracle.ctl("hcp/inbox", { as })).documents as Doc[]; }
  /** A grant request on a new thread; resolves with the thread. */
  async request(as = this.client, payload: Doc = { access: ACCESS }): Promise<{ thread: string; reply: Doc }> {
    const d = this.doc(as, HCP_URI.grantRequest, payload);
    return { thread: d.threadId, reply: (await this.send(d))! };
  }
  resubmit(thread: string, as = this.client, payload: Doc = { access: ACCESS }): Promise<Doc | null> { return this.send(this.doc(as, HCP_URI.grantRequest, payload, { thread })); }
  /** The person's decision for a held thread, read from the consent request the provider sent. */
  async decide(thread: string, decision: "approve" | "deny", as: { did: string; sign: any } = this.manager): Promise<Doc | null> {
    const req = (await this.inbox(this.manager.did)).find((d) => d.type === HCP_URI.consentRequest && d.parentThreadId === thread)!;
    return this.send(this.doc(as, HCP_URI.consentDecision, { challenge: req.payload.challenge, payloadDigest: req.payload.payloadDigest, decision }, { purpose: "assertionMethod" }));
  }
  /** Request, approve, collect: the grant response. */
  async grant(): Promise<{ thread: string; token: string; grantId: string; reply: Doc }> {
    const { thread } = await this.request();
    await this.decide(thread, "approve");
    const reply = (await this.resubmit(thread))!;
    return { thread, token: reply.payload.accessToken, grantId: reply.payload.grant.grantId, reply };
  }
  query(token: string, o: { as?: { did: string; sign: any }; purpose?: string; categories?: string[]; query?: string; maxEntries?: number } = {}): Promise<Doc | null> {
    return this.send(this.doc(o.as ?? this.client, HCP_URI.entriesQuery, { accessToken: token, purpose: o.purpose ?? PURPOSE, query: o.query ?? "seat", ...(o.categories === undefined ? {} : { categories: o.categories }), ...(o.maxEntries === undefined ? {} : { maxEntries: o.maxEntries }) }));
  }
  create(as: { did: string; sign: any } = this.manager, value = "Prefers a window seat"): Promise<Doc | null> { return this.send(this.doc(as, HCP_URI.entriesCreate, ENTRY(value))); }
  revoke(grantId: string, as: { did: string; sign: any } = this.manager): Promise<Doc | null> { return this.send(this.doc(as, HCP_URI.grantRevoke, { grantId })); }
}
const code = (d: Doc | null): string => (d !== null && d.type === HCP_URI.error ? String(d.payload.code) : String(d?.type));
const isDenied = (d: Doc | null): boolean => code(d) === "permissionDenied";

/** Each probe asserts the behaviour the specification states for one rule; it passes on the oracle and throws on the mutant that breaks the rule. */
const PROBES: Record<HcpProviderMutant, (w: World) => Promise<void>> = {
  async grantWithoutHold(w) { const r = await w.request(); assert.equal(r.reply.type, HCP_URI.nextStep, "a new request is held"); assert.equal(w.oracle.model.grantsHeld(), 0); },
  async holdAsError(w) { const r = await w.request(); assert.equal(r.reply.type, HCP_URI.nextStep); const again = await w.resubmit(r.thread); assert.equal(again!.type, HCP_URI.nextStep, "a further next step while the person has not decided"); },
  async reAskPerson(w) { const r = await w.request(); await w.resubmit(r.thread); await w.resubmit(r.thread); assert.equal(w.oracle.model.consentRequestsSent(r.thread), 1, "one request to the person per held thread"); },
  async resubmitDifferentAccepted(w) {
    const r = await w.request(); const other = { access: [{ ...ACCESS[0]!, categories: ["travel_preferences"] }] };
    assert.equal(code(await w.resubmit(r.thread, w.client, other)), "malformedRequest");
    await w.decide(r.thread, "approve"); assert.equal((await w.resubmit(r.thread))!.type, `${HCP_URI.grantRequest}#response`, "the held request is unaffected");
  },
  async anyIssuerCollects(w) { const r = await w.request(); await w.decide(r.thread, "approve"); assert.ok(isDenied(await w.resubmit(r.thread, w.other)), "another issuer cannot collect"); assert.equal((await w.resubmit(r.thread))!.type, `${HCP_URI.grantRequest}#response`, "the held request is unaffected"); },
  async decisionFromAnyone(w) { const r = await w.request(); assert.ok(isDenied(await w.decide(r.thread, "approve", w.other as any)), "a decision from a sender that is not the Management Client"); assert.equal((await w.resubmit(r.thread))!.type, HCP_URI.nextStep); },
  async declinedStillGrants(w) { const r = await w.request(); await w.decide(r.thread, "deny"); const a = await w.resubmit(r.thread); assert.ok(isDenied(a)); assert.equal(w.oracle.model.grantsHeld(), 0); },
  async declineAsNextStep(w) { const r = await w.request(); await w.decide(r.thread, "deny"); assert.ok(isDenied(await w.resubmit(r.thread))); assert.ok(isDenied(await w.resubmit(r.thread)), "an ended thread is not reopened"); },
  async holdNeverExpires(w) { const r = await w.request(); w.t += 11 * 60_000; assert.ok(isDenied(await w.resubmit(r.thread)), "the hold's lifetime passed"); },
  async secondGrantOnResubmit(w) { const g = await w.grant(); const again = (await w.resubmit(g.thread))!; assert.equal(again.payload.grant.grantId, g.grantId); assert.notEqual(again.payload.accessToken, g.token, "a newly issued token"); assert.equal(w.oracle.model.grantsHeld(), 1); assert.equal(code(await w.query(g.token)), `${HCP_URI.entriesQuery}#response`, "the earlier token stays valid"); },
  async resubmitAfterRevokeIssuesToken(w) { const g = await w.grant(); await w.revoke(g.grantId); const a = await w.resubmit(g.thread); assert.ok(isDenied(a)); assert.equal(a!.payload.accessToken, undefined); },
  async noPostApprovalWindow(w) { const g = await w.grant(); w.t += HOUR + 1000; assert.ok(isDenied(await w.resubmit(g.thread)), "after the hour"); },
  async unknownTokenAccepted(w) { await w.grant(); await w.create(); assert.equal(code(await w.query("hcp_at_never_issued")), "hcp:invalidToken"); },
  async revokedTokenStillWorks(w) { const g = await w.grant(); assert.equal((await w.revoke(g.grantId))!.type, `${HCP_URI.grantRevoke}#response`); const q = await w.query(g.token); assert.equal(code(q), "hcp:invalidToken"); assert.equal(q!.payload.retryable, false); },
  async tokenNotBound(w) { const g = await w.grant(); assert.ok(isDenied(await w.query(g.token, { as: w.other })), "a token issued to another client"); },
  async scopeNotEnforced(w) {
    const g = await w.grant(); await w.create();
    assert.ok(isDenied(await w.query(g.token, { purpose: "https://purposes.example/marketing" })), "a purpose the grant does not cover");
    assert.ok(isDenied(await w.query(g.token, { categories: ["health_context"] })), "a category the grant does not cover");
  },
  async noProofRequired(w) { const d = w.doc(w.client, HCP_URI.grantRequest, { access: ACCESS }, { signed: false }); assert.equal(code(await w.send(d)), "proofRequired"); assert.equal(w.oracle.model.consentRequestsSent(d.threadId), 0); },
  async anyoneMayCreate(w) { assert.ok(isDenied(await w.create(w.other as any)), "a sender that is not the enrolled Management Client"); },
  async anyoneMayRevoke(w) { const g = await w.grant(); assert.ok(isDenied(await w.revoke(g.grantId, w.other as any))); assert.equal(code(await w.query(g.token)), `${HCP_URI.entriesQuery}#response`, "the grant is untouched"); },
  async revokeUnknownSucceeds(w) { assert.ok(isDenied(await w.revoke("urn:uuid:00000000-0000-4000-8000-0000000000ff")), "an unknown grantId"); },
  async noNotice(w) { const g = await w.grant(); await w.create(); assert.ok(((await w.query(g.token))!.payload.entries as unknown[]).length > 0); await w.revoke(g.grantId); const n = (await w.inbox(w.client.did)).filter((d) => d.type === HCP_URI.grantRevoked); assert.equal(n.length, 1); assert.equal(n[0]!.payload.grantId, g.grantId); assert.equal(n[0]!.recipient, w.client.did); },
  async noticeWithoutDisclosure(w) { const g = await w.grant(); await w.revoke(g.grantId); assert.equal((await w.inbox(w.client.did)).filter((d) => d.type === HCP_URI.grantRevoked).length, 0, "no entry was disclosed, so no notice is owed"); },
  async noticeOnRepeat(w) { const g = await w.grant(); await w.create(); await w.query(g.token); await w.revoke(g.grantId); const again = await w.revoke(g.grantId); assert.equal(again!.type, `${HCP_URI.grantRevoke}#response`, "an already-revoked grant succeeds"); assert.equal((await w.inbox(w.client.did)).filter((d) => d.type === HCP_URI.grantRevoked).length, 1, "no second notice"); },
  async permissionMessageVaries(w) {
    const g = await w.grant(); const decl = await w.request(); await w.decide(decl.thread, "deny"); const held = await w.request();
    const refusals = [
      await w.revoke("urn:uuid:00000000-0000-4000-8000-0000000000ff"), await w.revoke(g.grantId, w.other as any), await w.create(w.other as any), await w.resubmit(decl.thread),
      await w.resubmit(held.thread, w.other), await w.query(g.token, { as: w.other }), await w.query(g.token, { purpose: "https://purposes.example/marketing" }),
    ];
    for (const r of refusals) { assert.ok(isDenied(r), code(r)); assert.equal(r!.payload.message, FIXED_DENIED_MESSAGE); }
  },
};

describe("the reference HCP provider: the FC-HCP scenarios", () => {
  it("every scenario ends as specified against the oracle, never a conformance count", async () => {
    const { run } = await playOracle();
    assert.deepEqual(run.results.map((r) => `${r.id} ${r.status}`), ["FC-HCP-001 completed", "FC-HCP-002 completed", "FC-HCP-003 completed", "FC-HCP-004 ended-as-specified", "FC-HCP-005 completed", "FC-HCP-006 ended-as-specified",
      // the paired scenarios need a Management Client built from the product: the oracle run has none, so they are skipped, never completed (docs/41 section 5)
      "FC-HCP-101 skipped", "FC-HCP-102 skipped", "FC-HCP-103 skipped"]);
    for (const r of run.results) assert.equal(r.countedAsConformance, false);
  });
  for (const [id, mutants] of Object.entries(HCP_CEREMONY_WATCH)) for (const m of mutants) {
    it(`${m} ends ${id} failed`, async () => {
      const { run } = await playOracle([m], [id]);
      assert.equal(run.results[0]!.status, "failed", `${m} should end ${id} failed, got ${run.results[0]!.status}`);
    });
  }
  it("every ceremony mutant of the watch table is a mutant of the model", () => {
    for (const ms of Object.values(HCP_CEREMONY_WATCH)) for (const m of ms) assert.ok(m in HCP_PROVIDER_MUTANTS, m);
    assert.deepEqual(Object.keys(HCP_CEREMONY_WATCH), ["FC-HCP-001", "FC-HCP-002", "FC-HCP-003", "FC-HCP-004", "FC-HCP-005", "FC-HCP-006"]);
  });
  it("the generated scenario file names the mutants each scenario catches", () => {
    const file = JSON.parse(readFileSync(join(ROOT, "vectors", "ceremony-scenarios", "fc-hcp.json"), "utf8")) as { scenarios: { id: string; spec: string[] }[] };
    for (const s of file.scenarios.filter((x) => x.id in HCP_CEREMONY_WATCH)) {
      const line = s.spec.find((x) => x.startsWith("Oracle mutants"));
      assert.ok(line !== undefined, `${s.id} names its mutants`);
      for (const m of HCP_CEREMONY_WATCH[s.id]!) assert.ok(line.includes(m), `${s.id}: ${m}`);
    }
  });
});

describe("the reference HCP provider: every rule is probed, and every mutant is caught", () => {
  it("every mutant has a probe", () => { assert.deepEqual(Object.keys(PROBES).sort(), [...HCP_PROVIDER_MUTANT_IDS].sort()); });
  for (const m of HCP_PROVIDER_MUTANT_IDS) {
    it(`${m}: the oracle satisfies the probe`, async () => { await PROBES[m](await World.make([], m === "holdNeverExpires" ? 600_000 : undefined)); });
    it(`${m}: the mutant fails the probe (${HCP_PROVIDER_MUTANTS[m].slice(0, 60)}...)`, async () => {
      await assert.rejects(async () => PROBES[m](await World.make([m])), m);
    });
  }
});

describe("the reference HCP provider: rules without a mutant of their own", () => {
  it("a document addressed to another recipient is wrongRecipient; a tampered proof is proofInvalid; an unknown task is unsupportedType", async () => {
    const w = await World.make();
    assert.equal(code(await w.send(w.doc(w.client, HCP_URI.grantRequest, { access: ACCESS }, { recipient: "did:example:somebody-else" }))), "wrongRecipient");
    const d = w.doc(w.client, HCP_URI.grantRequest, { access: ACCESS }); d.payload.expiresIn = 99;
    assert.equal(code(await w.send(d)), "proofInvalid");
    assert.equal(code(await w.send(w.doc(w.client, "https://trusttasks.org/spec/hcp/nothing/0.1", {}))), "unsupportedType");
  });
  it("a request from an issuer that is not a registered client, or whose payload fails the schema, is refused (permissionDenied, malformedRequest)", async () => {
    const w = await World.make();
    const stranger = { did: ed25519Signer(seedOf(0x77)).did, sign: ed25519Signer(seedOf(0x77)) };
    await w.oracle.ctl("hcp/actor", { name: "stranger", kind: "keyring", seed: 0x77 });
    assert.ok(isDenied((await w.request(stranger as any)).reply));
    assert.equal(code((await w.request(w.client, { access: [] })).reply), "malformedRequest");
  });
  it("the grant's response is the grant as approved with a token that ends with it; the query discloses entries withholding id, subject and record", async () => {
    const w = await World.make();
    const g = await w.grant(); const p = g.reply.payload;
    assert.equal(p.grant.status, "active"); assert.equal(p.grant.client.id, w.client.did); assert.equal(p.tokenExpiresAt, p.grant.expiresAt);
    assert.equal(g.reply.recipient, w.client.did);
    await w.create(); await w.create(w.manager, "Likes an aisle seat");
    const q = (await w.query(g.token, { maxEntries: 1 }))!;
    assert.equal(q.payload.entries.length, 1, "maxEntries is a ceiling");
    assert.equal(q.payload.directives.length, 0); assert.equal(q.payload.minimization.method, "lexical");
    for (const k of ["id", "subject", "record"]) assert.equal(q.payload.entries[0][k], undefined, `a disclosure withholds ${k}`);
    const none = (await w.query(g.token, { query: "zzzz" }))!;
    assert.deepEqual(none.payload.entries, [], "an empty result is a successful answer");
  });
  it("the Management Client's create with a token is judged under the grant: a read grant cannot write", async () => {
    const w = await World.make(); const g = await w.grant();
    const d = w.doc(w.client, HCP_URI.entriesCreate, { ...ENTRY("x"), accessToken: g.token });
    assert.ok(isDenied(await w.send(d)));
    const bad = w.doc(w.manager, HCP_URI.entriesCreate, { ...ENTRY("x"), schema: "https://hcp.example/spec/entry/1.0" });
    assert.equal(code(await w.send(bad)), "malformedRequest");
  });
  it("a Context Client token on a revocation is permissionDenied whichever grant it names", async () => {
    const w = await World.make(); const g = await w.grant();
    assert.ok(isDenied(await w.send(w.doc(w.client, HCP_URI.grantRevoke, { grantId: g.grantId, accessToken: g.token }))));
    assert.equal(code(await w.query(g.token)), `${HCP_URI.entriesQuery}#response`);
  });
  it("the notice is acknowledged by the client it went to, and an acknowledgement is not answered", async () => {
    const w = await World.make(); const g = await w.grant(); await w.create(); await w.query(g.token); await w.revoke(g.grantId);
    const n = (await w.inbox(w.client.did)).find((d) => d.type === HCP_URI.grantRevoked)!;
    assert.equal(await w.send(w.doc(w.other, `${HCP_URI.grantRevoked}#response`, {}, { thread: n.threadId })), null);
    assert.equal(w.oracle.model.noticeAcknowledged(n.threadId), false, "an acknowledgement from another party does not count");
    assert.equal(await w.send(w.doc(w.client, `${HCP_URI.grantRevoked}#response`, {}, { thread: n.threadId })), null);
    assert.equal(w.oracle.model.noticeAcknowledged(n.threadId), true);
  });
  it("the oracle's answers satisfy the pinned payload schemas of their tasks", async () => {
    const w = await World.make(); const g = await w.grant(); await w.create();
    const q = (await w.query(g.token))!; await w.revoke(g.grantId);
    const rev = (await w.inbox(w.client.did)).find((d) => d.type === HCP_URI.grantRevoked)!;
    const check = (uri: string, role: "request" | "response", payload: unknown) => assert.deepEqual(payloadErrors(hcpTaskFor(uri)!, role, payload), [], `${uri} ${role}`);
    check(HCP_URI.grantRequest, "response", g.reply.payload);
    check(HCP_URI.entriesQuery, "response", q.payload);
    check(HCP_URI.grantRevoke, "response", {});
    check(HCP_URI.grantRevoked, "request", rev.payload);
  });
  it("two provider states give the same denial: a decline and an unknown grant are indistinguishable by their message", async () => {
    const w = await World.make();
    const decl = await w.request(); await w.decide(decl.thread, "deny");
    const a = await w.resubmit(decl.thread), b = await w.revoke("urn:uuid:00000000-0000-4000-8000-0000000000ff");
    assert.equal(a!.payload.message, b!.payload.message);
    assert.equal(a!.payload.message, FIXED_DENIED_MESSAGE);
  });
});

describe("the reference HCP provider: independence from the VTI adapter", () => {
  it("the model and the adapter wrapper import nothing from the VTI adapters", () => {
    for (const f of ["hcp-provider.ts", "hcp-reference.ts"]) {
      const src = readFileSync(join(ROOT, "src", "adapters", "reference", f), "utf8");
      const imports = [...src.matchAll(/^import .* from "([^"]+)"/gm)].map((m) => m[1]!);
      for (const i of imports) assert.ok(!/vti/.test(i), `${f} imports ${i}`);
    }
  });
});
