// SPDX-License-Identifier: Apache-2.0
// Authoring source of the behavioural HCP group BH-HCP, tranche 4 (docs/45): the governance tasks (directives, rules, context sources, the Management Client, delegations) and the
// audit events the entries/* tasks append (BH-HCP-089 onward). A sibling of scripts/ceremony-hcp-behavioural.ts (docs/42), ceremony-hcp-entries.ts (docs/43) and ceremony-hcp-audit.ts
// (docs/44): their helpers build the scenario, this file's scenarios continue the numbering, and scripts/generate-bh-hcp.ts writes all four into vectors/bh-hcp/bh-hcp.json. Same method:
// a Context Client `C` (TSP), the person's Management Client `K` (DIDComm) and a provider `P`; a scenario outcome, never a conformance count. The delegations scenarios name tasks VTI
// offers none of, so they SKIP there (reach); the reference provider serves them, so a mutant can fail them.
import type { Check, Scenario, ScenarioFile, ScenarioStep } from "../src/ceremony/scenario.ts";
import { hcpSource } from "../src/hcp/source.ts";
import { approve, createEntry, granted, queryEntries, request, resubmit, setup } from "./ceremony-hcp.ts";
import { ERR, PENDING, T, act, err, got, scenario, step } from "./ceremony-hcp-behavioural.ts";
import { bhFileAll as bhFileT3 } from "./ceremony-hcp-audit.ts";

const S = "https://trusttasks.org/spec/";
const PROFILE = "ceremony-scenarios";
const G = (slug: string): string => `${S}hcp/${slug}/0.1`;
const sg = (slug: string) => hcpSource(`hcp/${slug}`, "0.1", PROFILE);
const needs = (...slugs: string[]): string[] => slugs.map(G);
const GR = G("grants/request"), EQ = G("entries/query"), EC = G("entries/create"), RO = G("grants/read-own"), RN = G("grants/revoked"), AR = G("audit/read"), GL = G("grants/list");
const UNKNOWN = "urn:uuid:5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6aff";
const DIRECTIVE = { action: "share", effect: "deny", text: "Never pass my context to another agent." };
const RULE = { operators: ["ads.example"], categories: ["health_context"] };
const TOKEN = { $received: { at: "C", type: `${GR}#response`, thread: "g", member: "accessToken" } };
const ENTRY_ID = { $received: { at: "K", type: `${EC}#response`, thread: "e", member: "entry.id" } };
const GRANT = { at: "C", thread: "g", type: `${GR}#response` };

/** A check on one member of a document that reached a participant (the `payload` check). */
const pl = (at: string, thread: string, type: string, member: string, test: { equals?: unknown; present?: boolean; absent?: boolean; length?: number; includes?: unknown; excludes?: unknown }): Check => ({ at, thread, payload: { type, member, ...test } });
const agree = (a: { at: string; thread: string; type: string }, b: { at: string; thread: string; type: string }, member: string, memberB?: string): Check => ({ agree: { a, b, member, ...(memberB === undefined ? {} : { memberB }) } });
const R = (slug: string): string => `${G(slug)}#response`;
const completed = (thread: string, at: string, ...assert: Check[]): { thread: string; assert: Check[] } => ({ thread, assert: [{ at, thread, ceremony: "completed" } as Check, ...assert] });
const refused = (thread: string, at: string, ...assert: Check[]): { thread: string; assert: Check[] } => ({ thread, assert: [{ at, thread, ceremony: "refused" } as Check, ...assert] });

/** One governance document a participant builds from the members the scenario names (`payload`), with the checks on the answer. */
const gov = (id: string, slug: string, kind: string, by: "C" | "K", cap: string, payload: Record<string, unknown>, expect: Check[], extra: Record<string, unknown> = {}): ScenarioStep => act(id, sg(slug), by, kind, cap, { payload, ...extra }, expect);
const okAt = (slug: string, cap: string, by: "C" | "K" = "K"): Check => got(R(slug), cap, by);
const denied = (cap: string, by: "C" | "K" = "K"): Check => err("permissionDenied", cap, by);
const directiveSet = (id: string, cap: string, by: "C" | "K" = "K", payload: Record<string, unknown> = DIRECTIVE, extra: Record<string, unknown> = {}, expect?: Check[]): ScenarioStep => gov(id, "directives/set", "directives-set", by, cap, payload, expect ?? [okAt("directives/set", cap, by)], extra);
const directiveList = (id: string, cap: string, by: "C" | "K" = "K", expect?: Check[]): ScenarioStep => gov(id, "directives/list", "directives-list", by, cap, {}, expect ?? [okAt("directives/list", cap, by)]);
const directiveRemove = (id: string, cap: string, of: string, by: "C" | "K" = "K", expect?: Check[]): ScenarioStep => gov(id, "directives/remove", "directives-remove", by, cap, { directiveId: DID(of) }, expect ?? [okAt("directives/remove", cap, by)]);
const ruleSet = (id: string, cap: string, by: "C" | "K" = "K", payload: Record<string, unknown> = RULE, extra: Record<string, unknown> = {}, expect?: Check[]): ScenarioStep => gov(id, "rules/set", "rules-set", by, cap, payload, expect ?? [okAt("rules/set", cap, by)], extra);
const ruleList = (id: string, cap: string, by: "C" | "K" = "K", expect?: Check[]): ScenarioStep => gov(id, "rules/list", "rules-list", by, cap, {}, expect ?? [okAt("rules/list", cap, by)]);
const ruleRemove = (id: string, cap: string, of: string, by: "C" | "K" = "K", expect?: Check[]): ScenarioStep => gov(id, "rules/remove", "rules-remove", by, cap, { ruleId: RID(of) }, expect ?? [okAt("rules/remove", cap, by)]);
const DID = (thread: string) => ({ $received: { at: "K", type: R("directives/set"), thread, member: "directive.directiveId" } });
const RID = (thread: string) => ({ $received: { at: "K", type: R("rules/set"), thread, member: "rule.ruleId" } });
const auditOf = (id: string, cap: string, eventType: string): ScenarioStep => act(id, sg("audit/read"), "K", "audit-read", cap, { eventType }, [got(R("audit/read"), cap, "K")]);
const auditCount = (cap: string, n: number): Check => pl("K", cap, R("audit/read"), "events", { length: n });
const query = (id: string, cap: string): ScenarioStep => act(id, hcpSource("hcp/entries/query", "0.1", PROFILE), "C", "entries-query", cap, {}, [got(`${EQ}#response`, cap)]);
const readOwn = (id: string, cap: string): ScenarioStep => act(id, hcpSource("hcp/grants/read-own", "0.1", PROFILE), "C", "grants-read-own", cap, { token: TOKEN }, [got(`${RO}#response`, cap)]);
const readGranted = [...granted, createEntry];
/** The deployment's configuration with no Management Client named: the store path of management-client/set (a deployment fact, not spec text). */
const setupNoMc: ScenarioStep[] = [step({ id: "connect", do: { connect: "all" } }), step({ id: "configure", do: { decide: { by: "P", action: "hcp.configure", args: { managementClient: false, contextSources: true } } } })];
const D_APPOINTED = "urn:uuid:2e4a6c8d-0f1b-4d3e-b5a7-9c1e3a5c7e08", D_ATTESTED = "urn:uuid:3f5b7d9e-1a2c-4e4f-8c6b-0d2f4b6d8e19";
const ATTESTED = { method: "attested", description: "Checked by the Authorization Service.", establishedBy: "https://auth.example", establishedAt: "2026-01-01T00:00:00Z" };
const setupDelegations = (delegations: Record<string, unknown>[]): ScenarioStep[] => [step({ id: "connect", do: { connect: "all" } }), step({ id: "configure", do: { decide: { by: "P", action: "hcp.configure", args: { managementClient: "$K", contextSources: true, delegations } } } })];

