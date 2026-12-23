// SPDX-License-Identifier: Apache-2.0
// Authoring source of the behavioural HCP group BH-HCP, tranche 3 (docs/44): the audit log (hcp/audit/read), the disclosure summary (hcp/disclosures/summary), what grants/list and
// grants/read-own show after a revocation, a relinquishment and a renewal, and the provider's side of discovery and the version ladders (BH-HCP-060 onward). A sibling of
// scripts/ceremony-hcp-behavioural.ts (tranche 1, docs/42) and scripts/ceremony-hcp-entries.ts (tranche 2, docs/43): their helpers build the scenario, this file's scenarios
// continue the numbering, and scripts/generate-bh-hcp.ts writes all three into vectors/bh-hcp/bh-hcp.json. Same method: a Context Client `C` (TSP), the person's Management
// Client `K` (DIDComm) and a provider `P`; a scenario outcome, never a conformance count. The audit scenarios read back what an earlier step of the same scenario did.
import type { Check, Scenario, ScenarioFile, ScenarioStep } from "../src/ceremony/scenario.ts";
import { hcpSource } from "../src/hcp/source.ts";
import { approve, createEntry, granted, queryEntries, revoke, setup } from "./ceremony-hcp.ts";
import { PENDING, T, act, err, errOrGate, got, scenario, step } from "./ceremony-hcp-behavioural.ts";
import { bhFileAll as bhFileT2 } from "./ceremony-hcp-entries.ts";

const S = "https://trusttasks.org/spec/";
const PROFILE = "ceremony-scenarios";
const U = (slug: string, v: string): string => `${S}${slug}/${v}`;
const src = (slug: string, v: string) => hcpSource(`hcp/${slug}`, v, PROFILE);
const GR = U("hcp/grants/request", "0.1"), EQ = U("hcp/entries/query", "0.1"), EC = U("hcp/entries/create", "0.1"), RV = U("hcp/grants/revoke", "0.1"), RL = U("hcp/grants/relinquish", "0.1");
const RW = U("hcp/grants/renew", "0.1"), GL = U("hcp/grants/list", "0.1"), RO = U("hcp/grants/read-own", "0.1"), RN = U("hcp/grants/revoked", "0.1");
const AR = U("hcp/audit/read", "0.1"), DS1 = U("hcp/disclosures/summary", "0.1"), DS2 = U("hcp/disclosures/summary", "0.2");
const EG1 = U("hcp/entries/get", "0.1"), EG2 = U("hcp/entries/get", "0.2"), EG3 = U("hcp/entries/get", "0.3");
const DISC = `${S}trust-task-discovery/0.4`;
const sAR = src("audit/read", "0.1"), sDS1 = src("disclosures/summary", "0.1"), sDS2 = src("disclosures/summary", "0.2"), sGR = src("grants/request", "0.1"), sEQ = src("entries/query", "0.1");
const sRV = src("grants/revoke", "0.1"), sRL = src("grants/relinquish", "0.1"), sGL = src("grants/list", "0.1"), sRO = src("grants/read-own", "0.1"), sRW = src("grants/renew", "0.1");
const sEG1 = src("entries/get", "0.1"), sEG2 = src("entries/get", "0.2"), sEG3 = src("entries/get", "0.3"), sER2 = src("entries/revise", "0.2"), sEW2 = src("entries/withdraw", "0.2"), sRN = src("grants/revoked", "0.1");
const ER2 = U("hcp/entries/revise", "0.2"), EW2 = U("hcp/entries/withdraw", "0.2");
const NEXT = `${S}trust-task-next-step/0.1`;

const TOKEN = { $received: { at: "C", type: `${GR}#response`, thread: "g", member: "accessToken" } };
const CLIENT_ID = { $received: { at: "C", type: `${GR}#response`, thread: "g", member: "grant.client.id" } };
const ENTRY_ID = { $received: { at: "K", type: `${EC}#response`, thread: "e", member: "entry.id" } };
const REF = { $received: { at: "C", type: `${EQ}#response`, thread: "q", member: "entries.0.ref" } };
const needs = (...u: string[]): string[] => u;

/** A check on one member of a document that reached a participant (the `payload` check, docs/43 and docs/44). */
const pl = (at: string, thread: string, type: string, member: string, test: { equals?: unknown; present?: boolean; absent?: boolean; length?: number; includes?: unknown; excludes?: unknown }): Check => ({ at, thread, payload: { type, member, ...test } });
/** Two documents agree (or, with `equal: false`, differ) in a member each. */
const agree = (a: { at: string; thread: string; type: string }, b: { at: string; thread: string; type: string }, member: string, memberB?: string, equal?: boolean): Check => ({ agree: { a, b, member, ...(memberB === undefined ? {} : { memberB }), ...(equal === undefined ? {} : { equal }) } });
const ARR = (thread: string, at = "K") => ({ at, thread, type: `${AR}#response` });
const DSR = (thread: string, v: "1" | "2" = "2", at = "K") => ({ at, thread, type: `${v === "1" ? DS1 : DS2}#response` });
const GRANT = { at: "C", thread: "g", type: `${GR}#response` };
const QUERY = { at: "C", thread: "q", type: `${EQ}#response` };

