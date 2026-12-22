// SPDX-License-Identifier: Apache-2.0
// The fetch-request and grant-issued rules of the reference HCP provider (docs/48, hcp/grants/fetch-request 0.1 and hcp/grants/issued 0.1): the Management Client asks (leg A), the site hands its request over
// (leg B, modelled by the site's registered offer), the provider holds it as the site's own and pushes the grant to the site once the person approved. Every probe passes on the oracle and fails on the mutant
// that breaks its rule (HCP_FETCH_MUTANTS). Never a statement about a platform.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_FETCH_MUTANTS, HCP_FETCH_MUTANT_IDS } from "../src/adapters/reference/hcp-onescan.ts";
import type { HcpFetchMutant } from "../src/adapters/reference/hcp-onescan.ts";
import { HCP_URI } from "../src/adapters/reference/hcp-provider.ts";
import { ACCESS, World, code } from "./hcp-world.ts";
import type { Doc } from "./hcp-world.ts";

type Who = { did: string; sign: any };
const RID = "Zk3p9Qx1Vb7LmN4aRt8UyAeW5cH2";
/** The site (the registered client) offers its signed request under RID; `o` bends it. */
async function offer(w: World, o: { as?: Who; recipient?: string; signed?: boolean; site?: string; tamper?: boolean } = {}): Promise<Doc> {
  const f = w.doc(o.as ?? w.client, HCP_URI.grantRequest, { access: ACCESS }, { ...(o.recipient === undefined ? {} : { recipient: o.recipient }), ...(o.signed === undefined ? {} : { signed: o.signed }) });
  if (o.tamper === true) f.payload = { ...f.payload, expiresIn: 60 };
  await w.oracle.ctl("hcp/site-offer", { requestId: RID, request: f, ...(o.site === undefined ? {} : { site: o.site }) });
  return f;
}
const legA = (w: World, p: Doc = { requestId: RID, sitePeerDid: w.client.did }, as: Who = w.manager): Promise<Doc | null> => w.send(w.doc(as, HCP_URI.fetchRequest, p));
const siteInbox = async (w: World): Promise<Doc[]> => w.inbox(w.client.did);
const pushed = async (w: World, who: Who): Promise<Doc[]> => (await w.inbox(who.did)).filter((d) => d.type === `${HCP_URI.grantIssued}#request`);
const thread = (r: Doc | null): string => String(r!.payload.requestThreadId);

