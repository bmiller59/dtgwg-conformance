// SPDX-License-Identifier: Apache-2.0
// The grant lifecycle of the reference HCP provider (docs/42): the version ladder (grants/request 0.1 to 0.3, entries/create 0.1 and 0.2), grants/elect, relinquish,
// renew, list and read-own, and the refusals around them. Every probe passes on the oracle and fails on the mutant that breaks its rule (HCP_LIFECYCLE_MUTANT_IDS).
// The probes build their own documents. Never a statement about a platform, never a conformance count.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_LIFECYCLE_MUTANT_IDS, HCP_PROVIDER_MUTANTS, HCP_URI, hcpUri } from "../src/adapters/reference/hcp-provider.ts";
import type { HcpLifecycleMutant } from "../src/adapters/reference/hcp-provider.ts";
import { ACCESS, ENTRY, PURPOSE, World, code, isDenied } from "./hcp-world.ts";
import type { Doc } from "./hcp-world.ts";

const U = {
  req: (v: string) => hcpUri("hcp/grants/request", v), create: (v: string) => hcpUri("hcp/entries/create", v), relinquish: HCP_URI.grantRelinquish, renew: HCP_URI.grantRenew,
  elect: HCP_URI.grantElect, list: HCP_URI.grantList, readOwn: HCP_URI.grantReadOwn,
};
const WRITE = [{ ...ACCESS[0]!, actions: ["read", "write"] }];

/** A persistent request in 0.3, approved by the person and not yet elected: the thread. */
async function persistent(w: World): Promise<{ thread: string; resubmit: () => Promise<Doc | null> }> {
  const d = w.doc(w.client, U.req("0.3"), { access: ACCESS, grantType: "persistent" });
  assert.equal((await w.send(d))!.type, HCP_URI.nextStep);
  await w.decide(d.threadId, "approve");
  return { thread: d.threadId, resubmit: () => w.send(w.doc(w.client, U.req("0.3"), { access: ACCESS, grantType: "persistent" }, { thread: d.threadId })) };
}
const elect = (w: World, thread: string, o: { as?: { did: string; sign: any }; grantType?: string; token?: string } = {}): Promise<Doc | null> =>
  w.send(w.doc(o.as ?? w.manager, U.elect, { requestThreadId: thread, grantType: o.grantType ?? "persistent", ...(o.token === undefined ? {} : { accessToken: o.token }) }));
const relinquish = (w: World, grantId: string, token: string, as = w.client): Promise<Doc | null> => w.send(w.doc(as, U.relinquish, { grantId, accessToken: token }));
const renew = (w: World, grantId: string, as: { did: string; sign: any } = w.client): Promise<Doc | null> => w.send(w.doc(as, U.renew, { grantId }));
const list = (w: World, as: { did: string; sign: any }, o: Doc = {}): Promise<Doc | null> => w.send(w.doc(as, U.list, o));
const readOwn = (w: World, token: string, as = w.client): Promise<Doc | null> => w.send(w.doc(as, U.readOwn, { accessToken: token }));
/** A second grant, to the second registered client. */
async function otherGrant(w: World): Promise<{ token: string; grantId: string }> {
  const d = w.doc(w.other, HCP_URI.grantRequest, { access: ACCESS });
  await w.send(d); await w.decide(d.threadId, "approve");
  const r = (await w.send(w.doc(w.other, HCP_URI.grantRequest, { access: ACCESS }, { thread: d.threadId })))!;
  return { token: r.payload.accessToken, grantId: r.payload.grant.grantId };
}