/** The Management Client reads the audit log (no token: its proof is the credential, question 56); `args` are the filters and paging members. */
const audit = (id: string, cap: string, args: Record<string, unknown>, expect: Check[], by: "C" | "K" = "K"): ScenarioStep => act(id, sAR, by, "audit-read", cap, args, expect);
const auditOk = (id: string, cap: string, args: Record<string, unknown> = {}, extra: Check[] = []): ScenarioStep => audit(id, cap, args, [got(`${AR}#response`, cap, "K"), ...extra]);
const summary = (id: string, cap: string, args: Record<string, unknown>, expect: Check[], by: "C" | "K" = "K", v: "1" | "2" = "2"): ScenarioStep => act(id, v === "1" ? sDS1 : sDS2, by, "disclosures-summary", cap, { ...(v === "1" ? { version: "0.1" } : {}), ...args }, expect);
const summaryOk = (id: string, cap: string, args: Record<string, unknown> = {}, extra: Check[] = [], v: "1" | "2" = "2"): ScenarioStep => summary(id, cap, args, [got(`${v === "1" ? DS1 : DS2}#response`, cap, "K"), ...extra], "K", v);
const queryAgain = (id: string, cap: string): ScenarioStep => act(id, sEQ, "C", "entries-query", cap, {}, [got(`${EQ}#response`, cap)]);
const readGranted = [...granted, createEntry, queryEntries];
const list = (id: string, by: "C" | "K", cap: string, args: Record<string, unknown>, expect: Check[]): ScenarioStep => act(id, sGL, by, "grants-list", cap, args, expect);
const completed = (thread: string, at: string, ...assert: Check[]): { thread: string; assert: Check[] } => ({ thread, assert: [{ at, thread, ceremony: "completed" } as Check, ...assert] });

const q56 = PENDING + " (question 56, a Management Client without a token)";
const q22 = PENDING + " (question 22, token binding)";
const q42 = PENDING + " (question 42, the presence of entryId, relatedEntryId, purpose, purposeDescription and grantId)";
const q29 = PENDING + " (question 29, what the filters match)";
const q30 = PENDING + " (question 30, the date range bounds)";
const q2 = PENDING + " (question 2, revoked-token error)";
const q1 = PENDING + " (question 1, how a provider advertises the tasks it serves)";
const UNSETTLED = "Labelled difference (docs/44 section 4): the code for a version the provider does not serve is settled by the text (SPEC 5.2, unsupportedVersion); what the text does not say is whether a sender the host refuses before the task runs gets that code or the admission refusal. The Context Client step (entries/get 0.4) accepts permissionDenied from the host's access gate and records it as a difference, not a failure; the Management Client steps do not; see the draft spec question 07 and BH-HCP-022";