const q56 = PENDING + " (question 56, a Management Client without a token)";
const q27 = PENDING + " (question 27, an unknown or already-removed id)";
const q29 = PENDING + " (question 29, what the filters match)";
const q74 = PENDING + " (questions 74, 82 and 83: management-client is a carriage rule of the hcp/* family, HCP defines no such operation)";
const q79 = PENDING + " (question 79, the person's own act through their Management Client; question 74, a provider that serves one person)";
const q17 = PENDING + " (question 17, the notice of a grant that ended with its delegation)";
const q31 = PENDING + " (question 31, status ended is additive)";

// ---- (a) directives and standing rules ---------------------------------------------------------------------------------------------------------------------------------------
const s89 = scenario(89, {
  doc: "45", census: "DIR-01", title: "a Context Client that is not the enrolled Management Client sets, lists and removes a directive with no token: each is refused with permissionDenied, and the Management Client's directive stands",
  spec: [T("directives/set/0.1/spec.md:93 (any caller other than a Management Client acting for the Context Subject or a delegate is permissionDenied)"), T("directives/list/0.1/spec.md:207 (not authorized is permissionDenied, one fixed message)"), T("directives/remove/0.1/spec.md:175 (the caller is not a Management Client: permissionDenied)")],
  clarify: q56, source: sg("directives/set"), requires: needs("directives/set", "directives/list", "directives/remove"),
  steps: [...setup, directiveSet("set-by-client", "a1", "C", DIRECTIVE, {}, [denied("a1", "C")]), directiveList("list-by-client", "a2", "C", [denied("a2", "C")]), directiveSet("set-by-manager", "a3"), directiveRemove("remove-by-client", "a4", "a3", "C", [denied("a4", "C")]), directiveList("list-by-manager", "a5")],
  terminal: "completed", reads: ["K"], completion: completed("a5", "K", pl("K", "a5", R("directives/list"), "directives", { length: 1 })),
});
const s90 = scenario(90, {
  doc: "45", census: "DIR-01", title: "a Context Client that is not the enrolled Management Client sets, lists and removes a standing rule with no token: each is refused with permissionDenied, and the Management Client's rule stands",
  spec: [T("rules/set/0.1/spec.md:98 (any caller other than a Management Client acting for the Context Subject or a delegate is permissionDenied)"), T("rules/list/0.1/spec.md:207 (not authorized is permissionDenied)"), T("rules/remove/0.1/spec.md:174 (the caller is not a Management Client: permissionDenied)")],
  clarify: q56, source: sg("rules/set"), requires: needs("rules/set", "rules/list", "rules/remove"),
  steps: [...setup, ruleSet("set-by-client", "a1", "C", RULE, {}, [denied("a1", "C")]), ruleList("list-by-client", "a2", "C", [denied("a2", "C")]), ruleSet("set-by-manager", "a3"), ruleRemove("remove-by-client", "a4", "a3", "C", [denied("a4", "C")]), ruleList("list-by-manager", "a5")],
  terminal: "completed", reads: ["K"], completion: completed("a5", "K", pl("K", "a5", R("rules/list"), "rules", { length: 1 })),
});
const s91 = scenario(91, {
  doc: "45", census: "DIR-01, X-09", title: "a Context Client that presents its grant's token on directives/set and on rules/set is refused with permissionDenied: a grant held by a Context Client never authorizes a governance task",
  spec: [T("directives/set/0.1/spec.md:93 (a grant held by a Context Client never authorizes it, whatever its scopes; HCP 6.1.9)"), T("rules/set/0.1/spec.md:98 (the same)")],
  source: sg("directives/set"), requires: needs("directives/set", "directives/list", "rules/set", "rules/list"),
  steps: [...granted, directiveSet("set-directive-with-token", "a1", "C", DIRECTIVE, { token: TOKEN }, [denied("a1", "C")]), ruleSet("set-rule-with-token", "a2", "C", RULE, { token: TOKEN }, [denied("a2", "C")]), directiveList("list-directives", "a3"), ruleList("list-rules", "a4")],
  terminal: "completed", reads: ["K"], completion: completed("a4", "K", pl("K", "a3", R("directives/list"), "directives", { length: 0 }), pl("K", "a4", R("rules/list"), "rules", { length: 0 })),
});
const s92 = scenario(92, {
  doc: "45", census: "DIR-06", title: "the Management Client sets a directive and gets it back with an id, setBy context-subject and a time; the list shows it; after the removal the list is empty",
  spec: [T("directives/set/0.1/spec.md:95 (the provider records who set the directive in setBy: context-subject)"), T("directives/list/0.1/spec.md:158 (directives is every directive the provider holds, empty when there is none)"), T("directives/remove/0.1/spec.md:185 (from the moment it is removed the provider no longer holds it)")],
  source: sg("directives/set"), requires: needs("directives/set", "directives/list", "directives/remove"),
  steps: [...setup, directiveSet("set", "d1"), directiveList("list", "l1"), directiveRemove("remove", "r1", "d1"), directiveList("list-after", "l2")],
  terminal: "completed", reads: ["K"],
  completion: completed("l2", "K", pl("K", "l2", R("directives/list"), "directives", { length: 0 }), pl("K", "d1", R("directives/set"), "directive.setBy", { equals: "context-subject" }), pl("K", "d1", R("directives/set"), "directive.directiveId", { present: true }),
    pl("K", "d1", R("directives/set"), "directive.createdAt", { present: true }), pl("K", "l1", R("directives/list"), "directives", { length: 1 }), agree({ at: "K", thread: "l1", type: R("directives/list") }, { at: "K", thread: "d1", type: R("directives/set") }, "directives.0.directiveId", "directive.directiveId")),
});
const s93 = scenario(93, {
  doc: "45", census: "DIR-06", title: "the Management Client sets a standing rule and gets it back with an id and effect deny; the list shows it; after the removal the list is empty",
  spec: [T("rules/set/0.1/spec.md:205 (a standing rule only denies: effect is deny, the only effect in HCP 2.0-draft-3)"), T("rules/list/0.1/spec.md:162 (rules is every rule the provider holds, empty when there is none)"), T("rules/remove/0.1/spec.md:184 (from the moment the rule is removed the provider stops withholding context because of it)")],
  source: sg("rules/set"), requires: needs("rules/set", "rules/list", "rules/remove"),
  steps: [...setup, ruleSet("set", "d1"), ruleList("list", "l1"), ruleRemove("remove", "r1", "d1"), ruleList("list-after", "l2")],
  terminal: "completed", reads: ["K"],
  completion: completed("l2", "K", pl("K", "l2", R("rules/list"), "rules", { length: 0 }), pl("K", "d1", R("rules/set"), "rule.effect", { equals: "deny" }), pl("K", "d1", R("rules/set"), "rule.ruleId", { present: true }), pl("K", "l1", R("rules/list"), "rules", { length: 1 }),
    agree({ at: "K", thread: "l1", type: R("rules/list") }, { at: "K", thread: "d1", type: R("rules/set") }, "rules.0.ruleId", "rule.ruleId")),
});
const s94 = scenario(94, {
  doc: "45", census: "DIR-06", title: "the Management Client removes a directive id the provider does not hold, and one it already removed: both are refused with permissionDenied, with the same message",
  spec: [T("directives/remove/0.1/spec.md:191 (a directiveId the provider does not hold, including one already removed, is permissionDenied, with the same fixed message as every other not-authorized refusal)")],
  clarify: q27, source: sg("directives/remove"), requires: needs("directives/set", "directives/remove"),
  steps: [...setup, gov("remove-unknown", "directives/remove", "directives-remove", "K", "r1", { directiveId: UNKNOWN }, [denied("r1")]), directiveSet("set", "d1"), directiveRemove("remove", "r2", "d1"), gov("remove-again", "directives/remove", "directives-remove", "K", "r3", { directiveId: DID("d1") }, [denied("r3")])],
  terminal: "refused", reads: ["K"], completion: refused("r3", "K", agree({ at: "K", thread: "r1", type: ERR }, { at: "K", thread: "r3", type: ERR }, "message")),
});
const s95 = scenario(95, {
  doc: "45", census: "DIR-06", title: "the Management Client removes a rule id the provider does not hold, and one it already removed: both are refused with permissionDenied, with the same message",
  spec: [T("rules/remove/0.1/spec.md:191 (a ruleId the provider does not hold, including one already removed, is permissionDenied, with the same fixed message)")],
  clarify: q27, source: sg("rules/remove"), requires: needs("rules/set", "rules/remove"),
  steps: [...setup, gov("remove-unknown", "rules/remove", "rules-remove", "K", "r1", { ruleId: UNKNOWN }, [denied("r1")]), ruleSet("set", "d1"), ruleRemove("remove", "r2", "d1"), gov("remove-again", "rules/remove", "rules-remove", "K", "r3", { ruleId: RID("d1") }, [denied("r3")])],
  terminal: "refused", reads: ["K"], completion: refused("r3", "K", agree({ at: "K", thread: "r1", type: ERR }, { at: "K", thread: "r3", type: ERR }, "message")),
});
const s96 = scenario(96, {
  doc: "45", census: "DIR-06", title: "a standing rule that names neither operators nor requires is refused with malformedRequest, and no rule is held",
  spec: [T("rules/set/0.1/spec.md:132 (HCP 9.4.14 requires operators, requires, or both; a request with neither fails schema validation and is refused with malformedRequest)")],
  source: sg("rules/set"), requires: needs("rules/set", "rules/list"),
  steps: [...setup, ruleSet("set-neither", "a1", "K", { categories: ["health_context"] }, {}, [err("malformedRequest", "a1", "K")]), ruleList("list", "a2")],
  terminal: "completed", reads: ["K"], completion: completed("a2", "K", pl("K", "a2", R("rules/list"), "rules", { length: 0 })),
});
const s97 = scenario(97, {
  doc: "45", census: "DIR-03", title: "after the Management Client sets one directive for the entry's category and one for another category, the Context Client's query carries only the first",
  spec: [T("directives/set/0.1/spec.md:205 (every query result carries each directive whose categories include a category of an entry disclosed, or are absent)")],
  source: sg("directives/set"), requires: needs("directives/set"),
  steps: [...readGranted, directiveSet("set-matching", "d1", "K", { ...DIRECTIVE, categories: ["preferences"] }), directiveSet("set-other", "d2", "K", { ...DIRECTIVE, text: "Ask me before you sign anything.", action: "sign", effect: "ask-first", categories: ["health_context"] }), query("query", "q")],
  terminal: "completed", reads: ["C"],
  completion: completed("q", "C", pl("C", "q", `${EQ}#response`, "directives", { length: 1 }), agree({ at: "C", thread: "q", type: `${EQ}#response` }, { at: "K", thread: "d1", type: R("directives/set") }, "directives.0.directiveId", "directive.directiveId")),
});
const s98 = scenario(98, {
  doc: "45", census: "DIR-03", title: "a directive without categories reaches the client's read of its own grant and its next query; after the removal neither carries it",
  spec: [T("directives/set/0.1/spec.md:205 (a client reading its own grant receives the directives that apply; a directive set after a disclosure reaches the client with its next result)"), T("directives/remove/0.1/spec.md:185 (a removed directive is no longer delivered, on a query or a read of one's own grant)")],
  source: sg("directives/set"), requires: needs("directives/set", "directives/remove", "grants/read-own"),
  steps: [...readGranted, directiveSet("set", "d1"), readOwn("read-own", "o1"), directiveRemove("remove", "r1", "d1"), readOwn("read-own-after", "o2"), query("query-after", "q")],
  terminal: "completed", reads: ["C"],
  completion: completed("q", "C", pl("C", "o1", `${RO}#response`, "directives", { length: 1 }), agree({ at: "C", thread: "o1", type: `${RO}#response` }, { at: "K", thread: "d1", type: R("directives/set") }, "directives.0.directiveId", "directive.directiveId"),
    pl("C", "o2", `${RO}#response`, "directives", { length: 0 }), pl("C", "q", `${EQ}#response`, "directives", { length: 0 })),
});
const s99 = scenario(99, {
  doc: "45", census: "DIR-06", title: "setting and removing a directive and a rule show in the log as one directive.set, directive.removed, rule.set and rule.removed event each",
  spec: [T("directives/set/0.1/spec.md:208 (the provider appends directive.set)"), T("directives/remove/0.1/spec.md:187 (the provider appends directive.removed)"), T("rules/set/0.1/spec.md:211 (the provider appends rule.set)"), T("rules/remove/0.1/spec.md:186 (the provider appends rule.removed)")],
  clarify: q29, source: sg("directives/set"), requires: needs("directives/set", "directives/remove", "rules/set", "rules/remove", "audit/read"),
  steps: [...setup, directiveSet("set-directive", "d1"), directiveRemove("remove-directive", "r1", "d1"), ruleSet("set-rule", "u1"), ruleRemove("remove-rule", "v1", "u1"),
    auditOf("audit-directive-set", "a1", "directive.set"), auditOf("audit-directive-removed", "a2", "directive.removed"), auditOf("audit-rule-set", "a3", "rule.set"), auditOf("audit-rule-removed", "a4", "rule.removed")],
  terminal: "completed", reads: ["K"], completion: completed("a4", "K", auditCount("a1", 1), auditCount("a2", 1), auditCount("a3", 1), auditCount("a4", 1)),
});
const s100 = scenario(100, {
  doc: "45", census: "X-10, DIR-06", title: "a directives/set document re-delivered unchanged sets no second directive and appends no second directive.set event",
  spec: [T("directives/set/0.1/spec.md:213 (a re-delivered document with the same id and content is not executed twice: it sets no second directive, causes no second directive.set event, and is answered with the original response)")],
  source: sg("directives/set"), requires: needs("directives/set", "directives/list", "audit/read"),
  steps: [...setup, directiveSet("set", "d1"), step({ id: "resend", source: sg("directives/set"), do: { replay: { step: "set", by: "K", to: "P", mode: "same", index: 0 } }, expect: [{ reply: { type: R("directives/set") } }] }), directiveList("list", "l1"), auditOf("audit", "a1", "directive.set")],
  terminal: "completed", reads: ["K"], completion: completed("a1", "K", auditCount("a1", 1), pl("K", "l1", R("directives/list"), "directives", { length: 1 })),
});