const PROBES: Record<HcpLifecycleMutant, (w: World) => Promise<void>> = {
  async servesOtherVersion(w) {
    const d = w.doc(w.client, hcpUri("hcp/grants/request", "0.4"), { access: ACCESS });
    assert.equal(code(await w.send(d)), "unsupportedVersion", "a version the provider does not serve");
    assert.equal(w.oracle.model.consentRequestsSent(d.threadId), 0);
  },
  async noManagementClientCheck(w) {
    await w.oracle.ctl("hcp/configure", { managementClient: null });
    const r = (await w.send(w.doc(w.client, U.req("0.3"), { access: ACCESS })))!;
    assert.equal(code(r), "hcp/grants/request:managementClientNotConfigured");
    assert.equal(r.payload.retryable, false); assert.equal(r.payload.details.reason, "none"); assert.equal(typeof r.payload.details.setWith, "string");
    // 0.2 holds the request whatever the Management Client (grants/request 0.3 changes from 0.2)
    assert.equal((await w.send(w.doc(w.client, U.req("0.2"), { access: ACCESS })))!.type, HCP_URI.nextStep);
  },
  async persistentGrantAtApproval(w) {
    const p = await persistent(w);
    assert.equal((await p.resubmit())!.type, HCP_URI.nextStep, "approval does not end a persistent hold");
    assert.equal(w.oracle.model.grantsHeld(), 0, "no grant at approval");
  },
  async createPurposeOptional(w) {
    const { purpose: _p, ...none } = { ...ENTRY("seat"), purpose: PURPOSE };
    assert.equal(code(await w.send(w.doc(w.manager, U.create("0.2"), none))), "malformedRequest", "0.2 requires purpose");
    assert.equal((await w.send(w.doc(w.manager, U.create("0.2"), { ...ENTRY("seat"), purpose: PURPOSE })))!.type, `${U.create("0.2")}#response`);
    assert.equal((await w.send(w.doc(w.manager, U.create("0.1"), ENTRY("seat"))))!.type, `${U.create("0.1")}#response`, "0.1 is still served");
  },
  async createPurposeNotApproved(w) {
    const d = w.doc(w.client, HCP_URI.grantRequest, { access: WRITE }); await w.send(d); await w.decide(d.threadId, "approve");
    const tok = (await w.resubmit(d.threadId, w.client, { access: WRITE }))!.payload.accessToken as string;
    const make = (purpose: string) => w.send(w.doc(w.client, U.create("0.2"), { ...ENTRY("seat"), accessToken: tok, purpose }));
    { const ok = (await make(PURPOSE))!; assert.equal(ok.type, `${U.create("0.2")}#response`, JSON.stringify(ok.payload)); }
    assert.ok(isDenied(await make("https://purposes.example/marketing")), "a purpose the grant does not approve");
  },
  async electAnyone(w) {
    const p = await persistent(w);
    assert.ok(isDenied(await elect(w, p.thread, { as: w.other })), "an election from a sender that is not the Management Client");
    assert.equal((await elect(w, p.thread))!.type, `${U.elect}#response`, "the Management Client's election still succeeds");
  },
  async electRepeatAccepted(w) {
    const p = await persistent(w); const first = (await elect(w, p.thread))!;
    const again = (await elect(w, p.thread))!;
    assert.equal(code(again), "hcp/grants/elect:alreadyElected"); assert.equal(again.payload.details.grantId, first.payload.grantId); assert.equal(again.payload.details.grantType, "persistent");
  },
  async electNotAwaitingSucceeds(w) {
    assert.equal(code(await elect(w, "urn:uuid:00000000-0000-4000-8000-0000000000aa")), "hcp/grants/elect:notAwaiting", "no such request");
    const g = await w.grant();
    assert.equal(code(await elect(w, g.thread)), "hcp/grants/elect:notAwaiting", "a temporary request awaits no election");
  },
  async relinquishAnyGrant(w) {
    const mine = await w.grant(); const theirs = await otherGrant(w);
    assert.ok(isDenied(await relinquish(w, theirs.grantId, mine.token)), "a grant other than the token's");
    assert.equal(code(await w.query(theirs.token, { as: w.other })), `${HCP_URI.entriesQuery}#response`, "the other client's grant is untouched");
  },
  async relinquishKeepsGrant(w) {
    const g = await w.grant();
    assert.equal((await relinquish(w, g.grantId, g.token))!.type, `${U.relinquish}#response`);
    assert.equal(code(await w.query(g.token)), "hcp:invalidToken", "relinquishment is a revocation");
    assert.equal(code(await relinquish(w, g.grantId, g.token)), "hcp:invalidToken", "the token no longer evidences the grant");
  },
  async relinquishSendsNotice(w) {
    const g = await w.grant(); await w.create(); assert.ok(((await w.query(g.token))!.payload.entries as unknown[]).length > 0);
    await relinquish(w, g.grantId, g.token);
    assert.equal((await w.inbox(w.client.did)).filter((d) => d.type === HCP_URI.grantRevoked).length, 0, "no notice goes to the client that relinquished");
  },
  async renewAnyIssuer(w) {
    const g = await w.grant();
    assert.ok(isDenied(await renew(w, g.grantId, w.other)), "another client");
    assert.ok(isDenied(await renew(w, g.grantId, w.manager as any)), "the Management Client");
    assert.equal((await renew(w, g.grantId))!.type, `${U.renew}#response`);
  },
  async renewRevokedIssues(w) {
    const g = await w.grant(); await w.revoke(g.grantId);
    const r = (await renew(w, g.grantId))!;
    assert.equal(code(r), "hcp/grants/renew:grantRevoked"); assert.equal(r.payload.retryable, false);
  },
  async renewOutlastsGrant(w) {
    const g = await w.grant(); const r = (await renew(w, g.grantId))!;
    assert.equal(r.type, `${U.renew}#response`);
    assert.ok(Date.parse(r.payload.tokenExpiresAt) <= Date.parse(g.reply.payload.grant.expiresAt), "the renewed token never outlasts the grant");
    assert.notEqual(r.payload.accessToken, g.token);
    assert.equal(code(await w.query(r.payload.accessToken)), `${HCP_URI.entriesQuery}#response`, "the renewed token works");
  },
  async listAnyCaller(w) {
    await w.grant();
    assert.ok(isDenied(await list(w, w.other)), "a caller that is neither the Management Client nor a token holder");
    assert.equal((await list(w, w.manager as any))!.payload.grants.length, 1);
  },
  async listCrossClient(w) {
    const mine = await w.grant(); await otherGrant(w);
    assert.equal((await list(w, w.manager as any))!.payload.grants.length, 2, "the Management Client lists the person's grants");
    const own = (await list(w, w.client, { accessToken: mine.token }))!.payload.grants as Doc[];
    assert.deepEqual(own.map((x) => x.grantId), [mine.grantId], "a Context Client lists only its own grant");
  },
  async readOwnAnyClient(w) {
    const g = await w.grant();
    assert.ok(isDenied(await readOwn(w, g.token, w.other)), "a token presented by another client");
    const r = (await readOwn(w, g.token))!;
    assert.equal(r.payload.grant.grantId, g.grantId); assert.deepEqual(r.payload.directives, []);
  },
  async contextTokenMayRevoke(w) {
    const g = await w.grant();
    assert.ok(isDenied(await w.send(w.doc(w.client, HCP_URI.grantRevoke, { grantId: g.grantId, accessToken: g.token }))), "a Context Client's token on grants/revoke");
    assert.equal(code(await w.query(g.token)), `${HCP_URI.entriesQuery}#response`, "the grant is untouched");
  },
  async readGrantMayWrite(w) {
    const g = await w.grant();
    assert.ok(isDenied(await w.send(w.doc(w.client, HCP_URI.entriesCreate, { ...ENTRY("seat"), accessToken: g.token }))), "a read-only grant does not let the caller write");
  },
  async repeatRevokeFails(w) {
    const g = await w.grant();
    assert.equal((await w.revoke(g.grantId))!.type, `${HCP_URI.grantRevoke}#response`);
    assert.equal((await w.revoke(g.grantId))!.type, `${HCP_URI.grantRevoke}#response`, "a repeat revocation succeeds with the empty response");
  },
};