// ---- (a) audit/read ------------------------------------------------------------------------------------------------------------------------------------------------------------
const s60 = scenario(60, {
  doc: "44", census: "ARD-01", title: "a Context Client that presents its grant's token on audit/read is refused with permissionDenied, and so is the Management Client presenting that token; the Management Client's own read succeeds",
  spec: [T("audit/read/0.1/spec.md:100,294 (Context Clients MUST NOT have read access to the audit log; a grant held by a Context Client never authorizes this task, whatever its scopes; permissionDenied)"), T("audit/read/0.1/spec.md:113 (a token issued to a client other than the one the issuer identifies is permissionDenied)")],
  clarify: q22, source: sAR, requires: needs(AR),
  steps: [...readGranted, audit("audit-by-client-token", "a1", { token: TOKEN }, [err("permissionDenied", "a1")], "C"), audit("audit-with-clients-token-by-manager", "a2", { token: TOKEN }, [err("permissionDenied", "a2", "K")]), auditOk("audit-by-manager", "a3")],
  terminal: "completed", reads: ["K"], completion: completed("a3", "K"),
});
const s61 = scenario(61, {
  doc: "44", census: "ARD-01, X-09", title: "a Context Client that sends audit/read with no token (it is not the enrolled Management Client) is refused with permissionDenied; the Management Client's read succeeds",
  spec: [T("audit/read/0.1/spec.md:100 (where the request carries no token the provider authenticates the issuer as an enrolled Management Client and refuses any other issuer with permissionDenied)"), T("audit/read/0.1/spec.md:294 (not authorized is permissionDenied, one fixed message)")],
  clarify: q56, source: sAR, requires: needs(AR),
  steps: [...readGranted, audit("audit-by-client", "a1", {}, [err("permissionDenied", "a1")], "C"), auditOk("audit-by-manager", "a2")],
  terminal: "completed", reads: ["K"], completion: completed("a2", "K"),
});
const s62 = scenario(62, {
  doc: "44", census: "ARD-04", title: "after a grant is issued the Management Client reads a grant.issued event that names that grant",
  spec: [T("grants/request/0.1/spec.md:33 (approval creates a grant and appends a grant.issued audit event)"), T("audit/read/0.1/spec.md:189 (events holds the page's audit events, each a shared AuditEvent; an event's grantId is the grant concerned)")],
  source: sAR, requires: needs(AR),
  steps: [...granted, auditOk("audit", "a1")], terminal: "completed", reads: ["K"],
  completion: completed("a1", "K", pl("K", "a1", `${AR}#response`, "events.[*eventType=grant.issued]", { length: 1 }), agree(ARR("a1"), GRANT, "events.[eventType=grant.issued].grantId", "grant.grantId")),
});
const s63 = scenario(63, {
  doc: "44", census: "ARD-04", title: "every audit event carries entryId, relatedEntryId, purpose, purposeDescription and grantId, each a value or null; the grant.issued event is one such event",
  spec: [T("audit/read/0.1/spec.md:190 (every event carries entryId, relatedEntryId, purpose, purposeDescription and grantId, each with its value or null, so that a null always travels)"), T("audit/read/0.1/spec.md:118 (the shared AuditEvent requires them)")],
  clarify: q42, source: sAR, requires: needs(AR),
  steps: [...granted, auditOk("audit", "a1")], terminal: "completed", reads: ["K"],
  completion: completed("a1", "K", ...["entryId", "relatedEntryId", "purpose", "purposeDescription", "grantId"].map((m) => pl("K", "a1", `${AR}#response`, `events.[eventType=grant.issued].${m}`, { present: true }))),
});
const s64 = scenario(64, {
  doc: "44", census: "ARD-04, EQ-07", title: "after the Management Client wrote an entry and the Context Client queried it, the log shows a context.created event naming the entry by its id and a context.read event that discloses that id under the grant",
  spec: [T("entries/create/0.2/spec.md:37 (a new entry is stored and the provider appends a context.created audit event)"), T("entries/query/0.1/spec.md:340 (HCP requires a context.read audit event for every query)"), T("audit/read/0.1/spec.md:308 (the log names entries by their stable id)")],
  source: sAR, requires: needs(AR),
  steps: [...readGranted, auditOk("audit", "a1")], terminal: "completed", reads: ["K"],
  completion: completed("a1", "K",
    agree(ARR("a1"), { at: "K", thread: "e", type: `${EC}#response` }, "events.[eventType=context.created].entryId", "entry.id"),
    agree(ARR("a1"), { at: "K", thread: "e", type: `${EC}#response` }, "events.[eventType=context.read].disclosed.0.entryId", "entry.id"),
    agree(ARR("a1"), GRANT, "events.[eventType=context.read].grantId", "grant.grantId")),
});
const s65 = scenario(65, {
  doc: "44", census: "ARD-04, EQ-06, EQ-07", title: "the context.read event carries the retrievalId the query's answer carried, never the ref the client received, and never the query text",
  spec: [T("entries/query/0.1/spec.md:226-227 (retrievalId identifies the audit row of the retrieval)"), T("audit/read/0.1/spec.md:308 (the log names entries by their stable id, never by the ref a client received; the query text of a read is never recorded; HCP 8.2)")],
  source: sAR, requires: needs(AR),
  steps: [...readGranted, auditOk("audit", "a1")], terminal: "completed", reads: ["K"],
  completion: completed("a1", "K",
    agree(ARR("a1"), QUERY, "events.[eventType=context.read].participants.retrievalId", "retrievalId"),
    agree(ARR("a1"), QUERY, "events.[eventType=context.read].disclosed.0.entryId", "entries.0.ref", false),
    pl("K", "a1", `${AR}#response`, "events.[eventType=context.read].data.query", { absent: true }), pl("K", "a1", `${AR}#response`, "events.[eventType=context.read].query", { absent: true })),
});
const s66 = scenario(66, {
  doc: "44", census: "GRV-09, GRV-05", title: "after the Management Client revokes a grant the log shows one grant.revoked event for it with the Management Client as initiator; a second revocation appends no second event",
  spec: [T("grants/revoke/0.1/spec.md:49,189 (the provider appends a grant.revoked audit event, the person's record that access ended)"), T("grants/revoke/0.1/spec.md:198 (a repeat revocation of an already-revoked grant appends no second grant.revoked audit event)")],
  source: sRV, requires: needs(AR),
  steps: [...readGranted, revoke, auditOk("audit", "a1"), act("revoke-again", sRV, "K", "grants-revoke", "r2", { grantId: { $received: { at: "C", type: `${GR}#response`, thread: "g", member: "grant.grantId" } } }, [got(`${RV}#response`, "r2", "K")]), auditOk("audit-again", "a2")],
  terminal: "completed", reads: ["K"],
  completion: completed("a2", "K", pl("K", "a1", `${AR}#response`, "events.[eventType=grant.revoked].participants.initiator.role", { equals: "management-client" }),
    agree(ARR("a1"), GRANT, "events.[eventType=grant.revoked].grantId", "grant.grantId"), pl("K", "a2", `${AR}#response`, "events.[*eventType=grant.revoked]", { length: 1 })),
});
const s67 = scenario(67, {
  doc: "44", census: "GRL-02", title: "after the Context Client relinquishes its grant the log shows a grant.revoked event that names the client, not the Management Client, as initiator",
  spec: [T("grants/relinquish/0.1/spec.md:185 (relinquishment is a revocation: the provider appends a grant.revoked audit event naming the client as initiator, within 60 seconds)")],
  source: sRL, requires: needs(AR, RL),
  steps: [...readGranted, act("relinquish", sRL, "C", "grants-relinquish", "x", {}, [got(`${RL}#response`, "x")]), auditOk("audit", "a1")], terminal: "completed", reads: ["K"],
  completion: completed("a1", "K", pl("K", "a1", `${AR}#response`, "events.[eventType=grant.revoked].participants.initiator.role", { equals: "context-client" }),
    agree(ARR("a1"), GRANT, "events.[eventType=grant.revoked].participants.initiator.id", "grant.client.id"), agree(ARR("a1"), GRANT, "events.[eventType=grant.revoked].grantId", "grant.grantId")),
});
const s68 = scenario(68, {
  doc: "44", census: "ARD-04", title: "reading the log appends nothing: two reads in a row show the same events",
  spec: [T("audit/read/0.1/spec.md:307 (no event is appended: HCP 8.1 lists no event for reading the log, so this task records nothing)"), T("audit/read/0.1/spec.md:40 (side effects: none, a read)")],
  source: sAR, requires: needs(AR),
  steps: [...readGranted, auditOk("audit", "a1"), auditOk("audit-again", "a2")], terminal: "completed", reads: ["K"],
  completion: completed("a2", "K", agree(ARR("a1"), ARR("a2"), "events")),
});
const s69 = scenario(69, {
  doc: "44", census: "ARD-04", title: "a revision and a withdrawal of an entry by the Management Client appear in the log as a context.revised and a context.withdrawn event that name the entry by its id",
  spec: [T("entries/revise/0.2/spec.md:37 (a new version is stored and the provider appends a context.revised audit event)"), T("entries/withdraw/0.2/spec.md:37 (the provider appends a context.withdrawn audit event)")],
  source: sAR, requires: needs(AR, ER2, EW2),
  steps: [...granted, createEntry,
    act("revise", sER2, "K", "entries-revise", "v", { entryId: ENTRY_ID, version: "0.2" }, [got(`${ER2}#response`, "v", "K")]),
    act("withdraw", sEW2, "K", "entries-withdraw", "w", { entryId: ENTRY_ID, version: "0.2" }, [got(`${EW2}#response`, "w", "K")]), auditOk("audit", "a1")],
  terminal: "completed", reads: ["K"],
  completion: completed("a1", "K", agree(ARR("a1"), { at: "K", thread: "e", type: `${EC}#response` }, "events.[eventType=context.revised].entryId", "entry.id"), agree(ARR("a1"), { at: "K", thread: "e", type: `${EC}#response` }, "events.[eventType=context.withdrawn].entryId", "entry.id")),
});
const s70 = scenario(70, {
  doc: "44", census: "ARD-02", title: "the eventType filter returns only events of that type; a filter that matches nothing is a successful answer with an empty events list",
  spec: [T("audit/read/0.1/spec.md:152 (an event matches when it matches every filter given; eventType filters by event type)"), T("audit/read/0.1/spec.md:302 (a filter that matches nothing is not an error: the answer is an empty events)")],
  clarify: q29, source: sAR, requires: needs(AR),
  steps: [...readGranted, auditOk("audit-created", "a1", { eventType: "context.created" }), auditOk("audit-none", "a2", { eventType: "grant.revoked" })], terminal: "completed", reads: ["K"],
  completion: completed("a2", "K", pl("K", "a1", `${AR}#response`, "events", { length: 1 }), pl("K", "a1", `${AR}#response`, "events.0.eventType", { equals: "context.created" }), pl("K", "a2", `${AR}#response`, "events", { length: 0 })),
});
const s71 = scenario(71, {
  doc: "44", census: "ARD-02", title: "the category and client filters narrow the log: a category no event concerns, and a client that took part in no event, give an empty events list; the client of the grant and the category of the entry give events",
  spec: [T("audit/read/0.1/spec.md:152 (category matches an event whose categories include it; client matches an event in which that client took part, as initiator or as the client of the grant concerned)"), T("audit/read/0.1/spec.md:302 (a filter that matches nothing is an empty events)")],
  clarify: q29, source: sAR, requires: needs(AR),
  steps: [...readGranted, auditOk("audit-category", "a1", { category: "preferences" }), auditOk("audit-other-category", "a2", { category: "work_context" }), auditOk("audit-client", "a3", { client: CLIENT_ID }), auditOk("audit-other-client", "a4", { client: "did:example:nobody-took-part" })],
  terminal: "completed", reads: ["K"],
  completion: completed("a4", "K", pl("K", "a1", `${AR}#response`, "events.0", { present: true }), pl("K", "a2", `${AR}#response`, "events", { length: 0 }), pl("K", "a3", `${AR}#response`, "events.0", { present: true }), pl("K", "a4", `${AR}#response`, "events", { length: 0 })),
});
const s72 = scenario(72, {
  doc: "44", census: "ARD-02", title: "the log pages oldest first: limit 1 gives one event and a nextCursor; the cursor gives the next event; a page that holds the rest has no nextCursor",
  spec: [T("audit/read/0.1/spec.md:154 (limit is the most events to return)"), T("audit/read/0.1/spec.md:189 (events oldest first)"), T("audit/read/0.1/spec.md:191 (nextCursor is present only when more events remain, absent, never null, on the last page)"), T("audit/read/0.1/spec.md:153 (cursor is a previous response's nextCursor)")],
  clarify: PENDING + " (question 3, pagination)", source: sAR, requires: needs(AR),
  steps: [...readGranted, auditOk("audit-first-page", "a1", { limit: 1 }), auditOk("audit-second-page", "a2", { limit: 1, cursor: { $received: { at: "K", type: `${AR}#response`, thread: "a1", member: "nextCursor" } } }), auditOk("audit-all", "a3", { limit: 1000 })],
  terminal: "completed", reads: ["K"],
  completion: completed("a3", "K", pl("K", "a1", `${AR}#response`, "events", { length: 1 }), pl("K", "a1", `${AR}#response`, "nextCursor", { present: true }), pl("K", "a2", `${AR}#response`, "events", { length: 1 }),
    agree(ARR("a1"), ARR("a2"), "events.0.eventId", undefined, false), agree(ARR("a1"), ARR("a3"), "events.0.eventId"), agree(ARR("a2"), ARR("a3"), "events.0.eventId", "events.1.eventId"), pl("K", "a3", `${AR}#response`, "nextCursor", { absent: true }), pl("K", "a3", `${AR}#response`, "events.-1.eventType", { equals: "context.read" })),
});
const s73 = scenario(73, {
  doc: "44", census: "ARD-02", title: "a cursor the provider did not issue is refused with malformedRequest; a read with no cursor still succeeds",
  spec: [T("audit/read/0.1/spec.md:153 (a provider MUST NOT accept a cursor it did not issue)"), T("audit/read/0.1/spec.md:292 (invalid request includes a cursor the provider did not issue: malformedRequest)")],
  source: sAR, requires: needs(AR),
  steps: [...readGranted, audit("audit-forged-cursor", "a1", { cursor: "a-cursor-the-provider-never-issued" }, [err("malformedRequest", "a1", "K")]), auditOk("audit", "a2")],
  terminal: "completed", reads: ["K"], completion: completed("a2", "K"),
});
const REPORTED = (plusSeconds?: number): Record<string, unknown> => ({ $received: { at: "K", type: `${AR}#response`, thread: "a1", member: "events.0.timestamp", ...(plusSeconds === undefined ? {} : { plusSeconds }) } });
const s74 = scenario(74, {
  doc: "44", census: "ARD-02", title: "from and to are inclusive bounds on an event's timestamp: a range from the event's reported timestamp to one second after it holds that event; a range in the far future and one in the far past hold none",
  spec: [T("audit/read/0.1/spec.md:152,323 (from and to bound the event's timestamp, both inclusive)"), T("audit/read/0.1/spec.md:302 (a filter that matches nothing is an empty events)")],
  clarify: q30, source: sAR, requires: needs(AR),
  steps: [...readGranted, auditOk("audit", "a1"),
    auditOk("audit-at-timestamp", "a2", { from: REPORTED(), to: REPORTED(1) }),
    auditOk("audit-future", "a3", { from: "2099-01-01T00:00:00Z" }), auditOk("audit-past", "a4", { to: "2000-01-01T00:00:00Z" })],
  terminal: "completed", reads: ["K"],
  completion: completed("a4", "K", pl("K", "a2", `${AR}#response`, "events.0", { present: true }), agree(ARR("a1"), ARR("a2"), "events.0.eventId"), pl("K", "a3", `${AR}#response`, "events", { length: 0 }), pl("K", "a4", `${AR}#response`, "events", { length: 0 })),
});
const CLARIFY_188 = "the text does not say whether an exact-equal bound is compared with the reported (whole-second) timestamp or the instant the event happened; an empty range from a provider that reports whole seconds and compares the finer instant is a labelled difference (draft spec question 13)";
const clarifyCheck = (c: Check): Check => ({ ...c, clarify: CLARIFY_188 });
/** The exact-equal range, apart from BH-HCP-074 because the text does not say which value a bound is compared with (the event's reported, whole-second timestamp or the instant it happened). */
export const s188 = scenario(188, {
  doc: "44", census: "ARD-02", title: "a range whose from and to are both exactly one event's reported timestamp holds that event (CLARIFY: whether a bound is compared with the reported timestamp or the instant the event happened)",
  spec: [T("audit/read/0.1/spec.md:152 (from and to bound the event's timestamp, both inclusive)")],
  clarify: "CLARIFY (unsettled): the text does not say whether a bound is compared with the timestamp as the provider reports it or with the instant the event happened; a provider that reports whole seconds and compares the finer instant answers an empty range here and is not read as failing the rule; see the draft spec question 13 and BH-HCP-074",
  source: sAR, requires: needs(AR),
  steps: [...readGranted, auditOk("audit", "a1"), auditOk("audit-at-timestamp", "a2", { from: REPORTED(), to: REPORTED() })],
  terminal: "completed", reads: ["K"],
  completion: completed("a2", "K", clarifyCheck(pl("K", "a2", `${AR}#response`, "events.0", { present: true })), clarifyCheck(agree(ARR("a1"), ARR("a2"), "events.0.eventId"))),
});
const s75 = scenario(75, {
  doc: "44", census: "X-10, EQ-07", title: "a query re-delivered unchanged is answered with its original answer and appends no second context.read event",
  spec: [T("entries/query/0.1/spec.md:340,348 (a re-delivered document with the same id and content is not executed twice; it causes no second context.read audit event)"), T("entries/create/0.2/spec.md:350 (the provider MUST answer a re-delivered document with the original response)")],
  clarify: PENDING + " (question 4, a re-delivered query)", source: sEQ, requires: needs(AR),
  steps: [...readGranted, step({ id: "resend-query", source: sEQ, do: { replay: { step: "query", by: "C", to: "P", mode: "same", index: 0 } }, expect: [{ reply: { type: `${EQ}#response` } }] }), auditOk("audit", "a1")],
  terminal: "completed", reads: ["K"], completion: completed("a1", "K", pl("K", "a1", `${AR}#response`, "events.[*eventType=context.read]", { length: 1 })),
});

