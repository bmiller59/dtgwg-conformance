// SPDX-License-Identifier: Apache-2.0
// The audit log and its two tasks in the reference HCP provider (docs/44): audit/read 0.1, disclosures/summary 0.1 and 0.2, what grants/list and read-own show, discovery and a re-delivered document.
// A model probe for every tranche 3 mutant (HCP_T3_MUTANT_IDS): each probe passes on the oracle and fails on the mutant that breaks its rule. The probes build their own documents (not the VTI
// adapter's), so the oracle and the VTI row cannot agree by construction. Never a statement about a platform, never a conformance count.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_AUDIT_MUTANTS } from "../src/adapters/reference/hcp-audit.ts";
import { HCP_T3_MUTANT_IDS, HCP_URI, hcpUri } from "../src/adapters/reference/hcp-provider.ts";
import type { HcpProviderMutant } from "../src/adapters/reference/hcp-provider.ts";
import { hcpTaskFor } from "../src/hcp/catalog.ts";
import { payloadErrors } from "../src/hcp/validate.ts";
import { ACCESS, ENTRY, PURPOSE, World, code, isDenied } from "./hcp-world.ts";
import type { Doc } from "./hcp-world.ts";

type Who = { did: string; sign: any };
const AR = hcpUri("hcp/audit/read", "0.1"), DS = (v: string): string => hcpUri("hcp/disclosures/summary", v);
const WRITE = [{ ...ACCESS[0]!, actions: ["read", "write"] }];
const audit = (w: World, o: Doc = {}, as: Who = w.manager): Promise<Doc | null> => w.send(w.doc(as, AR, o));
const summary = (w: World, o: Doc = {}, as: Who = w.manager, v = "0.2"): Promise<Doc | null> => w.send(w.doc(as, DS(v), o));
const events = (r: Doc | null): Doc[] => { assert.ok(r !== null && r.type === `${AR}#response`, `an audit page: ${JSON.stringify(r?.payload)}`); return r.payload.events as Doc[]; };
const ofType = (evs: Doc[], t: string): Doc[] => evs.filter((e) => e.eventType === t);

/** A grant, an entry written by the Management Client, and a query by the Context Client (the log holds grant.issued, context.created, context.read). */
async function fixture(w: World, access: Doc[] = ACCESS): Promise<{ token: string; grantId: string; entryId: string; ref: string; retrievalId: string }> {
  const { thread } = await w.request(w.client, { access });
  await w.decide(thread, "approve");
  const gr = (await w.resubmit(thread, w.client, { access }))!;
  const token = gr.payload.accessToken as string, grantId = gr.payload.grant.grantId as string;
  const entryId = (await w.create())!.payload.entry.id as string;
  w.t += 2000;
  const q = (await w.query(token))!;
  return { token, grantId, entryId, ref: q.payload.entries[0].ref as string, retrievalId: q.payload.retrievalId as string };
}
const revokeIt = async (w: World, grantId: string): Promise<void> => { w.t += 2000; await w.revoke(grantId); };

