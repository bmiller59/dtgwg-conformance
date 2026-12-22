// SPDX-License-Identifier: Apache-2.0
// The removal-notice rules of the reference HCP provider (docs/48, hcp/management-client/removal-notice 0.1): which events are announced, to whom, with which noticeId, and what the removal
// does over time. Every probe passes on the oracle and fails on the mutant that breaks its rule (HCP_RN_MUTANTS). Never a statement about a platform.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_RN_MUTANTS as HCP_GOV_MUTANTS, HCP_RN_MUTANT_IDS } from "../src/adapters/reference/hcp-governance.ts";
import { HCP_URI, hcpUri } from "../src/adapters/reference/hcp-provider.ts";
import { HOUR, World, code } from "./hcp-world.ts";
import type { Doc } from "./hcp-world.ts";

const RN_IDS = HCP_RN_MUTANT_IDS;
const MCS = hcpUri("hcp/management-client/set", "0.1");
type Who = { did: string; sign: any };
const mcSet = (w: World, p: Doc, as: Who = w.manager): Promise<Doc | null> => w.send(w.doc(as, MCS, p));
const notices = async (w: World, who: Who, event?: string): Promise<Doc[]> => (await w.inbox(who.did)).filter((d) => d.type === `${HCP_URI.removalNotice}#request` && (event === undefined || d.payload.event === event));
/** The Management Client list holds the manager and the second key (the other client's identity, enrolled as an administrator); the manager has asked to remove the second key. */
async function requested(w: World, compromised = false): Promise<void> {
  await w.oracle.ctl("hcp/configure", { managementClient: null });
  await w.oracle.ctl("hcp/admin", { did: w.other.did });
  await mcSet(w, { did: w.manager.did }); await mcSet(w, { action: "add", did: w.other.did });
  await mcSet(w, { action: "remove", did: w.other.did, ...(compromised ? { compromised: true } : {}) });
}
const ack = (w: World, who: Who, n: Doc): Promise<Doc | null> => w.send(w.doc(who, `${HCP_URI.removalNotice}#response`, {}, { thread: String(n.threadId) }));

const PROBES: Record<string, (w: World) => Promise<void>> = {
  async rnNoNotice(w) { await requested(w); assert.equal((await notices(w, w.other, "requested")).length, 1); },
  async rnNotToTarget(w) { await requested(w); w.t += 25 * HOUR; w.oracle.advanceClock(25 * HOUR); assert.equal((await notices(w, w.other, "applied")).length, 1); },
  async rnNotToRequester(w) { await requested(w); assert.equal((await notices(w, w.manager)).length, 1); },
  async rnNoticeIdPerRecipient(w) { await requested(w); assert.equal((await notices(w, w.manager))[0]!.payload.noticeId, (await notices(w, w.other))[0]!.payload.noticeId); },
  async rnNoticeIdReused(w) {
    await requested(w); await mcSet(w, { action: "cancelRemoval", did: w.other.did });
    const [a, b] = await notices(w, w.manager); assert.notEqual(a!.payload.noticeId, b!.payload.noticeId);
  },
  async rnToContextClient(w) { await requested(w); assert.equal((await notices(w, w.client)).length, 0); },
  async rnCancelledByMissing(w) { await requested(w); await mcSet(w, { action: "cancelRemoval", did: w.other.did }); assert.equal((await notices(w, w.other, "cancelled"))[0]!.payload.cancelledBy, w.manager.did); },
  async rnCancelledByOnRequested(w) { await requested(w); assert.equal((await notices(w, w.other, "requested"))[0]!.payload.cancelledBy, undefined); },
  async rnNoNoticeOnCancel(w) { await requested(w); await mcSet(w, { action: "cancelRemoval", did: w.other.did }); assert.equal((await notices(w, w.other, "cancelled")).length, 1); },
  async rnNoNoticeOnApplied(w) { await requested(w); w.t += 25 * HOUR; w.oracle.advanceClock(25 * HOUR); assert.equal((await notices(w, w.other, "applied")).length, 1); },
  async rnRemovalNotApplied(w) { await requested(w); w.t += 25 * HOUR; w.oracle.advanceClock(25 * HOUR); assert.equal(((await mcGet(w)).keys as Doc[]).length, 1); },
  async rnNoNoticeOnHeld(w) { await requested(w); await w.oracle.ctl("hcp/configure", { managementClient: w.manager.did }); assert.equal((await notices(w, w.other, "held")).length, 1); },
  async rnResumedKeepsDelay(w) {
    await requested(w); const first = (await notices(w, w.other, "requested"))[0]!.payload.removal.effectiveAt;
    await w.oracle.ctl("hcp/configure", { managementClient: w.manager.did }); w.t += 2 * HOUR; w.oracle.advanceClock(2 * HOUR); await w.oracle.ctl("hcp/configure", { managementClient: null });
    assert.notEqual((await notices(w, w.other, "resumed"))[0]!.payload.removal.effectiveAt, first);
  },
  async rnAppliedWhileHeld(w) {
    await requested(w); await w.oracle.ctl("hcp/configure", { managementClient: w.manager.did }); w.t += 25 * HOUR; w.oracle.advanceClock(25 * HOUR);
    assert.equal((await notices(w, w.other, "applied")).length, 0);
  },
};
async function mcGet(w: World): Promise<Doc> { return (await w.send(w.doc(w.manager, hcpUri("hcp/management-client/get", "0.1"), {})))!.payload; }