// ---- (b) disclosures/summary ---------------------------------------------------------------------------------------------------------------------------------------------------
const s76 = scenario(76, {
  doc: "44", census: "DSM-01", title: "a Context Client that presents its grant's token on disclosures/summary is refused with permissionDenied, and so is the Management Client presenting that token; the Management Client's own request succeeds",
  spec: [T("disclosures/summary/0.2/spec.md:102,289 (a grant held by a Context Client never authorizes the summary, whatever its scopes; permissionDenied)"), T("disclosures/summary/0.2/spec.md:106 (a token issued to a client other than the one the issuer identifies is permissionDenied)")],
  clarify: q22, source: sDS2, requires: needs(DS2),
  steps: [...readGranted, summary("summary-by-client-token", "d1", { token: TOKEN }, [err("permissionDenied", "d1")], "C"), summary("summary-with-clients-token-by-manager", "d2", { token: TOKEN }, [err("permissionDenied", "d2", "K")]), summaryOk("summary-by-manager", "d3")],
  terminal: "completed", reads: ["K"], completion: completed("d3", "K"),
});
const s77 = scenario(77, {
  doc: "44", census: "DSM-01, X-09", title: "a Context Client that sends disclosures/summary with no token (it is not the enrolled Management Client) is refused with permissionDenied",
  spec: [T("disclosures/summary/0.2/spec.md:102 (where the request carries no token the provider authenticates the issuer as an enrolled Management Client and refuses any other issuer with permissionDenied)")],
  clarify: q56, source: sDS2, requires: needs(DS2),
  steps: [...readGranted, summary("summary-by-client", "d1", {}, [err("permissionDenied", "d1")], "C"), summaryOk("summary-by-manager", "d2")],
  terminal: "completed", reads: ["K"], completion: completed("d2", "K"),
});
const s78 = scenario(78, {
  doc: "44", census: "DSM-02", title: "the summary is computed from the log: before any disclosure it lists no client; after two queries it lists the client once, with its grant active, one distinct entry in two retrievals, and no notice on a grant that is not revoked",
  spec: [T("disclosures/summary/0.2/spec.md:174,185 (one summary per HCP Client that received context within the filters; an empty clients is a successful answer)"), T("disclosures/summary/0.2/spec.md:176,178 (grants with grantId and status; entries: how many distinct entries were disclosed, retrievals: in how many retrievals)"), T("disclosures/summary/0.2/spec.md:264,299 (a 0.2 provider MUST NOT send notice on a grant that is not revoked; the summary discloses nothing the log does not hold)")],
  source: sDS2, requires: needs(DS2),
  steps: [...granted, createEntry, summaryOk("summary-before", "d1", { client: CLIENT_ID }), queryEntries, queryAgain("query-again", "q2"), summaryOk("summary-after", "d2")], terminal: "completed", reads: ["K"],
  completion: completed("d2", "K", pl("K", "d1", `${DS2}#response`, "clients", { length: 0 }), pl("K", "d2", `${DS2}#response`, "clients", { length: 1 }), agree(DSR("d2"), GRANT, "clients.0.grants.0.grantId", "grant.grantId"), agree(DSR("d2"), GRANT, "clients.0.client.id", "grant.client.id"),
    pl("K", "d2", `${DS2}#response`, "clients.0.grants.0.status", { equals: "active" }), pl("K", "d2", `${DS2}#response`, "clients.0.entries", { equals: 1 }), pl("K", "d2", `${DS2}#response`, "clients.0.retrievals", { equals: 2 }),
    pl("K", "d2", `${DS2}#response`, "clients.0.grants.0.notice", { absent: true }), pl("K", "d2", `${DS2}#response`, "clients.0.categories", { includes: "preferences" })),
});
const ackNotice = act("acknowledge-notice", sRN, "C", "revoked-ack", "ack", {}, [got(RN, "ack")]);
const s79 = scenario(79, {
  doc: "44", census: "DSM-03", title: "after a revocation the summary shows the grant revoked with its notice pending and notification none; after the client acknowledges the notice it shows the notice acknowledged and notification delivered",
  spec: [T("disclosures/summary/0.2/spec.md:264,266-268 (a 0.2 provider MUST send notice on every revoked grant: pending while a notice is owed and not acknowledged, acknowledged once the client acknowledged it)"), T("disclosures/summary/0.2/spec.md:181 (notification: delivered, abandoned or none for the most recent notice; none also covers a notice not yet sent or still being retried)"), T("disclosures/summary/0.2/spec.md:176 (grants carry each grant's status)")],
  source: sDS2, requires: needs(DS2),
  steps: [...readGranted, revoke, summaryOk("summary-before-ack", "d1"), ackNotice, summaryOk("summary-after-ack", "d2")], terminal: "completed", reads: ["K"],
  completion: completed("d2", "K", pl("K", "d1", `${DS2}#response`, "clients.0.grants.0.status", { equals: "revoked" }), pl("K", "d1", `${DS2}#response`, "clients.0.grants.0.notice.status", { equals: "pending" }), pl("K", "d1", `${DS2}#response`, "clients.0.notification", { equals: "none" }),
    pl("K", "d2", `${DS2}#response`, "clients.0.grants.0.notice.status", { equals: "acknowledged" }), pl("K", "d2", `${DS2}#response`, "clients.0.notification", { equals: "delivered" })),
});
const s80 = scenario(80, {
  doc: "44", census: "GRD-08", title: "when the client acknowledges the revocation notice the log shows a revocation.notified event for that grant",
  spec: [T("grants/revoked/0.1/spec.md:251 (the provider records revocation.notified on the first acknowledgement, or when it abandons delivery)"), T("disclosures/summary/0.2/spec.md:181 (one grant's outcome is in the revocation.notified audit event for that grant)")],
  source: sRN, requires: needs(AR),
  steps: [...readGranted, revoke, auditOk("audit-before-ack", "a1"), ackNotice, auditOk("audit-after-ack", "a2")], terminal: "completed", reads: ["K"],
  completion: completed("a2", "K", pl("K", "a1", `${AR}#response`, "events.[*eventType=revocation.notified]", { length: 0 }), pl("K", "a2", `${AR}#response`, "events.[*eventType=revocation.notified]", { length: 1 }), agree(ARR("a2"), GRANT, "events.[eventType=revocation.notified].grantId", "grant.grantId")),
});
const s81 = scenario(81, {
  doc: "44", census: "DSM-04", title: "the summary filters narrow it: a category no disclosure concerns, a date range in the far future and another client give no client; the client of the grant gives one; a cursor the provider did not issue is malformedRequest",
  spec: [T("disclosures/summary/0.2/spec.md:141 (client, category, from and to narrow the summary; each summary is computed only from the disclosures that match; both bounds inclusive)"), T("disclosures/summary/0.2/spec.md:142,287 (a provider MUST NOT accept a cursor it did not issue)"), T("disclosures/summary/0.2/spec.md:185 (an empty clients is a successful answer)")],
  clarify: q30, source: sDS2, requires: needs(DS2),
  steps: [...readGranted, summaryOk("summary-category", "d1", { category: "work_context" }), summaryOk("summary-future", "d2", { from: "2099-01-01T00:00:00Z" }), summaryOk("summary-client", "d3", { client: CLIENT_ID }), summaryOk("summary-other-client", "d4", { client: "did:example:nobody-took-part" }),
    summary("summary-forged-cursor", "d5", { cursor: "a-cursor-the-provider-never-issued" }, [err("malformedRequest", "d5", "K")])],
  terminal: "refused", reads: ["K"],
  completion: { thread: "d5", assert: [{ at: "K", thread: "d5", ceremony: "refused" }, pl("K", "d1", `${DS2}#response`, "clients", { length: 0 }), pl("K", "d2", `${DS2}#response`, "clients", { length: 0 }), pl("K", "d3", `${DS2}#response`, "clients", { length: 1 }), pl("K", "d4", `${DS2}#response`, "clients", { length: 0 })] },
});