const PROBES: Record<string, (w: World) => Promise<void>> = {
  // ---- who may read ----
  async auditContextTokenAllowed(w) { const f = await fixture(w); assert.ok(isDenied(await audit(w, { accessToken: f.token }, w.client))); },
  async auditAnyone(w) { await fixture(w); assert.ok(isDenied(await audit(w, {}, w.client))); assert.ok(isDenied(await audit(w, {}, w.other))); assert.equal(code(await audit(w)), `${AR}#response`); },
  async summaryContextTokenAllowed(w) { const f = await fixture(w); assert.ok(isDenied(await summary(w, { accessToken: f.token }, w.client))); },
  async summaryAnyone(w) { await fixture(w); assert.ok(isDenied(await summary(w, {}, w.client))); assert.equal(code(await summary(w)), `${DS("0.2")}#response`); },
  // ---- what the log records ----
  async auditSkipsGrantIssued(w) { const f = await fixture(w); const e = ofType(events(await audit(w)), "grant.issued"); assert.equal(e.length, 1); assert.equal(e[0]!.grantId, f.grantId); },
  async auditSkipsCreated(w) { const f = await fixture(w); const e = ofType(events(await audit(w)), "context.created"); assert.equal(e.length, 1); assert.equal(e[0]!.entryId, f.entryId); },
  async auditSkipsRead(w) { const f = await fixture(w); const e = ofType(events(await audit(w)), "context.read"); assert.equal(e.length, 1); assert.equal(e[0]!.grantId, f.grantId); },
  async auditSkipsRevoked(w) {
    const f = await fixture(w); await revokeIt(w, f.grantId);
    const e = ofType(events(await audit(w)), "grant.revoked"); assert.equal(e.length, 1); assert.equal(e[0]!.grantId, f.grantId); assert.equal(e[0]!.participants.initiator.role, "management-client");
  },
  async auditRepeatRevokeAppends(w) { const f = await fixture(w); await revokeIt(w, f.grantId); await revokeIt(w, f.grantId); assert.equal(ofType(events(await audit(w)), "grant.revoked").length, 1); },
  async auditRelinquishByManager(w) {
    const f = await fixture(w); await w.send(w.doc(w.client, HCP_URI.grantRelinquish, { grantId: f.grantId, accessToken: f.token }));
    const e = ofType(events(await audit(w)), "grant.revoked"); assert.equal(e.length, 1); assert.equal(e[0]!.participants.initiator.role, "context-client"); assert.equal(e[0]!.participants.initiator.id, w.client.did);
  },
  async auditSkipsNotified(w) {
    const f = await fixture(w); await revokeIt(w, f.grantId);
    const notice = (await w.inbox(w.client.did)).find((d) => d.type === HCP_URI.grantRevoked)!; await w.send(w.doc(w.client, `${HCP_URI.grantRevoked}#response`, {}, { thread: notice.threadId }));
    const e = ofType(events(await audit(w)), "revocation.notified"); assert.equal(e.length, 1); assert.equal(e[0]!.grantId, f.grantId);
  },
  async summaryVersionNotEchoed(w) { await fixture(w); assert.equal((await summary(w, {}, w.manager, "0.1"))!.type, `${DS("0.1")}#response`); },
  async auditSkipsRevisedWithdrawn(w) {
    const f = await fixture(w); const rev = hcpUri("hcp/entries/revise", "0.2"), wd = hcpUri("hcp/entries/withdraw", "0.2");
    await w.send(w.doc(w.manager, rev, { entryId: f.entryId, expectedVersion: 1, content: { profile: "https://hcp.example/spec/content/text", value: "Prefers an aisle seat" }, reason: "corrected" }));
    await w.send(w.doc(w.manager, wd, { entryId: f.entryId, reason: "forget" }));
    const evs = events(await audit(w)); assert.equal(ofType(evs, "context.revised")[0]!.entryId, f.entryId); assert.equal(ofType(evs, "context.withdrawn")[0]!.entryId, f.entryId);
  },
  async auditLogsRef(w) { const f = await fixture(w); const r = ofType(events(await audit(w)), "context.read")[0]!; assert.equal(r.disclosed[0].entryId, f.entryId); assert.notEqual(r.disclosed[0].entryId, f.ref); },
  async auditRecordsQueryText(w) { await fixture(w); const r = ofType(events(await audit(w)), "context.read")[0]!; assert.equal(JSON.stringify(r).includes("seat"), false, "no query text in the event"); assert.equal(r.data?.query, undefined); },
  async auditRetrievalIdMismatch(w) { const f = await fixture(w); assert.equal(ofType(events(await audit(w)), "context.read")[0]!.participants.retrievalId, f.retrievalId); },
  async auditReadAppends(w) { await fixture(w); const a = events(await audit(w)); const b = events(await audit(w)); assert.deepEqual(b, a); assert.equal(a.length, 3); },
  // ---- the answer's shape ----
  async auditOmitsNulls(w) { await fixture(w); const e = events(await audit(w))[0]!; for (const k of ["entryId", "relatedEntryId", "purpose", "purposeDescription", "grantId"]) assert.ok(k in e, k); assert.equal(e.relatedEntryId, null); },
  async auditNewestFirst(w) { await fixture(w); const evs = events(await audit(w)); assert.deepEqual(evs.map((e) => e.eventType), ["grant.issued", "context.created", "context.read"]); },
  async auditLimitIgnored(w) { await fixture(w); assert.equal(events(await audit(w, { limit: 1 })).length, 1); },
  async auditLastPageCursorNull(w) { await fixture(w); const r = (await audit(w, { limit: 1000 }))!; assert.equal("nextCursor" in r.payload, false); },
  async auditCursorAlwaysPresent(w) { await fixture(w); const r = (await audit(w, { limit: 1000 }))!; assert.equal(r.payload.nextCursor, undefined); },
  async auditAnyCursor(w) { await fixture(w); assert.equal(code(await audit(w, { cursor: "not-issued-by-the-provider" })), "malformedRequest"); },
  async auditCursorRepeatsPage(w) {
    await fixture(w); const p1 = (await audit(w, { limit: 1 }))!; assert.ok(typeof p1.payload.nextCursor === "string");
    const p2 = (await audit(w, { limit: 1, cursor: p1.payload.nextCursor }))!; assert.notEqual(p2.payload.events[0].eventId, p1.payload.events[0].eventId);
    assert.equal(p2.payload.events[0].eventType, "context.created");
  },
  // ---- filters ----
  async auditEventTypeIgnored(w) { await fixture(w); const evs = events(await audit(w, { eventType: "context.created" })); assert.equal(evs.length, 1); assert.equal(evs[0]!.eventType, "context.created"); },
  async auditCategoryIgnored(w) { await fixture(w); assert.equal(events(await audit(w, { category: "work_context" })).length, 0); assert.equal(events(await audit(w, { category: "preferences" })).length, 3); },
  async auditClientIgnored(w) { await fixture(w); assert.equal(events(await audit(w, { client: "did:example:nobody" })).length, 0); assert.ok(events(await audit(w, { client: w.client.did })).length >= 1); },
  async auditRangeExclusive(w) { await fixture(w); const first = events(await audit(w))[0]!.timestamp as string; assert.ok(events(await audit(w, { from: first, to: first })).length >= 1, "both bounds inclusive"); },
  async auditRangeIgnored(w) { await fixture(w); assert.equal(events(await audit(w, { from: "2099-01-01T00:00:00Z" })).length, 0); assert.equal(events(await audit(w, { to: "2000-01-01T00:00:00Z" })).length, 0); },
  async auditFilterEmptyIsError(w) { await fixture(w); assert.deepEqual(events(await audit(w, { eventType: "rule.set" })), []); },
  // ---- the summary ----
  async summaryClientsWithoutDisclosure(w) { await fixture(w); assert.equal((await summary(w, { client: "did:example:nobody" }))!.payload.clients.length, 0); },
  async summaryCountsWrong(w) {
    const f = await fixture(w); w.t += 1000; await w.query(f.token); w.t += 1000; await w.query(f.token);
    const c = (await summary(w))!.payload.clients[0]; assert.equal(c.entries, 1); assert.equal(c.retrievals, 3);
  },
  async summaryNoticeOnActive(w) { const f = await fixture(w); const g = (await summary(w))!.payload.clients[0].grants[0]; assert.equal(g.grantId, f.grantId); assert.equal(g.status, "active"); assert.equal("notice" in g, false); },
  async summaryNoNotice(w) { const f = await fixture(w); await revokeIt(w, f.grantId); const g = (await summary(w))!.payload.clients[0].grants[0]; assert.equal(g.status, "revoked"); assert.equal(g.notice.status, "pending"); },
  async summaryNoticeNeverAcknowledged(w) {
    const f = await fixture(w); await revokeIt(w, f.grantId);
    const notice = (await w.inbox(w.client.did)).find((d) => d.type === HCP_URI.grantRevoked)!; await w.send(w.doc(w.client, `${HCP_URI.grantRevoked}#response`, {}, { thread: notice.threadId }));
    assert.equal((await summary(w))!.payload.clients[0].grants[0].notice.status, "acknowledged");
  },
  async summaryNotificationStale(w) {
    const f = await fixture(w); await revokeIt(w, f.grantId); assert.equal((await summary(w))!.payload.clients[0].notification, "none");
    const notice = (await w.inbox(w.client.did)).find((d) => d.type === HCP_URI.grantRevoked)!; await w.send(w.doc(w.client, `${HCP_URI.grantRevoked}#response`, {}, { thread: notice.threadId }));
    assert.equal((await summary(w))!.payload.clients[0].notification, "delivered");
  },
  async summaryFilterIgnored(w) { await fixture(w); assert.equal((await summary(w, { category: "work_context" }))!.payload.clients.length, 0); assert.equal((await summary(w, { from: "2099-01-01T00:00:00Z" }))!.payload.clients.length, 0); assert.equal((await summary(w, { client: w.client.did }))!.payload.clients.length, 1); },
  async summaryAnyCursor(w) { await fixture(w); assert.equal(code(await summary(w, { cursor: "not-issued" })), "malformedRequest"); },
  async summaryStatusStale(w) { const f = await fixture(w); await revokeIt(w, f.grantId); assert.equal((await summary(w))!.payload.clients[0].grants[0].status, "revoked"); },
  // ---- discovery, list, read-own, renew and a re-delivered document ----
  async discoveryOmitsServed(w) {
    const r = (await w.send(w.doc(w.client, HCP_URI.discovery, { patterns: ["hcp/disclosures/*"] })))!; const t: string[] = r.payload.supportedTypes;
    assert.ok(t.includes(DS("0.1")) && t.includes(DS("0.2")), JSON.stringify(t));
  },
  async discoveryAdvertisesUnserved(w) {
    const r = (await w.send(w.doc(w.client, HCP_URI.discovery, { patterns: ["hcp/*"] })))!; const t: string[] = r.payload.supportedTypes;
    assert.ok(t.includes(AR) && t.includes(hcpUri("hcp/grants/list", "0.1"))); assert.ok(![AR.replace("0.1", "0.2"), hcpUri("hcp/grants/list", "0.2"), DS("0.3")].some((u) => t.includes(u)), "an unserved version");
    assert.ok(t.every((u) => u.startsWith("https://trusttasks.org/spec/hcp/")), "the pattern narrows the answer");
  },
  async listStatusIgnored(w) {
    const f = await fixture(w); await revokeIt(w, f.grantId); const list = async (o: Doc): Promise<Doc[]> => (await w.send(w.doc(w.manager, HCP_URI.grantList, o)))!.payload.grants;
    assert.equal((await list({})).length, 0); const r = await list({ status: "revoked" }); assert.equal(r.length, 1); assert.equal(r[0]!.grantId, f.grantId); assert.equal(r[0]!.status, "revoked");
  },
  async listClientNameIsId(w) { await fixture(w); const g = (await w.send(w.doc(w.manager, HCP_URI.grantList, {})))!.payload.grants[0]; assert.ok(g.client.name.length > 0 && g.client.name !== g.client.id); },
  async readOwnNoDirectives(w) { const f = await fixture(w); assert.deepEqual((await w.send(w.doc(w.client, HCP_URI.grantReadOwn, { accessToken: f.token })))!.payload.directives, []); },
  async renewIssuesSecondGrant(w) {
    const f = await fixture(w); const nt = (await w.send(w.doc(w.client, HCP_URI.grantRenew, { grantId: f.grantId })))!.payload.accessToken as string;
    assert.equal((await w.send(w.doc(w.client, HCP_URI.grantReadOwn, { accessToken: nt })))!.payload.grant.grantId, f.grantId);
  },
  async duplicateReexecuted(w) {
    const f = await fixture(w); const d = w.doc(w.client, HCP_URI.entriesQuery, { accessToken: f.token, purpose: PURPOSE, query: "seat" });
    const a = await w.send(d), b = await w.send(d); assert.equal(JSON.stringify(b), JSON.stringify(a), "the original answer");
    assert.equal(ofType(events(await audit(w)), "context.read").length, 2, "the fixture's query and this one, once");
  },
};

