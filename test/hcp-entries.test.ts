// SPDX-License-Identifier: Apache-2.0
// The entries/* tasks of the reference HCP provider (docs/43): the version ladder (entries/get, revise and withdraw 0.1 to 0.3), the governance tasks, and a model probe for every entry mutant
// (HCP_ENTRY_MUTANT_IDS): each probe passes on the oracle and fails on the mutant that breaks its rule. The probes build their own documents (not the VTI adapter's), so the oracle and the
// VTI row cannot agree by construction. Never a statement about a platform, never a conformance count.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_ENTRY_MUTANTS, HCP_ENTRY_MUTANT_IDS } from "../src/adapters/reference/hcp-entries.ts";
import type { HcpEntryMutant } from "../src/adapters/reference/hcp-entries.ts";
import { HCP_URI, hcpUri } from "../src/adapters/reference/hcp-provider.ts";
import { hcpTaskFor } from "../src/hcp/catalog.ts";
import { payloadErrors } from "../src/hcp/validate.ts";
import { ACCESS, ENTRY, PURPOSE, World, code, isDenied } from "./hcp-world.ts";
import type { Doc } from "./hcp-world.ts";

const OTHER = "https://registry.trustoverip.org/dtg/purpose/personalisation/1";
const WRITE = [{ ...ACCESS[0]!, actions: ["read", "write"] }];
const U = (slug: string, v: string): string => hcpUri(`hcp/entries/${slug}`, v);
const text = (value: string, language?: string): Doc => ({ profile: "https://hcp.example/spec/content/text", value, ...(language === undefined ? {} : { language }) });

/** A grant to the Context Client for `access`: request, approve, collect. */
async function grantFor(w: World, access: Doc[]): Promise<{ token: string; grantId: string }> {
  const { thread } = await w.request(w.client, { access });
  await w.decide(thread, "approve");
  const r = (await w.resubmit(thread, w.client, { access }))!;
  return { token: r.payload.accessToken, grantId: r.payload.grant.grantId };
}
/** The Management Client writes an entry; the Context Client queries it. */
async function disclosed(w: World, access: Doc[] = ACCESS, o: { language?: string; value?: string } = {}): Promise<{ token: string; id: string; ref: string }> {
  const g = await grantFor(w, access);
  const e: Doc = ENTRY(o.value ?? "Prefers a window seat");
  if (o.language !== undefined) e.content = text(o.value ?? "Prefers a window seat", o.language);
  const id = (await w.send(w.doc(w.manager, HCP_URI.entriesCreate, e)))!.payload.entry.id as string;
  const q = (await w.query(g.token))!;
  return { token: g.token, id, ref: q.payload.entries[0].ref as string };
}
const get = (w: World, p: Doc, as: { did: string; sign: any } = w.manager, v = "0.3"): Promise<Doc | null> => w.send(w.doc(as, U("get", v), p));
const revise = (w: World, p: Doc, as: { did: string; sign: any } = w.manager, v = "0.3"): Promise<Doc | null> => w.send(w.doc(as, U("revise", v), { expectedVersion: 1, content: text("Prefers an aisle seat"), reason: "corrected", ...(v === "0.3" ? { purpose: PURPOSE } : {}), ...p }));
const withdraw = (w: World, p: Doc, as: { did: string; sign: any } = w.manager, v = "0.3"): Promise<Doc | null> => w.send(w.doc(as, U("withdraw", v), { reason: "forget it", ...(v === "0.3" ? { purpose: PURPOSE } : {}), ...p }));
const confirm = (w: World, p: Doc, as: { did: string; sign: any } = w.manager): Promise<Doc | null> => w.send(w.doc(as, U("confirm", "0.1"), { disposition: "confirmed", expectedVersion: 1, ...p }));
const hardDelete = (w: World, p: Doc, as: { did: string; sign: any } = w.manager): Promise<Doc | null> => w.send(w.doc(as, U("hard-delete", "0.1"), p));
const restrict = (w: World, p: Doc, as: { did: string; sign: any } = w.manager): Promise<Doc | null> => w.send(w.doc(as, U("restrict-purposes", "0.1"), { expectedVersion: 1, ...p }));
const setCategories = (w: World, p: Doc, as: { did: string; sign: any } = w.manager): Promise<Doc | null> => w.send(w.doc(as, U("set-categories", "0.1"), { expectedVersion: 1, ...p }));
const queried = async (w: World, token: string, o: Parameters<World["query"]>[1] = {}): Promise<Doc[]> => ((await w.query(token, o))!.payload.entries ?? []) as Doc[];
const answered = (d: Doc | null, slug: string, v: string): boolean => d !== null && d.type === `${U(slug, v)}#response`;