// ---- (c) grants/list and grants/read-own: read-back ----------------------------------------------------------------------------------------------------------------------------------
const s82 = scenario(82, {
  doc: "44", census: "GLS-01, GLS-05, GLS-06", title: "the Management Client's list shows the grant with a client name the person can recognize; after the revocation the default list is empty and the list for status revoked shows that grant revoked",
  spec: [T("grants/list/0.1/spec.md:151 (status lists only grants with that status; absent means active)"), T("grants/list/0.1/spec.md:256 (each grant's client.name MUST be a name the person can recognize, not an opaque client identifier)")],
  source: sGL, requires: needs(GL),
  steps: [...readGranted, list("list-active", "K", "l1", {}, [got(`${GL}#response`, "l1", "K")]), revoke, list("list-active-after", "K", "l2", {}, [got(`${GL}#response`, "l2", "K")]), list("list-revoked", "K", "l3", { status: "revoked" }, [got(`${GL}#response`, "l3", "K")])],
  terminal: "completed", reads: ["K"],
  completion: completed("l3", "K", pl("K", "l1", `${GL}#response`, "grants", { length: 1 }), agree({ at: "K", thread: "l1", type: `${GL}#response` }, GRANT, "grants.0.grantId", "grant.grantId"), agree({ at: "K", thread: "l1", type: `${GL}#response` }, { at: "K", thread: "l1", type: `${GL}#response` }, "grants.0.client.name", "grants.0.client.id", false),
    pl("K", "l2", `${GL}#response`, "grants", { length: 0 }), pl("K", "l3", `${GL}#response`, "grants", { length: 1 }), agree({ at: "K", thread: "l3", type: `${GL}#response` }, GRANT, "grants.0.grantId", "grant.grantId"), pl("K", "l3", `${GL}#response`, "grants.0.status", { equals: "revoked" })),
});
const approve2 = step({ id: "approve-second", source: sGR, do: { initiate: { by: "K", to: "P", kind: "consent-decision", thread: "g2", args: { decision: "approve" } } }, expect: [{ at: "K", thread: "g2", received: { type: `${S}task-consent/request/0.1`, count: 1 } }] });
const s83 = scenario(83, {
  doc: "44", census: "GLS-01, GLS-04", title: "with two grants held, a Context Client's list under its token shows only the grant its token was issued under, while the Management Client's list shows both",
  spec: [T("grants/list/0.1/spec.md:112 (a request whose accessToken is a Context Client's token is answered with a grants list holding only that grant)"), T("grants/list/0.1/spec.md:259 (an HCP Provider MUST NOT disclose a grant issued to one HCP Client to any other; no cross-client disclosure)")],
  clarify: PENDING + " (question 19, a Context Client's token on grants/list)", source: sGL, requires: needs(GL),
  steps: [...readGranted, act("request-second", sGR, "C", "grants-request", "g2", {}, [got(NEXT, "g2"), { at: "C", thread: "g2", ceremony: "held" }]), approve2,
    act("resubmit-second", sGR, "C", "grants-request", "g2", {}, [got(`${GR}#response`, "g2")], "g2"),
    list("list-by-client", "C", "l1", { token: TOKEN }, [got(`${GL}#response`, "l1")]), list("list-by-manager", "K", "l2", {}, [got(`${GL}#response`, "l2", "K")])],
  terminal: "completed", reads: ["C"],
  completion: completed("l1", "C", pl("C", "l1", `${GL}#response`, "grants", { length: 1 }), agree({ at: "C", thread: "l1", type: `${GL}#response` }, GRANT, "grants.0.grantId", "grant.grantId"), pl("K", "l2", `${GL}#response`, "grants", { length: 2 })),
});
const s84 = scenario(84, {
  doc: "44", census: "GRO-02, GRN-03", title: "read-own carries directives as an empty list; after a renewal the new token reads the same grant",
  spec: [T("grants/read-own/0.1/spec.md:175,263 (directives are the directives that apply to the grant, empty when none applies; REQUIRED; question 18)"), T("grants/renew/0.1/spec.md:211 (a renewal gets a token under the same grant; nothing else changes)")],
  source: sRO, requires: needs(RO, RW),
  steps: [...readGranted, act("read-own", sRO, "C", "grants-read-own", "o1", { token: TOKEN }, [got(`${RO}#response`, "o1")]), act("renew", sRW, "C", "grants-renew", "w", {}, [got(`${RW}#response`, "w")]),
    act("read-own-new-token", sRO, "C", "grants-read-own", "o2", { token: { $received: { at: "C", type: `${RW}#response`, thread: "w", member: "accessToken" } } }, [got(`${RO}#response`, "o2")])],
  terminal: "completed", reads: ["C"],
  completion: completed("o2", "C", pl("C", "o1", `${RO}#response`, "directives", { length: 0 }), agree({ at: "C", thread: "o1", type: `${RO}#response` }, GRANT, "grant.grantId"), agree({ at: "C", thread: "o2", type: `${RO}#response` }, GRANT, "grant.grantId")),
});
const s85 = scenario(85, {
  doc: "44", census: "GRO-03, GLS-06, GRL-02", title: "after the Context Client relinquishes its grant, a read-own under the old token is refused with hcp:invalidToken and the Management Client's list for status revoked shows the grant",
  spec: [T("grants/read-own/0.1/spec.md:255,262 (a grant that is revoked is not returned: a token issued under it is hcp:invalidToken)"), T("grants/relinquish/0.1/spec.md:185 (relinquishment is a revocation: the grant ends at once)"), T("grants/list/0.1/spec.md:151 (status revoked lists the revoked grants)")],
  clarify: q2, source: sRO, requires: needs(RO, RL, GL),
  steps: [...readGranted, act("relinquish", sRL, "C", "grants-relinquish", "x", {}, [got(`${RL}#response`, "x")]), act("read-own-after", sRO, "C", "grants-read-own", "o", { token: TOKEN }, [err("hcp:invalidToken", "o")]), list("list-revoked", "K", "l", { status: "revoked" }, [got(`${GL}#response`, "l", "K")])],
  terminal: "completed", reads: ["K"], completion: completed("l", "K", pl("K", "l", `${GL}#response`, "grants", { length: 1 }), agree({ at: "K", thread: "l", type: `${GL}#response` }, GRANT, "grants.0.grantId", "grant.grantId")),
});

