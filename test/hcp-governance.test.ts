// SPDX-License-Identifier: Apache-2.0
// The governance tasks of the reference HCP provider (docs/45): directives, rules, context sources, the Management Client and delegations. A model probe for every tranche 4 mutant
// (HCP_T4_MUTANT_IDS): each probe passes on the oracle and fails on the mutant that breaks its rule. The probes build their own documents (not the VTI adapter's), so the oracle and the
// VTI row cannot agree by construction. Never a statement about a platform, never a conformance count.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_GOV_MUTANTS, HCP_RN_MUTANTS } from "../src/adapters/reference/hcp-governance.ts";
import { HCP_T4_MUTANT_IDS, HCP_URI, hcpUri } from "../src/adapters/reference/hcp-provider.ts";
import type { HcpProviderMutant } from "../src/adapters/reference/hcp-provider.ts";
import { hcpTaskFor } from "../src/hcp/catalog.ts";
import { payloadErrors } from "../src/hcp/validate.ts";
import { PURPOSE, World, code, isDenied } from "./hcp-world.ts";
import type { Doc } from "./hcp-world.ts";

type Who = { did: string; sign: any };
const U = (slug: string): string => hcpUri(`hcp/${slug}`, "0.1");
const AR = U("audit/read");
const send = (w: World, slug: string, payload: Doc, as: Who = w.manager): Promise<Doc | null> => w.send(w.doc(as, U(slug), payload));
const ok = (r: Doc | null, slug: string): Doc => { assert.ok(r !== null && r.type === `${U(slug)}#response`, `${slug}: ${JSON.stringify(r?.payload)}`); return r.payload; };
const DIRECTIVE = { action: "share", effect: "deny", text: "Never pass my context to another agent." };
const RULE = { operators: ["ads.example"], categories: ["health_context"] };
const setDirective = async (w: World, o: Doc = {}): Promise<Doc> => ok(await send(w, "directives/set", { ...DIRECTIVE, ...o }), "directives/set").directive;
const setRule = async (w: World, o: Doc = {}): Promise<Doc> => ok(await send(w, "rules/set", { ...RULE, ...o }), "rules/set").rule;
const listDirectives = async (w: World): Promise<Doc[]> => ok(await send(w, "directives/list", {}), "directives/list").directives;
const listRules = async (w: World): Promise<Doc[]> => ok(await send(w, "rules/list", {}), "rules/list").rules;
const events = async (w: World, eventType: string): Promise<Doc[]> => ok(await w.send(w.doc(w.manager, AR, { eventType })), "audit/read").events;
/** A grant, an entry written by the Management Client, and a query by the Context Client: the token, the grant and the query's directives. */
async function fixture(w: World): Promise<{ token: string; grantId: string }> {
  const g = await w.grant(); await w.create(); w.t += 2000; return { token: g.token, grantId: g.grantId };
}
const queryDirectives = async (w: World, token: string): Promise<Doc[]> => { w.t += 2000; return ((await w.query(token))!.payload.directives as Doc[]); };
const entryOf = async (w: World): Promise<string> => (await w.create())!.payload.entry.id as string;
const sources = async (w: World): Promise<Doc[]> => ok(await send(w, "context-sources/get", {}), "context-sources/get").sources;
const GENERAL = { contextId: "general", prefixes: [], defaultCategory: "general_preferences" };
const set = (w: World, s: Doc[], as: Who = w.manager): Promise<Doc | null> => send(w, "context-sources/set", { sources: s }, as);
const clear = async (w: World): Promise<Doc> => ok(await set(w, []), "context-sources/set");
const mcSet = (w: World, p: Doc, as: Who = w.manager): Promise<Doc | null> => send(w, "management-client/set", p, as);
const unconfigure = async (w: World): Promise<void> => { await w.oracle.ctl("hcp/configure", { managementClient: null }); };
const DELEGATION = (o: Doc = {}): Doc => ({ delegationId: "urn:uuid:2e4a6c8d-0f1b-4d3e-b5a7-9c1e3a5c7e08", ...o });
const seedDelegation = async (w: World, o: Doc = {}): Promise<string> => { const d = DELEGATION(o); await w.oracle.ctl("hcp/configure", { managementClient: w.manager.did, delegations: [d] }); return d.delegationId as string; };
const listDelegations = async (w: World, status?: string): Promise<Doc[]> => ok(await send(w, "delegations/list", status === undefined ? {} : { status }), "delegations/list").delegations;
const ATTESTED = { method: "attested", description: "Checked by the Authorization Service.", establishedBy: "https://auth.example", establishedAt: "2026-01-01T00:00:00Z" };