const PROBES: Record<HcpEntryMutant, (w: World) => Promise<void>> = {
  async createConfidenceUnchecked(w) {
    const bad = ENTRY("seat"); (bad.assertion as Doc).confidence = "high";
    assert.equal(code(await w.send(w.doc(w.manager, HCP_URI.entriesCreate, bad))), "malformedRequest", "person-declared with a confidence");
  },
  async createPermittedPurposesAccepted(w) {
    const bad = ENTRY("seat"); (bad.classification as Doc).permittedPurposes = [PURPOSE];
    assert.equal(code(await w.send(w.doc(w.manager, HCP_URI.entriesCreate, bad))), "malformedRequest", "permittedPurposes is not a create member (question 7)");
  },
  async disclosureLeaksId(w) {
    const d = await disclosed(w); const e = (await queried(w, d.token))[0]!;
    assert.ok(e.ref !== undefined && e.id === undefined && e.subject === undefined && e.record === undefined, "a disclosure carries a ref and none of id, subject, record");
  },
  async directivesOmitted(w) { const d = await disclosed(w); assert.deepEqual((await w.query(d.token))!.payload.directives, []); },
  async maxEntriesIgnored(w) {
    const d = await disclosed(w); await w.create(w.manager, "Prefers a quiet seat");
    assert.equal((await queried(w, d.token, { maxEntries: 1 })).length, 1); assert.equal((await queried(w, d.token, { maxEntries: 5 })).length, 2);
  },
  async withdrawnStillDisclosed(w) { const d = await disclosed(w); assert.ok(answered(await withdraw(w, { entryId: d.id }), "withdraw", "0.3")); assert.equal((await queried(w, d.token)).length, 0); },
  async restrictIgnored(w) { const d = await disclosed(w); await restrict(w, { entryId: d.id, permittedPurposes: [OTHER] }); assert.equal((await queried(w, d.token)).length, 0); },
  async restrictWidensGrant(w) {
    const d = await disclosed(w); await restrict(w, { entryId: d.id, permittedPurposes: [OTHER, PURPOSE] });
    assert.ok(isDenied(await get(w, { ref: d.ref, purpose: OTHER, accessToken: d.token }, w.client)), "a listed purpose the grant never approved");
    assert.ok(answered(await get(w, { ref: d.ref, purpose: PURPOSE, accessToken: d.token }, w.client), "get", "0.3"));
  },
  async categoryChangeIgnored(w) { const d = await disclosed(w); await setCategories(w, { entryId: d.id, categories: ["work_context"] }); assert.equal((await queried(w, d.token)).length, 0); },
  async getPurposeOptional(w) { const d = await disclosed(w); assert.equal(code(await get(w, { ref: d.ref, accessToken: d.token }, w.client)), "malformedRequest"); },
  async namingNotExclusive(w) {
    const d = await disclosed(w);
    assert.equal(code(await get(w, { entryId: d.id, ref: "hcp-ref-x" })), "malformedRequest", "both");
    assert.equal(code(await get(w, {})), "malformedRequest", "neither");
  },
  async contextClientMayNameById(w) { const d = await disclosed(w); assert.ok(isDenied(await get(w, { entryId: d.id, purpose: PURPOSE, accessToken: d.token }, w.client))); },
  async getPurposeNotApproved(w) { const d = await disclosed(w); assert.ok(isDenied(await get(w, { ref: d.ref, purpose: OTHER, accessToken: d.token }, w.client))); },
  async getNotActiveDisclosed(w) { const d = await disclosed(w); await withdraw(w, { entryId: d.id }); assert.ok(isDenied(await get(w, { ref: d.ref, purpose: PURPOSE, accessToken: d.token }, w.client))); },
  async mcGetActiveOnly(w) {
    const d = await disclosed(w); await withdraw(w, { entryId: d.id });
    const r = (await get(w, { entryId: d.id }))!; assert.equal(r.payload.entry.record.status, "deleted");
  },
  async mcGetReturnsDisclosure(w) { const d = await disclosed(w); assert.equal((await get(w, { entryId: d.id }))!.payload.entry.id, d.id); },
  async mcDirectivesNotNull(w) { const d = await disclosed(w); assert.equal((await get(w, { entryId: d.id }))!.payload.directives, null); },
  async getMessageVaries(w) {
    const d = await disclosed(w);
    const a = (await get(w, { ref: d.ref, purpose: OTHER, accessToken: d.token }, w.client))!, b = (await get(w, { ref: "hcp-ref-unknown", purpose: PURPOSE, accessToken: d.token }, w.client))!;
    assert.ok(isDenied(a) && isDenied(b)); assert.equal(a.payload.message, b.payload.message);
  },
  async reviseNoVersionCheck(w) {
    const d = await disclosed(w); assert.ok(answered(await revise(w, { entryId: d.id }), "revise", "0.3"));
    const r = await revise(w, { entryId: d.id, expectedVersion: 1, content: text("Prefers a middle seat") });
    assert.equal(code(r), "hcp:versionConflict"); assert.equal(r!.payload.retryable, false);
    assert.equal((await get(w, { entryId: d.id }))!.payload.entry.content.value, "Prefers an aisle seat", "nothing changed");
  },
  async revisePartialMerge(w) {
    const d = await disclosed(w, ACCESS, { language: "en" });
    const r = (await revise(w, { entryId: d.id }))!; assert.equal(r.payload.entry.content.value, "Prefers an aisle seat"); assert.equal(r.payload.entry.content.language, undefined, "the revised content replaces the old whole");
  },
  async reviseKeepsVersion(w) { const d = await disclosed(w); assert.equal((await revise(w, { entryId: d.id }))!.payload.entry.record.version, 2); },
  async revisePurposeOptional(w) {
    const d = await disclosed(w); const r = await w.send(w.doc(w.manager, U("revise", "0.3"), { entryId: d.id, expectedVersion: 1, content: text("x"), reason: "r" }));
    assert.equal(code(r), "malformedRequest");
  },
  async reviseRejectedAllowed(w) {
    const d = await disclosed(w, WRITE); assert.ok(answered(await confirm(w, { entryId: d.id, disposition: "rejected" }), "confirm", "0.1"));
    assert.ok(isDenied(await revise(w, { ref: d.ref, accessToken: d.token }, w.client)), "a Context Client may not revise a rejected version (question 9)");
  },
  async reviseNoWriteScope(w) { const d = await disclosed(w); assert.ok(isDenied(await revise(w, { ref: d.ref, accessToken: d.token }, w.client))); },
  async withdrawKeepsActive(w) {
    const d = await disclosed(w); const r = (await withdraw(w, { entryId: d.id }))!; assert.equal(r.payload.status, "deleted");
    assert.equal((await get(w, { entryId: d.id }))!.payload.entry.record.status, "deleted");
  },
  async withdrawRepeatFails(w) {
    const d = await disclosed(w); await withdraw(w, { entryId: d.id });
    const r = (await withdraw(w, { entryId: d.id }))!; assert.equal(r.payload.status, "deleted", "a repeated withdrawal succeeds (question 10)");
  },
  async withdrawHardDeletes(w) { const d = await disclosed(w); await withdraw(w, { entryId: d.id }); assert.ok(answered(await get(w, { entryId: d.id }), "get", "0.3"), "a withdrawn entry stays readable to the Management Client"); },
  async withdrawPurposeOptional(w) { const d = await disclosed(w); assert.equal(code(await w.send(w.doc(w.manager, U("withdraw", "0.3"), { entryId: d.id, reason: "r" }))), "malformedRequest"); },
  async withdrawReturnsId(w) {
    const d = await disclosed(w, WRITE); const r = (await withdraw(w, { ref: d.ref, accessToken: d.token }, w.client))!;
    assert.equal(r.payload.ref, d.ref); assert.equal(r.payload.entryId, undefined, "a Context Client gets its ref back, never the id");
  },
  async withdrawNoWriteScope(w) { const d = await disclosed(w); assert.ok(isDenied(await withdraw(w, { ref: d.ref, accessToken: d.token }, w.client))); },
  async confirmAnyone(w) { const d = await disclosed(w); assert.ok(isDenied(await confirm(w, { entryId: d.id }, w.client))); assert.equal((await get(w, { entryId: d.id }))!.payload.entry.record.provenance.confirmations, undefined); },
  async confirmNoVersionCheck(w) { const d = await disclosed(w); assert.equal(code(await confirm(w, { entryId: d.id, expectedVersion: 2 })), "hcp:versionConflict"); },
  async rejectKeepsActive(w) { const d = await disclosed(w); assert.equal((await confirm(w, { entryId: d.id, disposition: "rejected" }))!.payload.entry.record.status, "deleted"); },
  async confirmAppendsNothing(w) {
    const d = await disclosed(w); const r = (await confirm(w, { entryId: d.id }))!;
    assert.equal(r.payload.entry.record.provenance.confirmations[0].disposition, "confirmed"); assert.equal(r.payload.entry.record.version, 1, "no new version");
    assert.equal((await queried(w, d.token))[0]!.standing.confirmed, true);
  },
  async hardDeleteAnyone(w) { const d = await disclosed(w); assert.ok(isDenied(await hardDelete(w, { entryId: d.id }, w.client))); assert.ok(answered(await get(w, { entryId: d.id }), "get", "0.3")); },
  async hardDeleteKeepsEntry(w) {
    const d = await disclosed(w); assert.equal((await hardDelete(w, { entryId: d.id }))!.payload.hardDeleted, true);
    assert.ok(isDenied(await get(w, { entryId: d.id })), "unrecoverable, never returned again"); assert.equal((await queried(w, d.token)).length, 0);
  },
  async hardDeleteRepeatSucceeds(w) { const d = await disclosed(w); await hardDelete(w, { entryId: d.id }); assert.ok(isDenied(await hardDelete(w, { entryId: d.id })), "an entry that does not exist is permissionDenied"); },
  async hardDeleteActiveOnly(w) { const d = await disclosed(w); await withdraw(w, { entryId: d.id }); assert.ok(answered(await hardDelete(w, { entryId: d.id }), "hard-delete", "0.1"), "an entry in any status may be hard-deleted"); },
  async restrictAnyone(w) { const d = await disclosed(w); assert.ok(isDenied(await restrict(w, { entryId: d.id, permittedPurposes: [OTHER] }, w.client))); assert.equal((await queried(w, d.token)).length, 1); },
  async restrictNoVersionCheck(w) { const d = await disclosed(w); assert.equal(code(await restrict(w, { entryId: d.id, permittedPurposes: [OTHER], expectedVersion: 2 })), "hcp:versionConflict"); assert.equal((await queried(w, d.token)).length, 1); },
  async restrictNullKeepsNarrowing(w) {
    const d = await disclosed(w); await restrict(w, { entryId: d.id, permittedPurposes: [OTHER] });
    const r = (await restrict(w, { entryId: d.id, permittedPurposes: null }))!; assert.equal(r.payload.entry.classification.permittedPurposes, undefined); assert.equal((await queried(w, d.token)).length, 1);
  },
  async restrictEmptyAsNull(w) { const d = await disclosed(w); await restrict(w, { entryId: d.id, permittedPurposes: [] }); assert.equal((await queried(w, d.token)).length, 0, "an empty list permits no purpose"); },
  async setCategoriesAnyone(w) { const d = await disclosed(w); assert.ok(isDenied(await setCategories(w, { entryId: d.id, categories: ["work_context"] }, w.client))); assert.equal((await queried(w, d.token)).length, 1); },
  async setCategoriesNoVersionCheck(w) { const d = await disclosed(w); assert.equal(code(await setCategories(w, { entryId: d.id, categories: ["work_context"], expectedVersion: 2 })), "hcp:versionConflict"); },
  async setCategoriesAppends(w) { const d = await disclosed(w); assert.deepEqual((await setCategories(w, { entryId: d.id, categories: ["work_context"] }))!.payload.entry.classification.categories, ["work_context"]); },
};