// ---- (d) discovery and the version ladders: the provider's side ------------------------------------------------------------------------------------------------------------------
const disc = (id: string, cap: string, args: Record<string, unknown>, expect: Check[]): ScenarioStep => step({ id, source: sGR, do: { initiate: { by: "C", to: "P", kind: "discovery", capture: cap, args } }, expect });
const s86 = scenario(86, {
  doc: "44", census: "X-17, X-16", title: "the provider advertises through trust-task-discovery the audit, summary and list versions it serves, by their exact Type URIs, and no version of those families that it does not serve",
  spec: [T("audit/read/0.1/spec.md:94 (a provider advertises the task through trust-task-discovery; a provider MUST NOT list a conformance identifier for the carriage in HCP conformsTo)"), "trust-task-discovery 0.4 payload.schema.json, Response: supportedTypes lists the bare Type URIs the responding party supports, one entry per version (the specification is not vendored in this repository)"],
  clarify: q1, source: sGR, requires: needs(AR, DS1, DS2, GL),
  steps: [step({ id: "connect", do: { connect: "all" } }), disc("ask-discovery", "d", { patterns: ["hcp/*"] }, [got(`${DISC}#response`, "d")])], terminal: "completed", reads: ["C"],
  completion: completed("d", "C", ...[AR, DS1, DS2, GL, RO].map((u) => pl("C", "d", `${DISC}#response`, "supportedTypes", { includes: u })), ...[U("hcp/audit/read", "0.2"), U("hcp/disclosures/summary", "0.3"), U("hcp/grants/list", "0.2")].map((u) => pl("C", "d", `${DISC}#response`, "supportedTypes", { excludes: u }))),
});
const s87 = scenario(87, {
  doc: "44", census: "X-16", title: "a version of audit/read, disclosures/summary, grants/list and entries/get that the provider does not serve is refused with unsupportedVersion",
  spec: [T("audit/read/0.1/spec.md:300 (unsupported-version is unsupportedVersion)"), T("disclosures/summary/0.2/spec.md:295 (the same)"), T("grants/list/0.1/spec.md:250 (the same; the provider never serves a different HCP version silently)"), T("entries/get/0.3/spec.md:319 (the same)")],
  clarify: UNSETTLED, source: sAR, requires: needs(AR, DS2, GL),
  steps: [...readGranted, audit("audit-0.2", "a1", { version: "0.2" }, [err("unsupportedVersion", "a1", "K")]), summary("summary-0.3", "a2", { version: "0.3" }, [err("unsupportedVersion", "a2", "K")]),
    list("list-0.2", "K", "a3", { version: "0.2" }, [err("unsupportedVersion", "a3", "K")]), act("get-0.4", sEG3, "C", "entries-get", "a4", { token: TOKEN, ref: REF, version: "0.4" }, [errOrGate("unsupportedVersion", "a4")])],
  terminal: "refused", reads: ["C"], completion: { thread: "a4", assert: [{ at: "C", thread: "a4", ceremony: "refused" }] },
});
const s88 = scenario(88, {
  doc: "44", census: "X-16", title: "the provider serves each version of disclosures/summary and entries/get that it serves, and answers each in the version asked (0.1 and 0.2 of the summary; 0.1, 0.2 and 0.3 of get)",
  spec: [T("disclosures/summary/0.2/spec.md:307-309 (version 0.2 declares extends 0.1 and only adds: a 0.1 request is answered as 0.1)"), T("entries/get/0.3/spec.md:319 (a provider never serves a different HCP version silently: it answers a version it serves in that version)")],
  source: sDS1, requires: needs(DS1, DS2, EG1, EG2, EG3),
  steps: [...readGranted, summaryOk("summary-0.1", "d1", {}, [], "1"), summaryOk("summary-0.2", "d2", {}, [], "2"),
    act("get-0.1", sEG1, "C", "entries-get", "t1", { token: TOKEN, ref: REF, version: "0.1" }, [got(`${EG1}#response`, "t1")]), act("get-0.2", sEG2, "C", "entries-get", "t2", { token: TOKEN, ref: REF, version: "0.2" }, [got(`${EG2}#response`, "t2")]),
    act("get-0.3", sEG3, "C", "entries-get", "t3", { token: TOKEN, ref: REF, version: "0.3" }, [got(`${EG3}#response`, "t3")])],
  terminal: "completed", reads: ["C"], completion: completed("t3", "C", pl("K", "d1", `${DS1}#response`, "clients", { length: 1 }), pl("K", "d2", `${DS2}#response`, "clients", { length: 1 })),
});

export const auditScenarios: Scenario[] = [s60, s61, s62, s63, s64, s65, s66, s67, s68, s69, s70, s71, s72, s73, s74, s75, s76, s77, s78, s79, s80, s81, s82, s83, s84, s85, s86, s87, s88];
void setup; void approve; void RV;

/** The whole group BH-HCP: tranche 1 (docs/42, the grant lifecycle), tranche 2 (docs/43, the entries/* tasks) and tranche 3 (docs/44, the audit log, the disclosure summary, discovery and the version ladders). */
export const bhFileAll: ScenarioFile = {
  ...bhFileT2,
  ceremony: { ...bhFileT2.ceremony, name: "HCP behaviour: the grant lifecycle, the entries/* tasks, the audit log, the disclosure summary and the version ladders (refusal and security paths, state changes, read-back)", choreography: `${bhFileT2.ceremony.choreography} Tranche 3 (docs/44-hcp-behavioural-audit.md) reads back what the earlier steps of a scenario did: the Management Client reads the audit log and the disclosure summary, the grants list and read-own show a revocation, a relinquishment and a renewal, and the provider's discovery answer and its refusal of an unserved version are checked.` },
  scenarios: [...bhFileT2.scenarios, ...auditScenarios],
};