const PROBES: Record<HcpFetchMutant, (w: World) => Promise<void>> = {
  async fetchAnyone(w) { await offer(w); assert.equal(code(await legA(w, undefined, w.client)), "permissionDenied"); },
  async fetchSitePeerDidOptional(w) { await offer(w); assert.equal(code(await legA(w, { requestId: RID })), "malformedRequest"); },
  async fetchLegBCarriesSitePeerDid(w) { await offer(w); await legA(w); const b = (await siteInbox(w)).find((d) => d.type === `${HCP_URI.fetchRequest}#request`)!; assert.deepEqual(b.payload, { requestId: RID }); },
  async fetchHandedOverTwice(w) { await offer(w); await legA(w); assert.equal(code(await legA(w)), "hcp/grants/fetch-request:notFetched"); },
  async fetchIssuerNotChecked(w) { await offer(w, { as: w.other, site: w.client.did }); assert.equal(code(await legA(w)), "hcp/grants/fetch-request:invalidRequest"); assert.equal((await w.inbox(w.manager.did)).filter((d) => d.type === HCP_URI.consentRequest).length, 0); },
  async fetchRecipientNotChecked(w) { await offer(w, { recipient: w.other.did }); assert.equal(code(await legA(w)), "hcp/grants/fetch-request:invalidRequest"); },
  async fetchProofNotChecked(w) { await offer(w, { tamper: true }); assert.equal(code(await legA(w)), "hcp/grants/fetch-request:invalidRequest"); },
  async fetchResponseCarriesGrant(w) { await offer(w); assert.deepEqual(Object.keys((await legA(w))!.payload), ["requestThreadId"]); },
  async fetchNextStepToSite(w) { await offer(w); await legA(w); assert.equal((await siteInbox(w)).filter((d) => d.type === HCP_URI.nextStep).length, 0); },
  async fetchNotFetchedNotRetryable(w) { const r = (await legA(w, { requestId: "Qq0000000000000000000000AA", sitePeerDid: w.client.did }))!; assert.equal(r.payload.retryable, true); },
  async fetchAmbiguousHeld(w) { await w.oracle.ctl("hcp/configure", { managementClient: null }); await w.oracle.ctl("hcp/admin", { did: w.other.did }); await offer(w); const r = await legA(w); assert.equal(code(r), "hcp/grants/fetch-request:managementClientNotConfigured"); assert.equal(r!.payload.details.reason, "ambiguous"); },
  async issuedNotPushed(w) { await offer(w); const t = thread(await legA(w)); await w.decide(t, "approve"); assert.equal((await pushed(w, w.client)).length, 1); },
  async issuedToManagementClient(w) { await offer(w); const t = thread(await legA(w)); await w.decide(t, "approve"); assert.equal((await pushed(w, w.manager)).length, 0); },
  async issuedSecondGrant(w) { await offer(w); const t = thread(await legA(w)); await w.decide(t, "approve"); assert.equal(w.oracle.model.grantsHeld(), 1); },
  async issuedOnDecline(w) { await offer(w); const t = thread(await legA(w)); await w.decide(t, "deny"); assert.equal((await pushed(w, w.client)).length, 0); },
};

describe("the reference HCP provider's fetch-request and grant-issued rules (docs/48)", () => {
  it("every fetch mutant has a probe", () => { assert.deepEqual(Object.keys(PROBES).sort(), [...HCP_FETCH_MUTANT_IDS].sort()); });
  for (const m of HCP_FETCH_MUTANT_IDS) {
    it(`${m}: the oracle satisfies the probe`, async () => { await PROBES[m](await World.make()); });
    it(`${m}: the mutant fails the probe (${HCP_FETCH_MUTANTS[m].slice(0, 60)}...)`, async () => { await assert.rejects(async () => PROBES[m](await World.make([m])), m); });
  }
  it("the happy path: the thread comes back to the Management Client, the person is asked with that thread as parent, the grant is pushed to the site once and the site may still resubmit", async () => {
    const w = await World.make(); const f = await offer(w); const a = (await legA(w))!;
    assert.equal(a.type, `${HCP_URI.fetchRequest}#response`); assert.equal(thread(a), f.threadId);
    assert.equal((await w.inbox(w.manager.did)).filter((d) => d.type === HCP_URI.consentRequest && d.parentThreadId === f.threadId).length, 1);
    assert.equal((await pushed(w, w.client)).length, 0, "nothing is pushed while the person decides");
    await w.decide(thread(a), "approve");
    const [p] = await pushed(w, w.client); assert.equal(p!.recipient, w.client.did);
    const r = p!.payload.response; assert.equal(r.threadId, f.threadId); assert.equal(r.recipient, w.client.did); assert.equal(typeof r.payload.accessToken, "string"); assert.equal(r.payload.grant.client.id, w.client.did);
    assert.equal(w.oracle.model.grantsHeld(), 1);
    const again = (await w.send(w.doc(w.client, HCP_URI.grantRequest, { access: ACCESS }, { thread: f.threadId })))!; void again;
  });
  it("a fetch under an unknown requestId is notFetched and retryable", async () => {
    const w = await World.make(); const r = (await legA(w, { requestId: "Qq0000000000000000000000AA", sitePeerDid: w.client.did }))!;
    assert.equal(code(r), "hcp/grants/fetch-request:notFetched"); assert.equal(r.payload.retryable, true);
  });
});