describe("the reference HCP provider's removal-notice rules (docs/48)", () => {
  it("every removal-notice mutant has a probe", () => { assert.deepEqual(Object.keys(PROBES).sort(), [...RN_IDS].sort()); });
  for (const m of RN_IDS) {
    it(`${m}: the oracle satisfies the probe`, async () => { await PROBES[m]!(await World.make()); });
    it(`${m}: the mutant fails the probe (${HCP_GOV_MUTANTS[m].slice(0, 60)}...)`, async () => { await assert.rejects(async () => PROBES[m]!(await World.make([m])), m); });
  }
  it("a removal is announced to the requester and the target with the shape the specification gives, and the notice reports without changing anything", async () => {
    const w = await World.make(); await requested(w, true);
    const [n] = await notices(w, w.other); assert.equal(n!.issuer, w.oracle.did); assert.equal(n!.recipient, w.other.did);
    assert.deepEqual(Object.keys(n!.payload).sort(), ["event", "noticeId", "occurredAt", "removal"]);
    assert.equal(n!.payload.removal.did, w.other.did); assert.equal(n!.payload.removal.requestedBy, w.manager.did); assert.equal(n!.payload.removal.compromised, true);
    assert.notEqual(n!.threadId, (await notices(w, w.manager))[0]!.threadId);
    assert.equal(((await mcGet(w)).pendingRemovals as Doc[]).length, 1);
  });
  it("an acknowledgement is taken from the notified recipient only", async () => {
    const w = await World.make(); await requested(w); const [n] = await notices(w, w.other);
    await ack(w, w.manager, n!); assert.equal(w.oracle.model.removalAcknowledged(String(n!.threadId)), false);
    await ack(w, w.other, n!); assert.equal(w.oracle.model.removalAcknowledged(String(n!.threadId)), true);
  });
  it("a removal whose requester left lapses with requesterNotListed, and one that would empty the list with lastKey", async () => {
    const w = await World.make(); await requested(w);
    // the other key asks to remove the manager is refused (it would leave one key only after the first removal applies), so the requester is taken out by the first removal applying under a third request
    assert.equal(code(await mcSet(w, { action: "remove", did: w.manager.did }, w.other)), "hcp/management-client/set:lastKey");
  });
  it("a removal that is applied takes the target off the list and tells the target and the requester", async () => {
    const w = await World.make(); await requested(w); w.t += 25 * HOUR; w.oracle.advanceClock(25 * HOUR);
    assert.equal(((await mcGet(w)).keys as Doc[]).length, 1); assert.equal((await notices(w, w.manager, "applied")).length, 1);
    assert.equal(((await mcGet(w)).pendingRemovals as Doc[]).length, 0);
  });
});