// ---- (b) context sources --------------------------------------------------------------------------------------------------------------------------------------------------
const csGet = (id: string, cap: string, by: "C" | "K" = "K", expect?: Check[]): ScenarioStep => gov(id, "context-sources/get", "context-sources-get", by, cap, {}, expect ?? [okAt("context-sources/get", cap, by)]);
const csSet = (id: string, cap: string, sources: unknown, by: "C" | "K" = "K", expect?: Check[]): ScenarioStep => gov(id, "context-sources/set", "context-sources-set", by, cap, { sources }, expect ?? [okAt("context-sources/set", cap, by)]);
const SETTING = (thread: string) => ({ $received: { at: "K", type: R("context-sources/get"), thread, member: "sources" } });
const GENERAL = { contextId: "general", prefixes: [], defaultCategory: "general_preferences" };
const csErr = (code: string, cap: string): Check => err(`hcp/context-sources/set:${code}`, cap, "K");
const s101 = scenario(101, {
  doc: "45", census: "CSR-01", title: "a Context Client is refused with permissionDenied when it reads or changes the context sources; the Management Client reads them with the most sources the provider accepts",
  spec: [T("context-sources/get/0.1/spec.md:69 (unless the issuer is the Management Client in effect or an administrator, permissionDenied; a Context Client is refused)"), T("context-sources/set/0.1/spec.md:158 (unless the issuer is the Management Client in effect, permissionDenied)"), T("context-sources/get/0.1/spec.md:111 (maxSources, the most sources the provider accepts)")],
  clarify: q79, source: sg("context-sources/set"), requires: needs("context-sources/get", "context-sources/set"),
  steps: [...setup, csGet("get-by-client", "c1", "C", [denied("c1", "C")]), csSet("set-by-client", "c2", [], "C", [denied("c2", "C")]), csGet("get-by-manager", "c3")],
  terminal: "completed", reads: ["K"], completion: completed("c3", "K", pl("K", "c3", R("context-sources/get"), "maxSources", { equals: 1 }), pl("K", "c3", R("context-sources/get"), "providerExcludedPrefixes", { present: true }), pl("K", "c3", R("context-sources/get"), "sources", { length: 1 })),
});
const HELD = "optional:hcpHeldContext";
const s102 = scenario(102, {
  doc: "45", census: "CSR-02", title: "a setting with two sources and a setting with a context the provider does not hold are each refused with their own error, and the setting in effect does not change",
  spec: [T("context-sources/set/0.1/spec.md:263 (more sources than it accepts: tooManySources, details.maxSources)"), T("context-sources/set/0.1/spec.md:264 (a contextId it does not hold for the person: unknownContext, details.contextId)"), T("context-sources/set/0.1/spec.md:261-262 (the provider checks in this order and refuses the first failure, changing nothing)")],
  source: sg("context-sources/set"), requires: needs("context-sources/get", "context-sources/set"),
  steps: [...setup, csGet("get-before", "c0"),
    csSet("two-sources", "c1", [GENERAL, { ...GENERAL, contextId: "work" }], "K", [csErr("tooManySources", "c1")]),
    csSet("unknown-context", "c2", [{ ...GENERAL, contextId: "no-such-context" }], "K", [csErr("unknownContext", "c2")]), csGet("get-after", "c5")],
  terminal: "completed", reads: ["K"],
  completion: completed("c5", "K", pl("K", "c1", ERR, "details.maxSources", { equals: 1 }), pl("K", "c2", ERR, "details.contextId", { equals: "no-such-context" }), agree({ at: "K", thread: "c5", type: R("context-sources/get") }, { at: "K", thread: "c0", type: R("context-sources/get") }, "sources")),
});
const s115 = scenario(115, {
  doc: "45", census: "CSR-02, CSR-03", title: "for a context the provider holds, a prefix named twice and an excluded fallback prefix are each refused with invalidMap and their own reason, and the setting in effect does not change",
  spec: [T("context-sources/set/0.1/spec.md:265 (a prefix map that cannot be applied: invalidMap, reason duplicatePrefix)"), T("context-sources/set/0.1/spec.md:275 (fallbackExcluded is the person's mistake and is refused: invalidMap)")],
  source: sg("context-sources/set"), requires: [...needs("context-sources/get", "context-sources/set"), HELD],
  steps: [...setup, csGet("get-before", "c0"),
    csSet("duplicate-prefix", "c3", [{ ...GENERAL, prefixes: [{ prefix: "a/", category: "general_preferences" }, { prefix: "a/", category: "general_preferences" }] }], "K", [csErr("invalidMap", "c3")]),
    csSet("fallback-excluded", "c4", [{ ...GENERAL, excludedPrefixes: ["hcp/"] }], "K", [csErr("invalidMap", "c4")]), csGet("get-after", "c5")],
  terminal: "completed", reads: ["K"],
  completion: completed("c5", "K", pl("K", "c3", ERR, "details.reason", { equals: "duplicatePrefix" }), pl("K", "c4", ERR, "details.reason", { equals: "fallbackExcluded" }), agree({ at: "K", thread: "c5", type: R("context-sources/get") }, { at: "K", thread: "c0", type: R("context-sources/get") }, "sources")),
});
const s103 = scenario(103, {
  doc: "45", census: "CSR-04", title: "a request that names the setting already in effect changes nothing and answers changed false",
  spec: [T("context-sources/set/0.1/spec.md:291 (where sources equals the setting in effect the provider changes nothing and answers with changed false)")],
  source: sg("context-sources/set"), requires: [...needs("context-sources/get", "context-sources/set"), HELD],
  steps: [...setup, csGet("get", "c0"), csSet("set-same", "c1", SETTING("c0"))],
  terminal: "completed", reads: ["K"], completion: completed("c1", "K", pl("K", "c1", R("context-sources/set"), "changed", { equals: false })),
});
const s104 = scenario(104, {
  doc: "45", census: "CSR-05", title: "after the Management Client clears the setting the context is named in previous, a query returns no entry, an entry cannot be written and the setting reads empty",
  spec: [T("context-sources/set/0.1/spec.md:292 (a context that leaves stops being entries: queries no longer return them; the response names the context in previous)"), T("context-sources/set/0.1/spec.md:296 (an empty sources takes every context out; the provider then holds no entries: a query returns none, and entries/create is refused with permissionDenied)")],
  source: sg("context-sources/set"), requires: needs("context-sources/get", "context-sources/set"),
  steps: [...readGranted, csSet("clear", "c1", []), query("query-cleared", "q1"),
    act("create-cleared", sg("context-sources/set"), "K", "entries-create", "e2", { value: "Prefers an aisle seat" }, [denied("e2")]), csGet("get-cleared", "c2")],
  terminal: "completed", reads: ["K"],
  completion: completed("c2", "K", pl("K", "c1", R("context-sources/set"), "changed", { equals: true }), pl("K", "c1", R("context-sources/set"), "previous", { length: 1 }), pl("C", "q1", `${EQ}#response`, "entries", { length: 0 }), pl("K", "c2", R("context-sources/get"), "sources", { length: 0 })),
});
const s114 = scenario(114, {
  doc: "45", census: "CSR-05", title: "after the setting is cleared and set again, nothing was deleted: the entry the Management Client wrote comes back in the Context Client's query",
  spec: [T("context-sources/set/0.1/spec.md:292 (a context that leaves: the provider MUST NOT delete anything)"), T("context-sources/set/0.1/spec.md:293 (a context joins: an item that was an entry before is restored with what the provider kept; moving back restores)")],
  source: sg("context-sources/set"), requires: [...needs("context-sources/get", "context-sources/set"), HELD],
  steps: [...readGranted, csGet("get", "c0"), csSet("clear", "c1", []), csSet("restore", "c3", SETTING("c0")), query("query-restored", "q2")],
  terminal: "completed", reads: ["C"],
  completion: completed("q2", "C", pl("K", "c3", R("context-sources/set"), "changed", { equals: true }), pl("C", "q2", `${EQ}#response`, "entries", { length: 1 })),
});