const PROBES: Record<Exclude<(typeof HCP_T4_MUTANT_IDS)[number], keyof typeof HCP_RN_MUTANTS>, (w: World) => Promise<void>> = {
  // ---- who may call ----
  async directiveSetAnyone(w) { assert.ok(isDenied(await send(w, "directives/set", DIRECTIVE, w.client))); assert.equal((await listDirectives(w)).length, 0); },
  async directiveListAnyone(w) { await setDirective(w); assert.ok(isDenied(await send(w, "directives/list", {}, w.client))); },
  async directiveRemoveAnyone(w) { const d = await setDirective(w); assert.ok(isDenied(await send(w, "directives/remove", { directiveId: d.directiveId }, w.client))); assert.equal((await listDirectives(w)).length, 1); },
  async ruleSetAnyone(w) { assert.ok(isDenied(await send(w, "rules/set", RULE, w.client))); assert.equal((await listRules(w)).length, 0); },
  async ruleListAnyone(w) { await setRule(w); assert.ok(isDenied(await send(w, "rules/list", {}, w.client))); },
  async ruleRemoveAnyone(w) { const r = await setRule(w); assert.ok(isDenied(await send(w, "rules/remove", { ruleId: r.ruleId }, w.client))); assert.equal((await listRules(w)).length, 1); },
  async governanceTokenAuthorizes(w) {
    const f = await fixture(w);
    assert.ok(isDenied(await send(w, "directives/set", { ...DIRECTIVE, accessToken: f.token }, w.client)));
    assert.ok(isDenied(await send(w, "rules/set", { ...RULE, accessToken: f.token }, w.client)));
    assert.equal((await listDirectives(w)).length + (await listRules(w)).length, 0);
  },
  // ---- what a directive and a rule hold ----
  async directiveNotStored(w) { const d = await setDirective(w); assert.deepEqual((await listDirectives(w)).map((x) => x.directiveId), [d.directiveId]); },
  async directiveSetByWrong(w) { const d = await setDirective(w); assert.equal(d.setBy, "context-subject"); assert.match(String(d.directiveId), /^urn:uuid:/); },
  async directiveRemoveKeeps(w) { const d = await setDirective(w); ok(await send(w, "directives/remove", { directiveId: d.directiveId }), "directives/remove"); assert.equal((await listDirectives(w)).length, 0); },
  async directiveRemoveUnknownOk(w) {
    assert.ok(isDenied(await send(w, "directives/remove", { directiveId: "urn:uuid:11111111-1111-4111-8111-111111111111" })));
    const d = await setDirective(w); ok(await send(w, "directives/remove", { directiveId: d.directiveId }), "directives/remove"); assert.ok(isDenied(await send(w, "directives/remove", { directiveId: d.directiveId })));
  },
  async ruleNotStored(w) { const r = await setRule(w); assert.deepEqual((await listRules(w)).map((x) => x.ruleId), [r.ruleId]); },
  async ruleEffectNotDeny(w) { assert.equal((await setRule(w)).effect, "deny"); },
  async ruleRemoveKeeps(w) { const r = await setRule(w); ok(await send(w, "rules/remove", { ruleId: r.ruleId }), "rules/remove"); assert.equal((await listRules(w)).length, 0); },
  async ruleRemoveUnknownOk(w) {
    assert.ok(isDenied(await send(w, "rules/remove", { ruleId: "urn:uuid:11111111-1111-4111-8111-111111111111" })));
    const r = await setRule(w); ok(await send(w, "rules/remove", { ruleId: r.ruleId }), "rules/remove"); assert.ok(isDenied(await send(w, "rules/remove", { ruleId: r.ruleId })));
  },
  async ruleNeitherAccepted(w) { assert.equal(code(await send(w, "rules/set", { categories: ["health_context"] })), "malformedRequest"); assert.equal((await listRules(w)).length, 0); },
  // ---- delivery ----
  async directiveNotDelivered(w) { const f = await fixture(w); const d = await setDirective(w); assert.deepEqual((await queryDirectives(w, f.token)).map((x) => x.directiveId), [d.directiveId]); },
  async directiveRemovedStillDelivered(w) {
    const f = await fixture(w); const d = await setDirective(w); ok(await send(w, "directives/remove", { directiveId: d.directiveId }), "directives/remove");
    assert.deepEqual(await queryDirectives(w, f.token), []);
  },
  async directiveCategoryIgnored(w) {
    const f = await fixture(w); const mine = await setDirective(w, { categories: ["preferences"] }); await setDirective(w, { categories: ["health_context"] });
    assert.deepEqual((await queryDirectives(w, f.token)).map((x) => x.directiveId), [mine.directiveId]);
  },
  async directiveNotInReadOwn(w) {
    const f = await fixture(w); const d = await setDirective(w);
    assert.deepEqual(((await w.send(w.doc(w.client, HCP_URI.grantReadOwn, { accessToken: f.token })))!.payload.directives as Doc[]).map((x) => x.directiveId), [d.directiveId]);
  },
  // ---- audit events ----
  async auditSkipsDirectiveSet(w) { await setDirective(w); assert.equal((await events(w, "directive.set")).length, 1); },
  async auditSkipsDirectiveRemoved(w) { const d = await setDirective(w); ok(await send(w, "directives/remove", { directiveId: d.directiveId }), "directives/remove"); assert.equal((await events(w, "directive.removed")).length, 1); },
  async auditSkipsRuleSet(w) { await setRule(w); assert.equal((await events(w, "rule.set")).length, 1); },
  async auditSkipsRuleRemoved(w) { const r = await setRule(w); ok(await send(w, "rules/remove", { ruleId: r.ruleId }), "rules/remove"); assert.equal((await events(w, "rule.removed")).length, 1); },
  // ---- the events of the entries/* governance tasks ----
  async auditSkipsConfirmed(w) { const e = await entryOf(w); ok(await send(w, "entries/confirm", { entryId: e, disposition: "confirmed", expectedVersion: 1 }), "entries/confirm"); assert.equal((await events(w, "context.confirmed")).length, 1); },
  async auditSkipsHardDeleted(w) { const e = await entryOf(w); ok(await send(w, "entries/hard-delete", { entryId: e }), "entries/hard-delete"); assert.equal((await events(w, "context.hardDeleted")).length, 1); },
  async auditSkipsRestricted(w) { const e = await entryOf(w); ok(await send(w, "entries/restrict-purposes", { entryId: e, permittedPurposes: [PURPOSE], expectedVersion: 1 }), "entries/restrict-purposes"); assert.equal((await events(w, "context.restricted")).length, 1); },
  async auditSkipsRecategorized(w) { const e = await entryOf(w); ok(await send(w, "entries/set-categories", { entryId: e, categories: ["work_context"], expectedVersion: 1 }), "entries/set-categories"); assert.equal((await events(w, "context.recategorized")).length, 1); },
  // ---- context sources ----
  async csGetAnyone(w) { assert.ok(isDenied(await send(w, "context-sources/get", {}, w.client))); assert.equal((await sources(w)).length, 1); },
  async csSetAnyone(w) { assert.ok(isDenied(await set(w, [], w.client))); assert.equal((await sources(w)).length, 1); },
  async csTooManyAccepted(w) { const r = await set(w, [GENERAL, { ...GENERAL, contextId: "work" }]); assert.equal(code(r), "hcp/context-sources/set:tooManySources"); assert.equal(r!.payload.details.maxSources, 1); },
  async csUnknownContextAccepted(w) { const r = await set(w, [{ ...GENERAL, contextId: "no-such-context" }]); assert.equal(code(r), "hcp/context-sources/set:unknownContext"); assert.equal(r!.payload.details.contextId, "no-such-context"); },
  async csDuplicatePrefixAccepted(w) {
    const row = { prefix: "a/", category: "general_preferences" };
    const r = await set(w, [{ ...GENERAL, prefixes: [row, row] }]); assert.equal(code(r), "hcp/context-sources/set:invalidMap"); assert.equal(r!.payload.details.reason, "duplicatePrefix");
  },
  async csFallbackExcludedAccepted(w) {
    const r = await set(w, [{ ...GENERAL, excludedPrefixes: ["hcp/"] }]); assert.equal(code(r), "hcp/context-sources/set:invalidMap"); assert.equal(r!.payload.details.reason, "fallbackExcluded");
    assert.deepEqual(await sources(w), [GENERAL]);
  },
  async csSameSettingChanged(w) { assert.equal(ok(await set(w, await sources(w)), "context-sources/set").changed, false); },
  async csPreviousOmitted(w) { assert.deepEqual((await clear(w)).previous, ["general"]); },
  async csClearKeepsEntries(w) { const f = await fixture(w); await clear(w); w.t += 2000; assert.deepEqual((await w.query(f.token))!.payload.entries, []); },
  async csClearDeletes(w) {
    const f = await fixture(w); await clear(w); ok(await set(w, [GENERAL]), "context-sources/set"); w.t += 2000;
    assert.equal(((await w.query(f.token))!.payload.entries as Doc[]).length, 1, "moving back restores the entry");
  },
  async csClearedCreateAllowed(w) { await clear(w); assert.ok(isDenied(await w.create())); },
  // ---- the Management Client ----
  async mcGetAnyone(w) { assert.ok(isDenied(await send(w, "management-client/get", {}, w.client))); ok(await send(w, "management-client/get", {}), "management-client/get"); },
  async mcSetAnyone(w) { await unconfigure(w); assert.ok(isDenied(await mcSet(w, { did: w.client.did }, w.client))); },
  async mcSetIgnoresConfig(w) { const r = await mcSet(w, { did: w.manager.did }); assert.equal(code(r), "hcp/management-client/set:fixedByProvider"); assert.equal(r!.payload.details.current, w.manager.did); },
  async mcGetSourceWrong(w) { const r = ok(await send(w, "management-client/get", {}), "management-client/get"); assert.equal(r.source, "config"); assert.equal(r.managementClient, w.manager.did); assert.deepEqual(r.keys, [{ did: w.manager.did, addedAt: null, addedBy: null }]); },
  async mcMixedMembersAccepted(w) { assert.equal(code(await mcSet(w, { action: "add", did: w.manager.did, replace: true })), "malformedRequest"); },
  async mcNotEligibleAccepted(w) { await unconfigure(w); const r = await mcSet(w, { did: w.client.did }); assert.equal(code(r), "hcp/management-client/set:notEligible"); },
  async mcSameValueChanged(w) {
    await unconfigure(w); assert.equal(ok(await mcSet(w, { did: w.manager.did }), "management-client/set").changed, true);
    const again = ok(await mcSet(w, { did: w.manager.did }), "management-client/set"); assert.equal(again.changed, false); assert.equal(again.source, "store");
  },
  async mcLastKeyRemoved(w) { await unconfigure(w); ok(await mcSet(w, { did: w.manager.did }), "management-client/set"); assert.equal(code(await mcSet(w, { action: "remove", did: w.manager.did })), "hcp/management-client/set:lastKey"); },
  async mcPrimaryNotListedAccepted(w) { await unconfigure(w); ok(await mcSet(w, { did: w.manager.did }), "management-client/set"); assert.equal(code(await mcSet(w, { action: "primary", did: w.client.did })), "hcp/management-client/set:notListed"); },
  async mcCancelNothingAccepted(w) { await unconfigure(w); ok(await mcSet(w, { did: w.manager.did }), "management-client/set"); assert.equal(code(await mcSet(w, { action: "cancelRemoval", did: w.manager.did })), "hcp/management-client/set:noPendingRemoval"); },
  async mcSetByUnlisted(w) {
    await unconfigure(w); w.oracle.model.registerAdmin(w.other.did); ok(await mcSet(w, { did: w.manager.did }), "management-client/set");
    const r = await mcSet(w, { did: w.other.did, replace: true }, w.other); assert.equal(code(r), "hcp/management-client/set:alreadySet"); assert.equal(r!.payload.details.current, w.manager.did);
  },
  // ---- delegations ----
  async dlgListAnyone(w) { await seedDelegation(w); assert.ok(isDenied(await send(w, "delegations/list", {}, w.client))); assert.equal((await listDelegations(w)).length, 1); },
  async dlgEndAnyone(w) { const id = await seedDelegation(w); assert.ok(isDenied(await send(w, "delegations/end", { delegationId: id }, w.client))); assert.equal((await listDelegations(w)).length, 1); },
  async dlgEndUnknownOk(w) { await seedDelegation(w); assert.ok(isDenied(await send(w, "delegations/end", { delegationId: "urn:uuid:11111111-1111-4111-8111-111111111111" }))); },
  async dlgSubjectEndsAny(w) { const id = await seedDelegation(w, { basis: ATTESTED }); assert.ok(isDenied(await send(w, "delegations/end", { delegationId: id }))); assert.equal((await listDelegations(w)).length, 1); },
  async dlgEndKeepsGrants(w) {
    const id = await seedDelegation(w, { grantsUnder: true }); const g = await w.grant(); ok(await send(w, "delegations/end", { delegationId: id }), "delegations/end");
    const own = await w.send(w.doc(w.client, HCP_URI.grantReadOwn, { accessToken: g.token })); assert.equal(code(own), "hcp:invalidToken");
    const listed = ok(await w.send(w.doc(w.manager, HCP_URI.grantList, { status: "expired" })), "grants/list").grants as Doc[]; assert.deepEqual(listed.map((x) => x.grantId), [g.grantId]);
  },
  async dlgEndNoNotice(w) {
    const id = await seedDelegation(w, { grantsUnder: true }); const f = await fixture(w); await queryDirectives(w, f.token); ok(await send(w, "delegations/end", { delegationId: id }), "delegations/end");
    assert.equal((await w.inbox(w.client.did)).filter((d) => d.type === HCP_URI.grantRevoked).length, 1);
  },
  async dlgNoticeReasonWrong(w) {
    const id = await seedDelegation(w, { grantsUnder: true }); const f = await fixture(w); await queryDirectives(w, f.token); ok(await send(w, "delegations/end", { delegationId: id }), "delegations/end");
    assert.equal((await w.inbox(w.client.did)).find((d) => d.type === HCP_URI.grantRevoked)!.payload.reason, "delegation-ended");
  },
  async dlgEndNoAudit(w) { const id = await seedDelegation(w); ok(await send(w, "delegations/end", { delegationId: id }), "delegations/end"); assert.equal((await events(w, "delegation.ended")).length, 1); },
  async dlgEndedReasonWrong(w) {
    const id = await seedDelegation(w); ok(await send(w, "delegations/end", { delegationId: id }), "delegations/end");
    const ended = (await listDelegations(w, "ended"))[0]!; assert.equal(ended.ended.reason, "ended-by-subject");
  },
  async dlgListIgnoresStatus(w) { const id = await seedDelegation(w); ok(await send(w, "delegations/end", { delegationId: id }), "delegations/end"); assert.deepEqual(await listDelegations(w), []); },
  async dlgListHidesEnded(w) { const id = await seedDelegation(w); ok(await send(w, "delegations/end", { delegationId: id }), "delegations/end"); assert.equal((await listDelegations(w, "ended")).length, 1); },
};