describe("the reference HCP provider: the entries/* tasks (docs/43)", () => {
  it("every entry mutant has a probe and a description that cites its rule", () => {
    assert.deepEqual(Object.keys(PROBES).sort(), [...HCP_ENTRY_MUTANT_IDS].sort());
    for (const m of HCP_ENTRY_MUTANT_IDS) assert.match(HCP_ENTRY_MUTANTS[m], /\((?:[A-Z]{3}[ ,]|GET|HCP|entries\/|QRY|CRT|REV|WDR|CNF|HDL|RPU|SCT)/, m);
  });
  for (const m of HCP_ENTRY_MUTANT_IDS) {
    it(`${m}: the oracle satisfies the probe`, async () => { await PROBES[m](await World.make()); });
    it(`${m}: the mutant fails the probe`, async () => { await assert.rejects(async () => PROBES[m](await World.make([m])), m); });
  }

  it("the older versions are served: get 0.1 under a token, get/revise/withdraw 0.2 by the Management Client with no token, revise and withdraw 0.1 under a write grant", async () => {
    const w = await World.make(); const d = await disclosed(w, WRITE);
    assert.ok(answered(await get(w, { ref: d.ref, purpose: PURPOSE, accessToken: d.token }, w.client, "0.1"), "get", "0.1"));
    assert.ok(answered(await get(w, { entryId: d.id, purpose: PURPOSE }, w.manager, "0.2"), "get", "0.2"), "0.2: the Management Client's tokenless read");
    assert.ok(answered(await revise(w, { entryId: d.id }, w.manager, "0.2"), "revise", "0.2"));
    assert.ok(answered(await revise(w, { ref: d.ref, accessToken: d.token, expectedVersion: 2 }, w.client, "0.1"), "revise", "0.1"));
    assert.ok(answered(await withdraw(w, { ref: d.ref, accessToken: d.token }, w.client, "0.1"), "withdraw", "0.1"));
    assert.ok(answered(await withdraw(w, { entryId: d.id }, w.manager, "0.2"), "withdraw", "0.2"));
    assert.equal(code(await get(w, { entryId: d.id }, w.manager, "0.4")), "unsupportedVersion");
  });
  it("a token that was revoked is hcp:invalidToken on get, revise and withdraw, and a Context Client token on a governance task is permissionDenied", async () => {
    const w = await World.make(); const d = await disclosed(w, WRITE); const g = (await w.send(w.doc(w.manager, HCP_URI.grantList, {})))!.payload.grants[0].grantId as string;
    assert.ok(isDenied(await confirm(w, { entryId: d.id, accessToken: d.token }, w.client)), "a Context Client's token is not a Management Client's");
    assert.ok(isDenied(await hardDelete(w, { entryId: d.id, accessToken: d.token }, w.client)));
    await w.revoke(g);
    assert.equal(code(await get(w, { ref: d.ref, purpose: PURPOSE, accessToken: d.token }, w.client)), "hcp:invalidToken");
    assert.equal(code(await revise(w, { ref: d.ref, accessToken: d.token }, w.client)), "hcp:invalidToken");
    assert.equal(code(await withdraw(w, { ref: d.ref, accessToken: d.token }, w.client)), "hcp:invalidToken");
  });
  it("a token presented by a client other than its holder is permissionDenied on get; a ref names an entry only under a grant (the Management Client's ref is permissionDenied)", async () => {
    const w = await World.make(); const d = await disclosed(w);
    assert.ok(isDenied(await get(w, { ref: d.ref, purpose: PURPOSE, accessToken: d.token }, w.other)), "token binding (question 22)");
    assert.ok(isDenied(await get(w, { ref: d.ref })), "no token, so no ref");
  });
  it("model-inferred entries need a confidence (entries/create)", async () => {
    const w = await World.make(); const e = ENTRY("x"); (e.assertion as Doc).declarationType = "model-inferred";
    assert.equal(code(await w.send(w.doc(w.manager, HCP_URI.entriesCreate, e))), "malformedRequest");
  });
  it("every response the oracle gives validates against the vendored response schema of its task", async () => {
    const w = await World.make(); const d = await disclosed(w, WRITE);
    const check = (r: Doc | null): void => {
      assert.ok(r !== null && r.type !== HCP_URI.error, JSON.stringify(r?.payload)); const uri = String(r.type).replace(/#response$/, "");
      assert.deepEqual(payloadErrors(hcpTaskFor(uri)!, "response", r.payload), [], uri);
    };
    check(await get(w, { entryId: d.id })); check(await get(w, { ref: d.ref, purpose: PURPOSE, accessToken: d.token }, w.client));
    check(await revise(w, { entryId: d.id })); check(await revise(w, { ref: d.ref, accessToken: d.token, expectedVersion: 2 }, w.client));
    check(await confirm(w, { entryId: d.id, expectedVersion: 3 })); check(await restrict(w, { entryId: d.id, permittedPurposes: [PURPOSE], expectedVersion: 3 }));
    check(await setCategories(w, { entryId: d.id, categories: ["preferences"], expectedVersion: 3 }));
    check(await withdraw(w, { entryId: d.id })); check(await withdraw(w, { ref: d.ref, accessToken: d.token }, w.client)); check(await hardDelete(w, { entryId: d.id }));
    check(await w.send(w.doc(w.manager, HCP_URI.entriesCreate, ENTRY("another"))));
  });
});