describe("the reference HCP provider: the grant lifecycle (docs/42)", () => {
  it("every lifecycle mutant has a probe", () => { assert.deepEqual(Object.keys(PROBES).sort(), [...HCP_LIFECYCLE_MUTANT_IDS].sort()); });
  for (const m of HCP_LIFECYCLE_MUTANT_IDS) {
    it(`${m}: the oracle satisfies the probe`, async () => { await PROBES[m](await World.make()); });
    it(`${m}: the mutant fails the probe (${HCP_PROVIDER_MUTANTS[m].slice(0, 60)}...)`, async () => { await assert.rejects(async () => PROBES[m](await World.make([m])), m); });
  }
  it("a persistent request waits for the election; electing issues the grant, the resubmission carries election persistent", async () => {
    const w = await World.make(); const p = await persistent(w);
    assert.equal((await p.resubmit())!.type, HCP_URI.nextStep);
    const e = (await elect(w, p.thread))!;
    assert.equal(e.payload.grantType, "persistent"); assert.equal(e.payload.expiresAt, null);
    const r = (await p.resubmit())!;
    assert.equal(r.type, `${U.req("0.3")}#response`); assert.equal(r.payload.election, "persistent"); assert.equal(r.payload.grant.grantType, "persistent"); assert.equal(r.payload.grant.grantId, e.payload.grantId);
  });
  it("after electBy the election is closed, the grant is temporary and the resubmission says election none", async () => {
    const w = await World.make(); const p = await persistent(w);
    w.t += 3 * 3_600_000;
    const e = (await elect(w, p.thread))!;
    assert.equal(code(e), "hcp/grants/elect:electionClosed"); assert.equal(typeof e.payload.details.grantId, "string");
    assert.equal((await p.resubmit())!.payload.election, "none");
  });
  it("revoking an expired grant succeeds, the grant stays expired and no notice goes out", async () => {
    const w = await World.make(); const g = await w.grant(); await w.create(); await w.query(g.token);
    w.t += 5 * 3_600_000;
    assert.equal((await w.revoke(g.grantId))!.type, `${HCP_URI.grantRevoke}#response`);
    assert.equal(((await list(w, w.manager as any, { status: "expired" }))!.payload.grants as Doc[]).length, 1);
    assert.equal((await w.inbox(w.client.did)).filter((d) => d.type === HCP_URI.grantRevoked).length, 0);
  });
  it("the Context Client's token refuses a revocation; an election with a Context Client token is permissionDenied", async () => {
    const w = await World.make(); const p = await persistent(w); const g = await w.grant();
    assert.ok(isDenied(await elect(w, p.thread, { as: w.client, token: g.token })));
  });
});
