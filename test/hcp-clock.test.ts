// SPDX-License-Identifier: Apache-2.0
// The rules that need a moving clock in the reference HCP provider (docs/47): a hold and a post-approval window, electBy and the election, a grant's expiry (its token, its status, its
// renewal and its revocation), the retries and the abandonment of a revocation notice, the validity of an audit cursor and the life of a transfer. Every probe passes on the oracle and fails on
// the mutant that breaks its rule (HCP_CLOCK_MUTANT_IDS). The clock is the oracle's test clock (`advanceClock`), the same one the ceremony runner moves. Never a statement about a platform.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_CLOCK_MUTANTS, HCP_CLOCK_MUTANT_IDS, HCP_PROVIDER_MUTANTS, HCP_URI, hcpUri } from "../src/adapters/reference/hcp-provider.ts";
import type { HcpProviderMutant } from "../src/adapters/reference/hcp-provider.ts";
import { ACCESS, World, code } from "./hcp-world.ts";
import type { Doc } from "./hcp-world.ts";

const MIN = 60_000, HOUR = 3_600_000;
const REQ3 = hcpUri("hcp/grants/request", "0.3");
async function persistent(w: World): Promise<{ thread: string; resubmit: () => Promise<Doc | null>; electBy: string }> {
  const d = w.doc(w.client, REQ3, { access: ACCESS, grantType: "persistent" });
  const first = (await w.send(d))!;
  assert.equal(first.type, HCP_URI.nextStep);
  await w.decide(d.threadId, "approve");
  return { thread: d.threadId, electBy: first.payload.expects[0].hint.electBy, resubmit: () => w.send(w.doc(w.client, REQ3, { access: ACCESS, grantType: "persistent" }, { thread: d.threadId })) };
}
const elect = (w: World, thread: string): Promise<Doc | null> => w.send(w.doc(w.manager, HCP_URI.grantElect, { requestThreadId: thread, grantType: "persistent" }));
const list = (w: World, status: string): Promise<Doc | null> => w.send(w.doc(w.manager, HCP_URI.grantList, { status }));
const notices = async (w: World): Promise<Doc[]> => (await w.inbox(w.client.did)).filter((d: Doc) => d.type === HCP_URI.grantRevoked);
/** A grant the client holds entries under, revoked: a notice is owed. */
async function revoked(w: World): Promise<{ grantId: string; thread: string }> {
  const g = await w.grant(); await w.create(); await w.query(g.token); await w.revoke(g.grantId);
  return { grantId: g.grantId, thread: String((await notices(w))[0]!.threadId) };
}
const auditEvents = async (w: World, eventType: string): Promise<Doc[]> => ((await w.send(w.doc(w.manager, hcpUri("hcp/audit/read", "0.1"), { eventType, limit: 1000 })))!.payload.events as Doc[]);