describe("the reference HCP provider: the audit log and its tasks (docs/44)", () => {
  it("every tranche 3 mutant has a probe, and each audit mutant's description cites its rule", () => {
    assert.deepEqual(Object.keys(PROBES).sort(), [...HCP_T3_MUTANT_IDS].sort());
    for (const [m, d] of Object.entries(HCP_AUDIT_MUTANTS)) assert.match(d, /\((?:ARD|DSM|HCP|SPEC|grants\/|entries\/)/, m);
  });
  for (const m of HCP_T3_MUTANT_IDS) {
    it(`${m}: the oracle satisfies the probe`, async () => { await PROBES[m]!(await World.make()); });
    it(`${m}: the mutant fails the probe`, async () => { await assert.rejects(async () => PROBES[m]!(await World.make([m as HcpProviderMutant])), m); });
  }
  it("a 0.1 summary is served and carries no notice; a different version of either audit family is unsupportedVersion", async () => {
    const w = await World.make(); const f = await fixture(w); await revokeIt(w, f.grantId);
    const r = (await summary(w, {}, w.manager, "0.1"))!; assert.equal(r.type, `${DS("0.1")}#response`); assert.equal("notice" in r.payload.clients[0].grants[0], false);
    assert.equal(code(await summary(w, {}, w.manager, "0.3")), "unsupportedVersion");
    assert.equal(code(await w.send(w.doc(w.manager, hcpUri("hcp/audit/read", "0.2"), {}))), "unsupportedVersion");
    assert.equal(code(await w.send(w.doc(w.manager, hcpUri("hcp/grants/list", "0.2"), {}))), "unsupportedVersion");
  });
  it("every audit and summary answer validates against the vendored response schema of its task", async () => {
    const w = await World.make(); const f = await fixture(w, WRITE); await revokeIt(w, f.grantId);
    for (const r of [await audit(w), await audit(w, { limit: 1 }), await summary(w), await summary(w, {}, w.manager, "0.1")]) {
      assert.ok(r !== null && r.type !== HCP_URI.error, JSON.stringify(r?.payload)); const uri = String(r.type).replace(/#response$/, "");
      assert.deepEqual(payloadErrors(hcpTaskFor(uri)!, "response", r.payload), [], uri);
    }
  });
  it("a read of the log by a sender with an entry written under an unknown id: the log names the entry by its id", async () => {
    const w = await World.make(); await fixture(w); void ENTRY;
    assert.ok(ofType(events(await audit(w)), "context.created")[0]!.entryId.startsWith("urn:uuid:"));
  });
});