// ---- (c) the Management Client -----------------------------------------------------------------------------------------------------------------------------------------------
const mcGet = (id: string, cap: string, by: "C" | "K" = "K", expect?: Check[]): ScenarioStep => gov(id, "management-client/get", "management-client-get", by, cap, {}, expect ?? [okAt("management-client/get", cap, by)]);
const mcSet = (id: string, cap: string, payload: Record<string, unknown>, by: "C" | "K", expect: Check[]): ScenarioStep => gov(id, "management-client/set", "management-client-set", by, cap, payload, expect);
const mcErr = (code: string, cap: string): Check => err(`hcp/management-client/set:${code}`, cap, "K");
const MC = ["management-client/get", "management-client/set"];
const s105 = scenario(105, {
  doc: "45", census: "MCL-01", title: "a Context Client is refused with permissionDenied when it reads or changes the Management Client; the Management Client, an administrator, reads it",
  spec: [T("management-client/get/0.1/spec.md:69 (unless the issuer is one of the provider's administrators, permissionDenied, one fixed message)"), T("management-client/set/0.1/spec.md:87 (the issuer MUST be an administrator unrestricted in scope; a Context Client is refused with the same fixed message)")],
  clarify: q74, source: sg("management-client/set"), requires: needs(...MC),
  steps: [...setup, mcGet("get-by-client", "m1", "C", [denied("m1", "C")]), mcSet("set-by-client", "m2", { did: "$C" }, "C", [denied("m2", "C")]), mcGet("get-by-manager", "m3")],
  terminal: "completed", reads: ["K"], completion: completed("m3", "K"),
});
const s106 = scenario(106, {
  doc: "45", census: "MCL-01", title: "where the provider's configuration names the Management Client, the Management Client's get reports source config, one key with no addedAt or addedBy, no removal pending, no former key and a grant request served",
  spec: [T("management-client/get/0.1/spec.md:117 (source: config is where the provider's own configuration names it)"), T("management-client/get/0.1/spec.md:111 (keys: where the source is config or soleAdmin, the one key, with addedAt and addedBy null)"), T("management-client/get/0.1/spec.md:113-120 (maxKeys, removalDelaySeconds, maxPendingRemovals, pendingRemovals, formerKeys, hcpServed, reachable and readiness are REQUIRED)")],
  clarify: q74, source: sg("management-client/get"), requires: needs("management-client/get"),
  steps: [...setup, mcGet("get", "m1")],
  terminal: "completed", reads: ["K"],
  completion: completed("m1", "K", ...[["source", { equals: "config" }], ["keys", { length: 1 }], ["keys.0.addedAt", { equals: null }], ["keys.0.addedBy", { equals: null }], ["pendingRemovals", { length: 0 }], ["formerKeys", { length: 0 }], ["hcpServed", { equals: true }], ["readiness.ready", { equals: true }],
    ["maxKeys", { present: true }], ["removalDelaySeconds", { present: true }], ["maxPendingRemovals", { present: true }], ["reachable", { present: true }]].map(([m, t]) => pl("K", "m1", R("management-client/get"), m as string, t as { present: true }))),
});
const s107 = scenario(107, {
  doc: "45", census: "MCL-02, MCL-03", title: "where the provider's configuration names the Management Client, a set is refused with fixedByProvider naming the current one; a replace given with an action other than set is refused with malformedRequest",
  spec: [T("management-client/set/0.1/spec.md:68 (the provider's configuration names the Management Client: hcp/management-client/set:fixedByProvider, with details.current)"), T("management-client/set/0.1/spec.md:223 (a member given with an action it does not belong to is malformedRequest)")],
  clarify: q74, source: sg("management-client/set"), requires: needs(...MC),
  steps: [...setup, mcSet("set-fixed", "m1", { did: "$K" }, "K", [mcErr("fixedByProvider", "m1")]), mcSet("replace-with-add", "m2", { action: "add", did: "$K", replace: true }, "K", [err("malformedRequest", "m2", "K")])],
  terminal: "refused", reads: ["K"], completion: refused("m2", "K", pl("K", "m1", ERR, "details.current", { present: true })),
});
const s108 = scenario(108, {
  doc: "45", census: "MCL-03, MCL-04", title: "with no Management Client named by configuration, the administrator sets itself as the Management Client (source store); the same set again changes nothing; a VID that is not an administrator is refused with notEligible",
  spec: [T("management-client/set/0.1/spec.md:383 (a new document that would leave the list as it is changes nothing and answers with changed false)"), T("management-client/set/0.1/spec.md:85 (did MUST be a candidate, an administrator unrestricted in scope: notEligible)"), T("management-client/get/0.1/spec.md:117 (source store: it was set through that task)")],
  clarify: q74, source: sg("management-client/set"), requires: needs(...MC),
  steps: [...setupNoMc, mcSet("first-set", "m1", { did: "$K" }, "K", [got(R("management-client/set"), "m1", "K")]), mcSet("set-again", "m2", { did: "$K" }, "K", [got(R("management-client/set"), "m2", "K")]),
    mcSet("add-client", "m3", { action: "add", did: "$C" }, "K", [mcErr("notEligible", "m3")]), mcGet("get", "m4")],
  terminal: "completed", reads: ["K"],
  completion: completed("m4", "K", pl("K", "m1", R("management-client/set"), "changed", { equals: true }), pl("K", "m1", R("management-client/set"), "source", { equals: "store" }), pl("K", "m2", R("management-client/set"), "changed", { equals: false }), pl("K", "m4", R("management-client/get"), "source", { equals: "store" }), pl("K", "m4", R("management-client/get"), "keys", { length: 1 })),
});
const s109 = scenario(109, {
  doc: "45", census: "MCL-03", title: "with the Management Client set from the store and one key on the list, removing the last key is refused with lastKey, making an unlisted key the primary with notListed, and cancelling a removal with nothing pending with noPendingRemoval",
  spec: [T("management-client/set/0.1/spec.md:396 (a remove that would leave the list empty: lastKey)"), T("management-client/set/0.1/spec.md:394 (a primary of a key not on the list: notListed)"), T("management-client/set/0.1/spec.md:409 (a cancelRemoval with nothing pending for did: noPendingRemoval)")],
  clarify: q74, source: sg("management-client/set"), requires: needs(...MC),
  steps: [...setupNoMc, mcSet("first-set", "m1", { did: "$K" }, "K", [got(R("management-client/set"), "m1", "K")]), mcSet("remove-last", "m2", { action: "remove", did: "$K" }, "K", [mcErr("lastKey", "m2")]),
    mcSet("primary-unlisted", "m3", { action: "primary", did: "$C" }, "K", [mcErr("notListed", "m3")]), mcSet("cancel-nothing", "m4", { action: "cancelRemoval", did: "$K" }, "K", [mcErr("noPendingRemoval", "m4")])],
  terminal: "refused", reads: ["K"], completion: refused("m4", "K"),
});