describe("the reference HCP provider: the governance tasks (docs/45)", () => {
  it("every tranche 4 mutant has a probe, and each description cites its rule", () => {
    assert.deepEqual(Object.keys(PROBES).sort(), [...HCP_T4_MUTANT_IDS].sort());
    for (const [m, d] of Object.entries(HCP_GOV_MUTANTS)) assert.match(d, /\((?:DIS|DIL|DIR|RUS|RUL|RUR|CSS|CSG|MCS|MCG|DLL|DLE|HCP|entries\/)/, m);
  });
  for (const m of HCP_T4_MUTANT_IDS) {
    it(`${m}: the oracle satisfies the probe`, async () => { await PROBES[m]!(await World.make()); });
    it(`${m}: the mutant fails the probe`, async () => { await assert.rejects(async () => PROBES[m]!(await World.make([m as HcpProviderMutant])), m); });
  }
  it("a version of a governance family the provider does not serve is unsupportedVersion", async () => {
    const w = await World.make();
    for (const slug of ["directives/set", "rules/list", "context-sources/get", "management-client/set", "delegations/end"]) assert.equal(code(await w.send(w.doc(w.manager, hcpUri(`hcp/${slug}`, "0.2"), {}))), "unsupportedVersion", slug);
  });
  it("every governance answer validates against the vendored response schema of its task", async () => {
    const w = await World.make(); const d = await setDirective(w); const r = await setRule(w); await seedDelegation(w);
    const answers = [await send(w, "directives/set", DIRECTIVE), await send(w, "directives/list", {}), await send(w, "rules/set", RULE), await send(w, "rules/list", {}), await send(w, "context-sources/get", {}), await set(w, [GENERAL]),
      await send(w, "management-client/get", {}), await send(w, "delegations/list", {}), await send(w, "directives/remove", { directiveId: d.directiveId }), await send(w, "rules/remove", { ruleId: r.ruleId })];
    for (const a of answers) {
      assert.ok(a !== null && a.type !== HCP_URI.error, JSON.stringify(a?.payload)); const uri = String(a.type).replace(/#response$/, "");
      assert.deepEqual(payloadErrors(hcpTaskFor(uri)!, "response", a.payload), [], uri);
    }
    await unconfigure(w);
    const first = await mcSet(w, { did: w.manager.did }); assert.deepEqual(payloadErrors(hcpTaskFor(U("management-client/set"))!, "response", first!.payload), []);
    void PURPOSE;
  });
});