const PROBES: Record<keyof typeof HCP_CLOCK_MUTANTS, (w: World) => Promise<void>> = {
  async postApprovalWindowShort(w) {
    const g = await w.grant(); w.oracle.advanceClock(30 * MIN);
    const r = (await w.resubmit(g.thread))!; assert.equal(r.payload.grant.grantId, g.grantId); assert.notEqual(r.payload.accessToken, g.token);
  },
  async electByHoldsForever(w) { const p = await persistent(w); w.oracle.advanceClock(3 * HOUR); assert.equal((await p.resubmit())!.payload.election, "none"); },
  async electAfterClosedSucceeds(w) {
    const p = await persistent(w); w.oracle.advanceClock(3 * HOUR); const e = (await elect(w, p.thread))!; assert.equal(code(e), "hcp/grants/elect:electionClosed"); assert.equal(typeof e.payload.details.grantId, "string");
    // the grant was already issued temporary by a resubmission after electBy: the election is still electionClosed, and names that grant
    const q = await persistent(w); w.oracle.advanceClock(3 * HOUR); const r = (await q.resubmit())!; const e2 = (await elect(w, q.thread))!;
    assert.equal(code(e2), "hcp/grants/elect:electionClosed"); assert.equal(e2.payload.details.grantId, r.payload.grant.grantId);
  },
  async electClosesEarly(w) { const p = await persistent(w); w.oracle.setClockTo(Date.parse(p.electBy) - MIN); assert.equal((await elect(w, p.thread))!.payload.grantType, "persistent"); },
  async renewExpiredIssues(w) { const g = await w.grant(); w.oracle.advanceClock(5 * HOUR); assert.equal(code(await w.send(w.doc(w.client, HCP_URI.grantRenew, { grantId: g.grantId }))), "hcp/grants/renew:grantExpired"); },
  async expiredTokenAccepted(w) { const g = await w.grant(); w.oracle.advanceClock(5 * HOUR); assert.equal(code(await w.query(g.token)), "hcp:invalidToken"); },
  async expiredStatusActive(w) { await w.grant(); w.oracle.advanceClock(5 * HOUR); assert.equal(((await list(w, "expired"))!.payload.grants as Doc[]).length, 1); },
  async revokeExpiredFails(w) { const g = await w.grant(); w.oracle.advanceClock(5 * HOUR); assert.equal((await w.revoke(g.grantId))!.type, `${HCP_URI.grantRevoke}#response`); },
  async revokeExpiredRevokes(w) {
    const g = await w.grant(); await w.create(); await w.query(g.token); w.oracle.advanceClock(5 * HOUR); await w.revoke(g.grantId);
    assert.equal(((await list(w, "expired"))!.payload.grants as Doc[]).length, 1); assert.equal((await auditEvents(w, "grant.revoked")).length, 0); assert.equal((await notices(w)).length, 0);
  },
  async noticeNotRetried(w) { await revoked(w); w.oracle.advanceClock(90 * MIN); assert.ok((await notices(w)).length >= 5); },
  async noticeRetriesTooFew(w) { await revoked(w); w.oracle.advanceClock(90 * MIN); assert.ok((await notices(w)).length >= 5); },
  async noticeRetriedAfterAck(w) {
    const n = await revoked(w);
    await w.send(w.doc(w.client, `${HCP_URI.grantRevoked}#response`, {}, { thread: n.thread })); w.oracle.advanceClock(2 * HOUR);
    assert.equal((await notices(w)).length, 1);
  },
  async noticeAttemptNewNoticeId(w) { await revoked(w); w.oracle.advanceClock(90 * MIN); assert.equal(new Set((await notices(w)).map((d) => d.payload.noticeId)).size, 1); },
  async noticeAbandonNotRecorded(w) { await revoked(w); w.oracle.advanceClock(25 * HOUR); assert.equal((await auditEvents(w, "revocation.notified")).length, 1); },
  async noticeRetriedPast24h(w) {
    await revoked(w); w.oracle.advanceClock(48 * HOUR);
    const at = (await notices(w)).map((d) => Date.parse(d.issuedAt)); assert.ok(Math.max(...at) - Math.min(...at) <= 24 * HOUR);
  },
  async auditCursorShortLived(w) {
    const g = await w.grant(); await w.create(); await w.query(g.token);
    const page = (await w.send(w.doc(w.manager, hcpUri("hcp/audit/read", "0.1"), { limit: 1 })))!; assert.equal(typeof page.payload.nextCursor, "string");
    w.oracle.advanceClock(299_000);
    assert.equal((await w.send(w.doc(w.manager, hcpUri("hcp/audit/read", "0.1"), { limit: 1, cursor: page.payload.nextCursor })))!.type, `${hcpUri("hcp/audit/read", "0.1")}#response`);
  },
  async transferNeverExpires(w) {
    const r = (await w.send(w.doc(w.manager, hcpUri("hcp/export/initiate", "0.1"), {})))!; const id = r.payload.descriptor.bundleId;
    const get = (): Promise<Doc | null> => w.send(w.doc(w.manager, hcpUri("hcp/transfer/get-chunk", "0.1"), { bundleId: id, index: 0 }));
    assert.equal((await get())!.type, `${hcpUri("hcp/transfer/get-chunk", "0.1")}#response`);
    w.oracle.advanceClock(Date.parse(r.payload.descriptor.expiresAt) - w.t + 1000);
    assert.equal(code(await get()), "hcp/transfer/get-chunk:terminalState");
  },
};

describe("the reference HCP provider's clock rules (docs/47)", () => {
  it("every clock mutant has a probe", () => { assert.deepEqual(Object.keys(PROBES).sort(), [...HCP_CLOCK_MUTANT_IDS].sort()); });
  it("the test clock moves the provider's time forward only", async () => {
    const w = await World.make(); const a = Date.now(); void a;
    w.oracle.advanceClock(HOUR); w.oracle.setClockTo(w.t); assert.equal(w.oracle.model.grantsHeld(), 0);
  });
  for (const m of HCP_CLOCK_MUTANT_IDS) {
    it(`${m}: the oracle satisfies the probe`, async () => { await PROBES[m](await World.make()); });
    it(`${m}: the mutant fails the probe (${HCP_PROVIDER_MUTANTS[m as HcpProviderMutant].slice(0, 60)}...)`, async () => { await assert.rejects(async () => PROBES[m](await World.make([m])), m); });
  }
  it("a notice is retried with backoff, over more than an hour, each attempt a new document at the time of that attempt", async () => {
    const w = await World.make(); await revoked(w); w.oracle.advanceClock(90 * MIN);
    const n = await notices(w); assert.equal(n.length, 7);
    assert.equal(new Set(n.map((d) => d.id)).size, 7);
    const at = n.map((d) => Date.parse(d.issuedAt)); assert.ok(at.at(-1)! - at[0]! >= HOUR);
    for (let i = 2; i < at.length; i++) assert.ok(at[i]! - at[i - 1]! > at[i - 1]! - at[i - 2]!, "exponential backoff");
  });
});