// ---- (d) delegations (VTI offers neither task: SKIP there) -----------------------------------------------------------------------------------------------------------------------
const dlgList = (id: string, cap: string, by: "C" | "K" = "K", payload: Record<string, unknown> = {}, expect?: Check[]): ScenarioStep => gov(id, "delegations/list", "delegations-list", by, cap, payload, expect ?? [okAt("delegations/list", cap, by)]);
const dlgEnd = (id: string, cap: string, delegationId: string, by: "C" | "K" = "K", expect?: Check[]): ScenarioStep => gov(id, "delegations/end", "delegations-end", by, cap, { delegationId }, expect ?? [okAt("delegations/end", cap, by)]);
const DL = ["delegations/list", "delegations/end"];
const s110 = scenario(110, {
  doc: "45", census: "DLG-01", title: "a Context Client that is not the enrolled Management Client is refused with permissionDenied when it lists delegations; the Management Client gets the delegation the Authorization Service established",
  spec: [T("delegations/list/0.1/spec.md:250 (the caller is not a Management Client acting for the Context Subject or a delegate: permissionDenied, one fixed message)"), T("delegations/list/0.1/spec.md:114 (a Management Client acting for the Context Subject receives every delegation for them)")],
  clarify: q56, source: sg("delegations/list"), requires: needs(...DL),
  steps: [...setupDelegations([{ delegationId: D_APPOINTED }]), dlgList("list-by-client", "l1", "C", {}, [denied("l1", "C")]), dlgList("list-by-manager", "l2")],
  terminal: "completed", reads: ["K"], completion: completed("l2", "K", pl("K", "l2", R("delegations/list"), "delegations", { length: 1 })),
});
const s111 = scenario(111, {
  doc: "45", census: "DLG-03", title: "a delegation id the provider does not know, a delegation that rests on a basis other than appointed, and a Context Client's request to end a delegation are each refused with permissionDenied, and both delegations still hold",
  spec: [T("delegations/end/0.1/spec.md:191 (the caller is not one of those in Authorization for this delegation, or the delegationId is unknown or not visible: permissionDenied)"), T("delegations/end/0.1/spec.md:105 (the Context Subject ends only a delegation whose basis.method is appointed; any other basis is permissionDenied)")],
  clarify: q56, source: sg("delegations/end"), requires: needs(...DL),
  steps: [...setupDelegations([{ delegationId: D_APPOINTED }, { delegationId: D_ATTESTED, basis: ATTESTED }]), dlgEnd("end-unknown", "e1", UNKNOWN, "K", [denied("e1")]), dlgEnd("end-attested", "e2", D_ATTESTED, "K", [denied("e2")]), dlgEnd("end-by-client", "e3", D_APPOINTED, "C", [denied("e3", "C")]), dlgList("list", "l1")],
  terminal: "completed", reads: ["K"], completion: completed("l1", "K", pl("K", "l1", R("delegations/list"), "delegations", { length: 2 })),
});
const s112 = scenario(112, {
  doc: "45", census: "DLG-04", title: "when the Management Client ends an appointed delegation its grant ends at once (expired), the client is sent the notice with reason delegation-ended, the delegation leaves the default list and shows ended-by-subject for status ended, and the log holds a delegation.ended event",
  spec: [T("delegations/end/0.1/spec.md:205 (every grant under it ends at that moment, status expired; no request presenting evidence issued under it succeeds; each client holding one is sent the revocation notice with reason delegation-ended)"), T("delegations/end/0.1/spec.md:207 (the provider appends delegation.ended and sets ended)"), T("delegations/end/0.1/spec.md:101 (the Context Subject ends an appointed delegation, reason ended-by-subject)"), T("delegations/list/0.1/spec.md:150 (without status only the delegations that hold; with status ended those and the ones that have ended)")],
  clarify: q17 + " " + q31, source: sg("delegations/end"), requires: needs(...DL, "grants/read-own", "grants/list", "audit/read"),
  steps: [...setupDelegations([{ delegationId: D_APPOINTED, grantsUnder: true }]), request, approve("approve"), resubmit, createEntry, queryEntries, dlgEnd("end", "e1", D_APPOINTED),
    dlgList("list-default", "l1"), dlgList("list-ended", "l2", "K", { status: "ended" }),
    step({ id: "acknowledge", source: sg("grants/revoked"), do: { initiate: { by: "C", to: "P", kind: "revoked-ack", capture: "n" } }, expect: [{ at: "C", thread: "n", received: { type: RN, count: 1 } }] }),
    act("read-own-after", hcpSource("hcp/grants/read-own", "0.1", PROFILE), "C", "grants-read-own", "o", { token: TOKEN }, [err("hcp:invalidToken", "o")]),
    act("list-expired", sg("grants/list"), "K", "grants-list", "g2", { status: "expired" }, [got(`${GL}#response`, "g2", "K")]), auditOf("audit", "a1", "delegation.ended")],
  terminal: "completed", reads: ["K"],
  completion: completed("a1", "K", pl("K", "l1", R("delegations/list"), "delegations", { length: 0 }), pl("K", "l2", R("delegations/list"), "delegations", { length: 1 }), pl("K", "l2", R("delegations/list"), "delegations.0.ended.reason", { equals: "ended-by-subject" }),
    pl("C", "n", RN, "reason", { equals: "delegation-ended" }), pl("K", "g2", `${GL}#response`, "grants", { length: 1 }), agree({ at: "K", thread: "g2", type: `${GL}#response` }, GRANT, "grants.0.grantId", "grant.grantId"), auditCount("a1", 1)),
});

// ---- (e) the events the entries/* governance tasks append (left by tranche 3) --------------------------------------------------------------------------------------------------------
const entryTask = (id: string, kind: string, slug: string, cap: string, args: Record<string, unknown> = {}): ScenarioStep => act(id, hcpSource(`hcp/entries/${slug}`, "0.1", PROFILE), "K", kind, cap, { entryId: ENTRY_ID, ...args }, [got(`${G(`entries/${slug}`)}#response`, cap, "K")]);
const s113 = scenario(113, {
  doc: "45", census: "ARD-04", title: "confirming, restricting the purposes of, recategorizing and hard-deleting an entry show in the log as one context.confirmed, context.restricted, context.recategorized and context.hardDeleted event each",
  spec: [T("entries/confirm/0.1/spec.md:54 (a confirmation appends a context.confirmed audit event)"), T("entries/restrict-purposes/0.1/spec.md:53 (the provider appends a context.restricted audit event)"), T("entries/set-categories/0.1/spec.md:110 (the provider appends a context.recategorized audit event)"), T("entries/hard-delete/0.1/spec.md:52 (the provider appends a context.hardDeleted audit event)")],
  clarify: q29, source: sg("audit/read"), requires: needs("audit/read", "entries/confirm", "entries/restrict-purposes", "entries/set-categories", "entries/hard-delete"),
  steps: [...setup, act("create", hcpSource("hcp/entries/create", "0.1", PROFILE), "K", "entries-create", "e", { value: "Prefers a window seat" }, [got(`${EC}#response`, "e", "K")]),
    entryTask("confirm", "entries-confirm", "confirm", "k1"), entryTask("restrict", "entries-restrict-purposes", "restrict-purposes", "k2"), entryTask("recategorize", "entries-set-categories", "set-categories", "k3"), entryTask("hard-delete", "entries-hard-delete", "hard-delete", "k4"),
    auditOf("audit-confirmed", "a1", "context.confirmed"), auditOf("audit-restricted", "a2", "context.restricted"), auditOf("audit-recategorized", "a3", "context.recategorized"), auditOf("audit-hard-deleted", "a4", "context.hardDeleted")],
  terminal: "completed", reads: ["K"], completion: completed("a4", "K", auditCount("a1", 1), auditCount("a2", 1), auditCount("a3", 1), auditCount("a4", 1)),
});

export const governanceScenarios: Scenario[] = [s89, s90, s91, s92, s93, s94, s95, s96, s97, s98, s99, s100, s101, s102, s103, s104, s105, s106, s107, s108, s109, s110, s111, s112, s113, s114, s115];

/** The whole group BH-HCP: tranche 1 (docs/42), tranche 2 (docs/43), tranche 3 (docs/44) and tranche 4 (docs/45, the governance tasks). */
export const bhFileAll: ScenarioFile = {
  ...bhFileT3,
  ceremony: { ...bhFileT3.ceremony, name: "HCP behaviour: the grant lifecycle, the entries/* tasks, the audit log, the disclosure summary, the version ladders and the governance tasks (refusal and security paths, state changes, read-back)",
    choreography: `${bhFileT3.ceremony.choreography} Tranche 4 (docs/45-hcp-behavioural-governance.md): directives, standing rules, context sources, the Management Client and delegations, each set by the Management Client and read back; the delegations scenarios name tasks some providers offer none of, so they are skipped there (reach).` },
  scenarios: [...bhFileT3.scenarios, ...governanceScenarios],
};
