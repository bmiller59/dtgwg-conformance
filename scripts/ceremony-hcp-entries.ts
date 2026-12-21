// SPDX-License-Identifier: Apache-2.0
// Authoring source of the behavioural HCP group BH-HCP, tranche 2, the entries/* tasks (docs/43): create, query, get, revise, withdraw, confirm, hard-delete, restrict-purposes and
// set-categories, each scenario cited to its census row and the specification line it rests on. A sibling of scripts/ceremony-hcp-behavioural.ts (tranche 1, docs/42): that file's
// helpers build the scenario, this file's scenarios continue its numbering (BH-HCP-025 onward), and scripts/generate-bh-hcp.ts writes both into vectors/bh-hcp/bh-hcp.json.
// Same method: a Context Client `C` (TSP), the person's Management Client `K` (DIDComm) and a provider `P`; a scenario outcome, never a conformance count.
import type { Check, Scenario, ScenarioFile, ScenarioStep } from "../src/ceremony/scenario.ts";
import { hcpSource } from "../src/hcp/source.ts";
import { approve, createEntry, granted, queryEntries, setup } from "./ceremony-hcp.ts";
import { PENDING, T, act, bhFile, err, got, scenario, step } from "./ceremony-hcp-behavioural.ts";

const S = "https://trusttasks.org/spec/";
const PROFILE = "ceremony-scenarios";
const U = (slug: string, v: string): string => `${S}${slug}/${v}`;
const src = (slug: string, v: string) => hcpSource(`hcp/${slug}`, v, PROFILE);
const GR = U("hcp/grants/request", "0.1"), EQ = U("hcp/entries/query", "0.1"), EC = U("hcp/entries/create", "0.1");
const EG = U("hcp/entries/get", "0.3"), ER = U("hcp/entries/revise", "0.3"), EW = U("hcp/entries/withdraw", "0.3"), ECF = U("hcp/entries/confirm", "0.1"), EHD = U("hcp/entries/hard-delete", "0.1");
const ERP = U("hcp/entries/restrict-purposes", "0.1"), ESC = U("hcp/entries/set-categories", "0.1");
const sEQ = src("entries/query", "0.1"), sEC = src("entries/create", "0.1"), sEG = src("entries/get", "0.3"), sER = src("entries/revise", "0.3"), sEW = src("entries/withdraw", "0.3");
const sECF = src("entries/confirm", "0.1"), sEHD = src("entries/hard-delete", "0.1"), sERP = src("entries/restrict-purposes", "0.1"), sESC = src("entries/set-categories", "0.1"), sGR = src("grants/request", "0.1");
const OTHER_PURPOSE = "https://registry.trustoverip.org/dtg/purpose/personalisation/1";
const NEXT = `${S}trust-task-next-step/0.1`;

const TOKEN = { $received: { at: "C", type: `${GR}#response`, thread: "g", member: "accessToken" } };
/** The id the Management Client was given for the entry it created (thread `e`), and the grant-scoped ref the Context Client was disclosed (thread `q`). */
const ENTRY_ID = { $received: { at: "K", type: `${EC}#response`, thread: "e", member: "entry.id" } };
const REF = { $received: { at: "C", type: `${EQ}#response`, thread: "q", member: "entries.0.ref" } };
const UNKNOWN_REF = "hcp-ref-unknown";

/** A check on one member of a document that reached a participant (the `payload` check, docs/43). */
const pl = (at: string, thread: string, type: string, member: string, test: { equals?: unknown; present?: boolean; absent?: boolean; length?: number }): Check => ({ at, thread, payload: { type, member, ...test } });

/** One document the named participant builds and sends, with the checks on what comes back; `s` is the task version the step cites. */
const send = (id: string, s: ScenarioStep["source"], by: "C" | "K", kind: string, cap: string, args: Record<string, unknown>, expect: Check[], thread?: string): ScenarioStep => act(id, s, by, kind, cap, args, expect, thread);
const ok = (type: string, thread: string, at: string): Check => got(type, thread, at);

// the Management Client writes one entry carrying a language, so a revision that does not replace the content whole shows
const createLang = step({ id: "create-entry", source: sEC, do: { initiate: { by: "K", to: "P", kind: "entries-create", capture: "e", args: { value: "Prefers a window seat", language: "en" } } }, expect: [got(`${EC}#response`, "e", "K")] });
const createSecond = send("create-second-entry", sEC, "K", "entries-create", "e2", { value: "Prefers a quiet seat" }, [got(`${EC}#response`, "e2", "K")]);
const writeReq = step({ id: "request", source: sGR, do: { initiate: { by: "C", to: "P", kind: "grants-request", capture: "g", args: { write: true } } }, expect: [got(NEXT, "g"), { at: "C", thread: "g", ceremony: "held" }] });
const writeResubmit = step({ id: "resubmit", source: sGR, do: { initiate: { by: "C", to: "P", kind: "grants-request", thread: "g", args: { write: true } } }, expect: [got(`${GR}#response`, "g"), { at: "C", thread: "g", ceremony: "completed" }] });
/** A write and read grant to the Context Client, then the Management Client's entry and the client's query (so it holds the entry's ref). */
const writeGranted = [...setup, writeReq, approve("approve"), writeResubmit, createEntry, queryEntries];
const readGranted = [...granted, createEntry, queryEntries];
const get = (id: string, by: "C" | "K", cap: string, args: Record<string, unknown>, expect: Check[]): ScenarioStep => send(id, sEG, by, "entries-get", cap, args, expect);
const mcGet = (id: string, cap: string, expect: Check[]): ScenarioStep => get(id, "K", cap, { entryId: ENTRY_ID }, expect);
const revise = (id: string, by: "C" | "K", cap: string, args: Record<string, unknown>, expect: Check[]): ScenarioStep => send(id, sER, by, "entries-revise", cap, args, expect);
const withdraw = (id: string, by: "C" | "K", cap: string, args: Record<string, unknown>, expect: Check[]): ScenarioStep => send(id, sEW, by, "entries-withdraw", cap, args, expect);
const gov = (kind: string, s: ScenarioStep["source"]) => (id: string, by: "C" | "K", cap: string, args: Record<string, unknown>, expect: Check[]): ScenarioStep => send(id, s, by, kind, cap, args, expect);
const confirm = gov("entries-confirm", sECF), hardDelete = gov("entries-hard-delete", sEHD), restrict = gov("entries-restrict-purposes", sERP), setCategories = gov("entries-set-categories", sESC);
const queryAgain = (id: string, cap: string, args: Record<string, unknown>, expect: Check[]): ScenarioStep => send(id, sEQ, "C", "entries-query", cap, args, expect);
const needs = (...u: string[]): string[] => u;

const q6 = PENDING + " (question 6, naming the entry)";
const q56 = PENDING + " (question 56, a Management Client without a token)";

const s25 = scenario(25, {
  doc: "43", census: "ECR-04", title: "entries/create with declarationType person-declared and a confidence that is not null is refused with malformedRequest; the same entry without a confidence is written",
  spec: [T("entries/create/0.2/spec.md:210 (confidence is REQUIRED and non-null when declarationType is model-inferred, and null or absent otherwise; a write that breaks this is malformedRequest, which the schema does not check); entries/create 0.1 states the same")],
  source: sEC, steps: [...setup, send("create-confident", sEC, "K", "entries-create", "c1", { confidence: "high" }, [err("malformedRequest", "c1", "K")]), send("create-plain", sEC, "K", "entries-create", "c2", {}, [got(`${EC}#response`, "c2", "K")])],
  terminal: "completed", reads: ["K"], completion: { thread: "c2", assert: [{ at: "K", thread: "c2", ceremony: "completed" }] },
});
const s26 = scenario(26, {
  doc: "43", census: "ECR-06", title: "entries/create carrying classification.permittedPurposes is refused with malformedRequest (only the person's governance operation sets it); the same entry without it is written",
  spec: [T("entries/create/0.2/spec.md:213 (classification.permittedPurposes is not a create member; a create carrying it is malformedRequest); entries/create/0.1/spec.md:206 states the same")],
  clarify: PENDING + " (question 7, classification.permittedPurposes on a create)",
  source: sEC, steps: [...setup, send("create-with-narrowing", sEC, "K", "entries-create", "c1", { permittedPurposes: ["https://registry.trustoverip.org/dtg/purpose/task-execution/1"] }, [err("malformedRequest", "c1", "K")]), send("create-plain", sEC, "K", "entries-create", "c2", {}, [got(`${EC}#response`, "c2", "K")])],
  terminal: "completed", reads: ["K"], completion: { thread: "c2", assert: [{ at: "K", thread: "c2", ceremony: "completed" }] },
});
const s27 = scenario(27, {
  doc: "43", census: "EGT-01, EGT-05", title: "the Context Client reads, by the ref it was disclosed, one entry under its token: the answer is a disclosure (a ref, no id), with directives present as an empty list",
  spec: [T("entries/get/0.3/spec.md:184,247 (the Context Client names the entry by ref and receives a Disclosure, which carries a grant-scoped ref instead of the entry's id)"), T("entries/get/0.3/spec.md:250 (every result to a Context Client carries directives, empty when none applies; question 42)")],
  source: sEG, requires: needs(EG),
  steps: [...readGranted, get("get-by-ref", "C", "t", { token: TOKEN, ref: REF }, [ok(`${EG}#response`, "t", "C"), pl("C", "t", `${EG}#response`, "entry.ref", { present: true }), pl("C", "t", `${EG}#response`, "entry.id", { absent: true }), pl("C", "t", `${EG}#response`, "directives", { length: 0 })])],
  terminal: "completed", reads: ["C"], completion: { thread: "t", assert: [{ at: "C", thread: "t", ceremony: "completed" }, pl("C", "t", `${EG}#response`, "entry.content.value", { equals: "Prefers a window seat" })] },
});
const s28 = scenario(28, {
  doc: "43", census: "EQ-04, EQ-05", title: "a query discloses an entry as a grant-scoped ref with no id, no subject and no record, and the result carries directives as an empty list",
  spec: [T("entries/query/0.1/spec.md:225 (each entry is a Disclosure that carries a grant-scoped ref instead of the entry's stable id; HCP 7.4)"), T("entries/query/0.1/spec.md:229 (every result to a Context Client carries directives, empty when none applies; question 42)")],
  source: sEQ,
  steps: readGranted, terminal: "completed", reads: ["C"],
  completion: { thread: "q", assert: [{ at: "C", thread: "q", ceremony: "completed" }, pl("C", "q", `${EQ}#response`, "entries.0.ref", { present: true }), pl("C", "q", `${EQ}#response`, "entries.0.id", { absent: true }),
    pl("C", "q", `${EQ}#response`, "entries.0.subject", { absent: true }), pl("C", "q", `${EQ}#response`, "entries.0.record", { absent: true }), pl("C", "q", `${EQ}#response`, "directives", { length: 0 })] },
});
const s29 = scenario(29, {
  doc: "43", census: "EQ-03", title: "a query with maxEntries 1 over two matching entries discloses one, and one with maxEntries 5 discloses both (never padded, never more than asked)",
  spec: [T("entries/query/0.1/spec.md:225 (at most the lesser of maxEntries and 20 entries; maxEntries is a ceiling, not a target, and the provider never pads the result; HCP 7.2)")],
  source: sEQ,
  steps: [...granted, createEntry, createSecond, queryAgain("query-one", "q", { maxEntries: 1 }, [got(`${EQ}#response`, "q"), pl("C", "q", `${EQ}#response`, "entries", { length: 1 })]), queryAgain("query-five", "q2", { maxEntries: 5 }, [got(`${EQ}#response`, "q2")])],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [{ at: "C", thread: "q2", ceremony: "completed" }, pl("C", "q2", `${EQ}#response`, "entries", { length: 2 })] },
});
const s30 = scenario(30, {
  doc: "43", census: "EGT-01", title: "entries/get naming the entry by both ref and entryId, or by neither, is refused with malformedRequest; naming it by entryId alone succeeds for the Management Client",
  spec: [T("entries/get/0.3/spec.md:184 (ref or entryId names the entry; exactly one is present, both or neither is malformedRequest; the schema does not check it)")], clarify: q6,
  source: sEG, requires: needs(EG),
  steps: [...granted, createEntry, get("get-both", "K", "t1", { entryId: ENTRY_ID, ref: UNKNOWN_REF }, [err("malformedRequest", "t1", "K")]),
    get("get-neither", "K", "t2", {}, [err("malformedRequest", "t2", "K")]), mcGet("get-by-id", "t3", [got(`${EG}#response`, "t3", "K")])],
  terminal: "completed", reads: ["K"], completion: { thread: "t3", assert: [{ at: "K", thread: "t3", ceremony: "completed" }] },
});
const s31 = scenario(31, {
  doc: "43", census: "EGT-01", title: "a Context Client that names an entry by entryId is refused with permissionDenied; by the ref it was disclosed, the same read succeeds",
  spec: [T("entries/get/0.3/spec.md:142 (a Context Client names only entries disclosed to it under the same grant, by ref; one that names an entry by entryId is permissionDenied)")], clarify: q6,
  source: sEG, requires: needs(EG),
  steps: [...readGranted, get("get-by-id-as-client", "C", "t1", { token: TOKEN, entryId: ENTRY_ID }, [err("permissionDenied", "t1")]), get("get-by-ref", "C", "t2", { token: TOKEN, ref: REF }, [got(`${EG}#response`, "t2")])],
  terminal: "completed", reads: ["C"], completion: { thread: "t2", assert: [{ at: "C", thread: "t2", ceremony: "completed" }] },
});
const s32 = scenario(32, {
  doc: "43", census: "EGT-02", title: "entries/get 0.3 under a token without a purpose is refused with malformedRequest; with the approved purpose it succeeds",
  spec: [T("entries/get/0.3/spec.md:185,329 (purpose is REQUIRED in a request that carries accessToken; a token-carrying request without it is malformedRequest; the schema's required list no longer has it)")],
  source: sEG, requires: needs(EG),
  steps: [...readGranted, get("get-no-purpose", "C", "t1", { token: TOKEN, ref: REF, omitPurpose: true }, [err("malformedRequest", "t1")]), get("get-with-purpose", "C", "t2", { token: TOKEN, ref: REF }, [got(`${EG}#response`, "t2")])],
  terminal: "completed", reads: ["C"], completion: { thread: "t2", assert: [{ at: "C", thread: "t2", ceremony: "completed" }] },
});
const s33 = scenario(33, {
  doc: "43", census: "EGT-03", title: "entries/get for a purpose the grant does not approve, and for a ref that names no entry, are both refused with permissionDenied and one and the same message",
  spec: [T("entries/get/0.3/spec.md:313 (not authorized: an entry that does not exist, whose ref belongs to another grant, or for which purpose is not approved; permissionDenied with one fixed message whatever the reason, so that entry existence is not disclosed; HCP 5.2.2, 5.5)")],
  source: sEG, requires: needs(EG),
  steps: [...readGranted, get("get-other-purpose", "C", "t1", { token: TOKEN, ref: REF, otherPurpose: true }, [err("permissionDenied", "t1")]), get("get-unknown-ref", "C", "t2", { token: TOKEN, ref: UNKNOWN_REF }, [err("permissionDenied", "t2")])],
  terminal: "refused", reads: ["C"], completion: { thread: "t2", assert: [{ at: "C", thread: "t2", ceremony: "refused" }, { agree: { a: { at: "C", thread: "t1", type: `${S}trust-task-error/0.6` }, b: { at: "C", thread: "t2", type: `${S}trust-task-error/0.6` }, member: "message" } }] },
});
const s34 = scenario(34, {
  doc: "43", census: "EGT-04, EGT-05", title: "the Management Client reads an entry by its id with no token and no purpose: it gets the whole Entry (with its id), and directives is null",
  spec: [T("entries/get/0.3/spec.md:146 (without accessToken the request is the enrolled Management Client's, names the entry by entryId, and the result's entry is the whole Entry, not a Disclosure, with directives null; purpose may be omitted)"), T("entries/get/0.3/spec.md:247,250 (the whole Entry for a Management Client; directives null, question 42)")], clarify: q56,
  source: sEG, requires: needs(EG),
  steps: [...granted, createEntry, mcGet("get-as-manager", "t", [got(`${EG}#response`, "t", "K"), pl("K", "t", `${EG}#response`, "entry.id", { present: true }), pl("K", "t", `${EG}#response`, "entry.record.status", { equals: "active" }), pl("K", "t", `${EG}#response`, "directives", { equals: null })])],
  terminal: "completed", reads: ["K"], completion: { thread: "t", assert: [{ at: "K", thread: "t", ceremony: "completed" }, pl("K", "t", `${EG}#response`, "entry.subject.id", { present: true })] },
});
const s35 = scenario(35, {
  doc: "43", census: "ERV-01, ERV-05", title: "the Management Client revises an entry: the new version replaces the content whole and the version is 2; a second revision on the stale version 1 is refused with hcp:versionConflict and changes nothing",
  spec: [T("entries/revise/0.3/spec.md:224,303 (content is the revised content, whole; the response carries the entry with its version incremented by 1)"), T("entries/revise/0.3/spec.md:389 (expectedVersion is not the current version: hcp:versionConflict, retryable false, nothing changed)")],
  source: sER, requires: needs(ER, EG),
  steps: [...granted, createLang,
    revise("revise", "K", "r1", { entryId: ENTRY_ID, expectedVersion: 1, value: "Prefers an aisle seat" }, [got(`${ER}#response`, "r1", "K"), pl("K", "r1", `${ER}#response`, "entry.record.version", { equals: 2 }), pl("K", "r1", `${ER}#response`, "entry.content.value", { equals: "Prefers an aisle seat" }), pl("K", "r1", `${ER}#response`, "entry.content.language", { absent: true })]),
    revise("revise-stale", "K", "r2", { entryId: ENTRY_ID, expectedVersion: 1, value: "Prefers a middle seat" }, [err("hcp:versionConflict", "r2", "K")]),
    mcGet("get-after", "t", [got(`${EG}#response`, "t", "K"), pl("K", "t", `${EG}#response`, "entry.content.value", { equals: "Prefers an aisle seat" }), pl("K", "t", `${EG}#response`, "entry.record.version", { equals: 2 })])],
  terminal: "completed", reads: ["K"], completion: { thread: "t", assert: [{ at: "K", thread: "t", ceremony: "completed" }] },
});
const s36 = scenario(36, {
  doc: "43", census: "ERV-02", title: "entries/revise naming the entry by both ref and entryId, or by neither, is refused with malformedRequest; a Context Client holding a write grant that names it by entryId is refused with permissionDenied",
  spec: [T("entries/revise/0.3/spec.md:222 (ref or entryId names the entry; exactly one is present, both or neither is malformedRequest)"), T("entries/revise/0.3/spec.md:175 (a Context Client that names the entry by entryId is permissionDenied)")], clarify: q6,
  source: sER, requires: needs(ER),
  steps: [...writeGranted, revise("revise-both", "K", "r1", { entryId: ENTRY_ID, ref: UNKNOWN_REF }, [err("malformedRequest", "r1", "K")]), revise("revise-neither", "K", "r2", {}, [err("malformedRequest", "r2", "K")]),
    revise("revise-by-id-as-client", "C", "r3", { token: TOKEN, entryId: ENTRY_ID }, [err("permissionDenied", "r3")])],
  terminal: "refused", reads: ["C"], completion: { thread: "r3", assert: [{ at: "C", thread: "r3", ceremony: "refused" }] },
});
const s37 = scenario(37, {
  doc: "43", census: "ERV-04", title: "a Context Client holding a read-only grant revises an entry it was disclosed: refused with permissionDenied (the grant must let the caller write the entry's categories)",
  spec: [T("entries/revise/0.3/spec.md:175 (the grant MUST let the caller write the entry's categories; anything else is permissionDenied with one fixed message)"), T("entries/revise/0.3/spec.md:387 (not authorized: an entry outside the caller's write scope)")],
  source: sER, requires: needs(ER),
  steps: [...readGranted, revise("revise-under-read-grant", "C", "r", { token: TOKEN, ref: REF }, [err("permissionDenied", "r")])],
  terminal: "refused", reads: ["C"], completion: { thread: "r", assert: [{ at: "C", thread: "r", ceremony: "refused" }] },
});
const s38 = scenario(38, {
  doc: "43", census: "ERV-04, ERV-05", title: "a Context Client holding a write grant revises an entry by the ref it was disclosed: the answer is a disclosure (the same ref, no id) at version 2",
  spec: [T("entries/revise/0.3/spec.md:303 (the answer is the revised entry, a Disclosure for a Context Client, with its version incremented by 1; the entry's id, and its ref under the grant, are unchanged)")],
  source: sER, requires: needs(ER),
  steps: [...writeGranted, revise("revise-by-ref", "C", "r", { token: TOKEN, ref: REF }, [got(`${ER}#response`, "r"), pl("C", "r", `${ER}#response`, "entry.version", { equals: 2 }), pl("C", "r", `${ER}#response`, "entry.ref", { present: true }), pl("C", "r", `${ER}#response`, "entry.id", { absent: true })])],
  terminal: "completed", reads: ["C"], completion: { thread: "r", assert: [{ at: "C", thread: "r", ceremony: "completed" }, pl("C", "r", `${ER}#response`, "entry.content.value", { equals: "Prefers an aisle seat" })] },
});
const s39 = scenario(39, {
  doc: "43", census: "ERV-05", title: "entries/revise 0.3 without a purpose is refused with malformedRequest; with one the Management Client's revision succeeds",
  spec: [T("entries/revise/0.3/spec.md:220 (purpose is REQUIRED: a missing or malformed purpose is malformedRequest; a Management Client's request names one too)")],
  source: sER, requires: needs(ER),
  steps: [...granted, createEntry, revise("revise-no-purpose", "K", "r1", { entryId: ENTRY_ID, omitPurpose: true }, [err("malformedRequest", "r1", "K")]), revise("revise-with-purpose", "K", "r2", { entryId: ENTRY_ID }, [got(`${ER}#response`, "r2", "K")])],
  terminal: "completed", reads: ["K"], completion: { thread: "r2", assert: [{ at: "K", thread: "r2", ceremony: "completed" }] },
});
const s40 = scenario(40, {
  doc: "43", census: "ERV-03", title: "after the person rejects an entry, a Context Client holding a write grant that revises it is refused with permissionDenied",
  spec: [T("entries/revise/0.3/spec.md:177 (a Context Client MUST NOT revise an entry whose current version the Context Subject has rejected; a provider refuses such a revision with permissionDenied); entries/confirm/0.1/spec.md:306 (rejecting appends a rejected record)")],
  clarify: PENDING + " (question 9, revising a rejected version)",
  source: sER, requires: needs(ER, ECF),
  steps: [...writeGranted, confirm("reject", "K", "x", { entryId: ENTRY_ID, disposition: "rejected" }, [got(`${ECF}#response`, "x", "K")]), revise("revise-rejected", "C", "r", { token: TOKEN, ref: REF }, [err("permissionDenied", "r")])],
  terminal: "refused", reads: ["C"], completion: { thread: "r", assert: [{ at: "C", thread: "r", ceremony: "refused" }] },
});
const s41 = scenario(41, {
  doc: "43", census: "EWD-01, EWD-04, EGT-04", title: "the Management Client withdraws an entry: the answer says status deleted; the Management Client still reads it (status deleted), and the Context Client's query no longer discloses it",
  spec: [T("entries/withdraw/0.3/spec.md:206 (the answer carries the entry as named, status deleted and respondedAt)"), T("entries/get/0.3/spec.md:146 (the Management Client reads an entry in any status)"), T("entries/query/0.1/spec.md:225 and entries/restrict-purposes/0.1/spec.md:309 (an entry that is not active is not disclosed)")],
  source: sEW, requires: needs(EW, EG),
  steps: [...readGranted, withdraw("withdraw", "K", "w", { entryId: ENTRY_ID }, [got(`${EW}#response`, "w", "K"), pl("K", "w", `${EW}#response`, "status", { equals: "deleted" }), pl("K", "w", `${EW}#response`, "respondedAt", { present: true })]),
    mcGet("get-after", "t", [got(`${EG}#response`, "t", "K"), pl("K", "t", `${EG}#response`, "entry.record.status", { equals: "deleted" })]), queryAgain("query-after", "q2", {}, [got(`${EQ}#response`, "q2"), pl("C", "q2", `${EQ}#response`, "entries", { length: 0 })])],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [{ at: "C", thread: "q2", ceremony: "completed" }] },
});
const s42 = scenario(42, {
  doc: "43", census: "EWD-02", title: "withdrawing an entry that is already withdrawn succeeds again, with status deleted",
  spec: [T("entries/withdraw/0.3/spec.md:267 (a new document withdrawing an entry already deleted succeeds with the same result)")], clarify: PENDING + " (question 10, withdrawing a withdrawn entry)",
  source: sEW, requires: needs(EW),
  steps: [...granted, createEntry, withdraw("withdraw", "K", "w1", { entryId: ENTRY_ID }, [got(`${EW}#response`, "w1", "K")]), withdraw("withdraw-again", "K", "w2", { entryId: ENTRY_ID }, [got(`${EW}#response`, "w2", "K"), pl("K", "w2", `${EW}#response`, "status", { equals: "deleted" })])],
  terminal: "completed", reads: ["K"], completion: { thread: "w2", assert: [{ at: "K", thread: "w2", ceremony: "completed" }] },
});
const s43 = scenario(43, {
  doc: "43", census: "EWD-03, EGT-03", title: "a Context Client holding a write grant withdraws an entry: by entryId it is refused with permissionDenied, by its ref it succeeds and the answer carries the ref and no id; the entry is then no longer readable by ref",
  spec: [T("entries/withdraw/0.3/spec.md:104 (a Context Client names only an entry disclosed to it, by ref; by entryId it is permissionDenied)"), T("entries/withdraw/0.3/spec.md:206 (a Context Client gets its ref back, never the id)"), T("entries/get/0.3/spec.md:313 (an entry that is not active is permissionDenied)")], clarify: q6,
  source: sEW, requires: needs(EW, EG),
  steps: [...writeGranted, withdraw("withdraw-by-id-as-client", "C", "w1", { token: TOKEN, entryId: ENTRY_ID }, [err("permissionDenied", "w1")]),
    withdraw("withdraw-by-ref", "C", "w2", { token: TOKEN, ref: REF }, [got(`${EW}#response`, "w2"), pl("C", "w2", `${EW}#response`, "ref", { present: true }), pl("C", "w2", `${EW}#response`, "entryId", { absent: true }), pl("C", "w2", `${EW}#response`, "status", { equals: "deleted" })]),
    get("get-withdrawn", "C", "t", { token: TOKEN, ref: REF }, [err("permissionDenied", "t")])],
  terminal: "refused", reads: ["C"], completion: { thread: "t", assert: [{ at: "C", thread: "t", ceremony: "refused" }] },
});
const s44 = scenario(44, {
  doc: "43", census: "EWD-03", title: "a Context Client holding a read-only grant withdraws an entry it was disclosed: refused with permissionDenied (the entry must be one the grant lets the caller write)",
  spec: [T("entries/withdraw/0.3/spec.md:104 (the entry MUST be one the grant lets the caller write; anything else is permissionDenied with one fixed message)"), T("entries/withdraw/0.3/spec.md:255 (not authorized: an entry outside the caller's write scope)")],
  source: sEW, requires: needs(EW),
  steps: [...readGranted, withdraw("withdraw-under-read-grant", "C", "w", { token: TOKEN, ref: REF }, [err("permissionDenied", "w")])],
  terminal: "refused", reads: ["C"], completion: { thread: "w", assert: [{ at: "C", thread: "w", ceremony: "refused" }] },
});
const s45 = scenario(45, {
  doc: "43", census: "EWD-05", title: "entries/withdraw 0.3 without a purpose is refused with malformedRequest; with one the Management Client's withdrawal succeeds",
  spec: [T("entries/withdraw/0.3/spec.md:147 (purpose is REQUIRED: a missing or malformed purpose is malformedRequest; a Management Client's request names one too)")],
  source: sEW, requires: needs(EW),
  steps: [...granted, createEntry, withdraw("withdraw-no-purpose", "K", "w1", { entryId: ENTRY_ID, omitPurpose: true }, [err("malformedRequest", "w1", "K")]), withdraw("withdraw-with-purpose", "K", "w2", { entryId: ENTRY_ID }, [got(`${EW}#response`, "w2", "K")])],
  terminal: "completed", reads: ["K"], completion: { thread: "w2", assert: [{ at: "K", thread: "w2", ceremony: "completed" }] },
});
const s46 = scenario(46, {
  doc: "43", census: "ECF-01", title: "a Context Client asks to confirm an entry: refused with permissionDenied, and no confirmation record is appended",
  spec: [T("entries/confirm/0.1/spec.md:133 (confirming or rejecting is a governance operation: any caller other than a Management Client acting for the Authorizing Principal receives not authorized, permissionDenied with one fixed message)")], clarify: q56,
  source: sECF, requires: needs(ECF, EG),
  steps: [...granted, createEntry, confirm("confirm-as-client", "C", "x", { entryId: ENTRY_ID }, [err("permissionDenied", "x")]), mcGet("get-after", "t", [got(`${EG}#response`, "t", "K"), pl("K", "t", `${EG}#response`, "entry.record.provenance.confirmations", { absent: true })])],
  terminal: "completed", reads: ["K"], completion: { thread: "t", assert: [{ at: "K", thread: "t", ceremony: "completed" }] },
});
const s47 = scenario(47, {
  doc: "43", census: "EHD-01", title: "a Context Client asks to hard-delete an entry: refused with permissionDenied, and the Management Client still reads the entry",
  spec: [T("entries/hard-delete/0.1/spec.md:95 (hard deletion is a governance operation: a Context Client cannot perform it; any other caller is permissionDenied with one fixed message)")], clarify: q56,
  source: sEHD, requires: needs(EHD, EG),
  steps: [...granted, createEntry, hardDelete("hard-delete-as-client", "C", "x", { entryId: ENTRY_ID }, [err("permissionDenied", "x")]), mcGet("get-after", "t", [got(`${EG}#response`, "t", "K")])],
  terminal: "completed", reads: ["K"], completion: { thread: "t", assert: [{ at: "K", thread: "t", ceremony: "completed" }] },
});
const s48 = scenario(48, {
  doc: "43", census: "ERP-01", title: "a Context Client asks to restrict an entry's purposes: refused with permissionDenied, and the entry is still disclosed to its query",
  spec: [T("entries/restrict-purposes/0.1/spec.md:129 (restricting an entry's purposes is a governance operation: any caller other than a Management Client acting for the Authorizing Principal is permissionDenied)")], clarify: q56,
  source: sERP, requires: needs(ERP),
  steps: [...readGranted, restrict("restrict-as-client", "C", "x", { entryId: ENTRY_ID, permittedPurposes: [OTHER_PURPOSE] }, [err("permissionDenied", "x")]), queryAgain("query-after", "q2", {}, [got(`${EQ}#response`, "q2"), pl("C", "q2", `${EQ}#response`, "entries", { length: 1 })])],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [{ at: "C", thread: "q2", ceremony: "completed" }] },
});
const s49 = scenario(49, {
  doc: "43", census: "ESC-01", title: "a Context Client asks to change an entry's categories: refused with permissionDenied, and the entry is still disclosed to its query",
  spec: [T("entries/set-categories/0.1/spec.md:130 (changing an entry's categories is a governance operation: any caller other than a Management Client acting for the Authorizing Principal is permissionDenied)")], clarify: q56,
  source: sESC, requires: needs(ESC),
  steps: [...readGranted, setCategories("set-categories-as-client", "C", "x", { entryId: ENTRY_ID }, [err("permissionDenied", "x")]), queryAgain("query-after", "q2", {}, [got(`${EQ}#response`, "q2"), pl("C", "q2", `${EQ}#response`, "entries", { length: 1 })])],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [{ at: "C", thread: "q2", ceremony: "completed" }] },
});
const s50 = scenario(50, {
  doc: "43", census: "ECF-02", title: "the Management Client confirms an entry on a stale expectedVersion: refused with hcp:versionConflict, and no confirmation record is appended",
  spec: [T("entries/confirm/0.1/spec.md:293 (expectedVersion is not the entry's current version: hcp:versionConflict, retryable false; nothing changes)")],
  source: sECF, requires: needs(ECF, EG),
  steps: [...granted, createEntry, confirm("confirm-stale", "K", "x", { entryId: ENTRY_ID, expectedVersion: 2 }, [err("hcp:versionConflict", "x", "K")]), mcGet("get-after", "t", [got(`${EG}#response`, "t", "K"), pl("K", "t", `${EG}#response`, "entry.record.provenance.confirmations", { absent: true })])],
  terminal: "completed", reads: ["K"], completion: { thread: "t", assert: [{ at: "K", thread: "t", ceremony: "completed" }] },
});
const s51 = scenario(51, {
  doc: "43", census: "ERP-03", title: "the Management Client restricts an entry's purposes on a stale expectedVersion: refused with hcp:versionConflict, and the entry is still disclosed",
  spec: [T("entries/restrict-purposes/0.1/spec.md:298 (expectedVersion is not the entry's current version: hcp:versionConflict, retryable false; nothing changes)")],
  source: sERP, requires: needs(ERP),
  steps: [...readGranted, restrict("restrict-stale", "K", "x", { entryId: ENTRY_ID, permittedPurposes: [OTHER_PURPOSE], expectedVersion: 2 }, [err("hcp:versionConflict", "x", "K")]), queryAgain("query-after", "q2", {}, [got(`${EQ}#response`, "q2"), pl("C", "q2", `${EQ}#response`, "entries", { length: 1 })])],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [{ at: "C", thread: "q2", ceremony: "completed" }] },
});
const s52 = scenario(52, {
  doc: "43", census: "ESC-03", title: "the Management Client changes an entry's categories on a stale expectedVersion: refused with hcp:versionConflict, and the entry is still disclosed",
  spec: [T("entries/set-categories/0.1/spec.md:269 (expectedVersion is not the entry's current version: hcp:versionConflict, retryable false; nothing changes)")],
  source: sESC, requires: needs(ESC),
  steps: [...readGranted, setCategories("set-categories-stale", "K", "x", { entryId: ENTRY_ID, expectedVersion: 2 }, [err("hcp:versionConflict", "x", "K")]), queryAgain("query-after", "q2", {}, [got(`${EQ}#response`, "q2"), pl("C", "q2", `${EQ}#response`, "entries", { length: 1 })])],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [{ at: "C", thread: "q2", ceremony: "completed" }] },
});
const s53 = scenario(53, {
  doc: "43", census: "ECF-03", title: "the Management Client confirms an entry: the answer carries a confirmed record on the same version, the entry is active, and the client's next query shows it as confirmed",
  spec: [T("entries/confirm/0.1/spec.md:303-304,307 (accepting appends a confirmed record to the current version, creates no new version and sets record.status to active)"), T("entries/confirm/0.1/spec.md:308 and entries/query/0.1/spec.md:225 (standing.confirmed is true where the most recent confirmation record on the version disclosed is confirmed)")],
  source: sECF, requires: needs(ECF),
  steps: [...readGranted, confirm("confirm", "K", "x", { entryId: ENTRY_ID, disposition: "confirmed" }, [got(`${ECF}#response`, "x", "K"), pl("K", "x", `${ECF}#response`, "entry.record.status", { equals: "active" }), pl("K", "x", `${ECF}#response`, "entry.record.version", { equals: 1 }), pl("K", "x", `${ECF}#response`, "entry.record.provenance.confirmations.0.disposition", { equals: "confirmed" })]),
    queryAgain("query-after", "q2", {}, [got(`${EQ}#response`, "q2"), pl("C", "q2", `${EQ}#response`, "entries.0.standing.confirmed", { equals: true })])],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [{ at: "C", thread: "q2", ceremony: "completed" }] },
});
const s54 = scenario(54, {
  doc: "43", census: "ECF-03", title: "the Management Client rejects an entry: the answer carries a rejected record and status deleted, and the client's next query no longer discloses it",
  spec: [T("entries/confirm/0.1/spec.md:306 (rejecting appends a rejected record and sets the entry's record.status to deleted)"), T("entries/query/0.1/spec.md:225 (an entry that is not active is not disclosed)")],
  source: sECF, requires: needs(ECF),
  steps: [...readGranted, confirm("reject", "K", "x", { entryId: ENTRY_ID, disposition: "rejected" }, [got(`${ECF}#response`, "x", "K"), pl("K", "x", `${ECF}#response`, "entry.record.status", { equals: "deleted" }), pl("K", "x", `${ECF}#response`, "entry.record.provenance.confirmations.0.disposition", { equals: "rejected" })]),
    queryAgain("query-after", "q2", {}, [got(`${EQ}#response`, "q2"), pl("C", "q2", `${EQ}#response`, "entries", { length: 0 })])],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [{ at: "C", thread: "q2", ceremony: "completed" }] },
});
const s55 = scenario(55, {
  doc: "43", census: "EHD-02", title: "the Management Client hard-deletes an entry: the answer says hardDeleted true; the entry is not readable by the Management Client, not disclosed to the client's query, and a second hard deletion is refused with permissionDenied",
  spec: [T("entries/hard-delete/0.1/spec.md:216 (the entry is unrecoverable and is never returned again, by any operation)"), T("entries/hard-delete/0.1/spec.md:222 (an entry that does not exist, including one already hard-deleted, is permissionDenied with one fixed message)")],
  source: sEHD, requires: needs(EHD, EG),
  steps: [...readGranted, hardDelete("hard-delete", "K", "x", { entryId: ENTRY_ID }, [got(`${EHD}#response`, "x", "K"), pl("K", "x", `${EHD}#response`, "hardDeleted", { equals: true })]),
    mcGet("get-after", "t", [err("permissionDenied", "t", "K")]), queryAgain("query-after", "q2", {}, [got(`${EQ}#response`, "q2"), pl("C", "q2", `${EQ}#response`, "entries", { length: 0 })]),
    hardDelete("hard-delete-again", "K", "x2", { entryId: ENTRY_ID }, [err("permissionDenied", "x2", "K")])],
  terminal: "refused", reads: ["K"], completion: { thread: "x2", assert: [{ at: "K", thread: "x2", ceremony: "refused" }] },
});
const s56 = scenario(56, {
  doc: "43", census: "EHD-02", title: "the Management Client hard-deletes an entry it had withdrawn (an entry in any status may be hard-deleted), after which it cannot read it",
  spec: [T("entries/hard-delete/0.1/spec.md:217 (an entry in any status may be hard-deleted; a deleted entry is held in full until it is)"), T("entries/hard-delete/0.1/spec.md:216 (unrecoverable, never returned again)")],
  source: sEHD, requires: needs(EHD, EW, EG),
  steps: [...granted, createEntry, withdraw("withdraw", "K", "w", { entryId: ENTRY_ID }, [got(`${EW}#response`, "w", "K")]), hardDelete("hard-delete", "K", "x", { entryId: ENTRY_ID }, [got(`${EHD}#response`, "x", "K")]), mcGet("get-after", "t", [err("permissionDenied", "t", "K")])],
  terminal: "refused", reads: ["K"], completion: { thread: "t", assert: [{ at: "K", thread: "t", ceremony: "refused" }, got(`${EHD}#response`, "x", "K")] },
});
const s57 = scenario(57, {
  doc: "43", census: "ERP-01, ERP-02", title: "restricting an entry to another purpose stops its disclosure for the grant's purpose; an empty list permits no purpose; null removes the narrowing and the entry is disclosed again",
  spec: [T("entries/restrict-purposes/0.1/spec.md:309 (an entry may be disclosed for a purpose only where each list present includes it: the restriction only narrows)"), T("entries/restrict-purposes/0.1/spec.md:168 (an empty list permits no purpose and is distinct from null)"), T("entries/restrict-purposes/0.1/spec.md:311 (null removes the person's narrowing)")],
  source: sERP, requires: needs(ERP),
  steps: [...readGranted, restrict("restrict-to-other", "K", "x1", { entryId: ENTRY_ID, permittedPurposes: [OTHER_PURPOSE] }, [got(`${ERP}#response`, "x1", "K"), pl("K", "x1", `${ERP}#response`, "entry.classification.permittedPurposes.0", { equals: OTHER_PURPOSE })]),
    queryAgain("query-restricted", "q2", {}, [got(`${EQ}#response`, "q2"), pl("C", "q2", `${EQ}#response`, "entries", { length: 0 })]),
    restrict("restrict-to-none", "K", "x2", { entryId: ENTRY_ID, permittedPurposes: [] }, [got(`${ERP}#response`, "x2", "K")]),
    queryAgain("query-none", "q3", {}, [got(`${EQ}#response`, "q3"), pl("C", "q3", `${EQ}#response`, "entries", { length: 0 })]),
    restrict("remove-narrowing", "K", "x3", { entryId: ENTRY_ID, permittedPurposes: null }, [got(`${ERP}#response`, "x3", "K"), pl("K", "x3", `${ERP}#response`, "entry.classification.permittedPurposes", { absent: true })]),
    queryAgain("query-again", "q4", {}, [got(`${EQ}#response`, "q4"), pl("C", "q4", `${EQ}#response`, "entries", { length: 1 })])],
  terminal: "completed", reads: ["C"], completion: { thread: "q4", assert: [{ at: "C", thread: "q4", ceremony: "completed" }] },
});
const s58 = scenario(58, {
  doc: "43", census: "ERP-02", title: "naming a purpose the grant does not approve in an entry's permittedPurposes does not widen the grant: the client's get for that purpose is refused with permissionDenied, and for the approved purpose it succeeds",
  spec: [T("entries/restrict-purposes/0.1/spec.md:310 (a request naming a purpose the grant did not approve for the entry's categories fails as before, whatever either list says)"), T("entries/get/0.3/spec.md:313 (purpose not approved is permissionDenied)")],
  source: sERP, requires: needs(ERP, EG),
  steps: [...readGranted, restrict("restrict-both", "K", "x", { entryId: ENTRY_ID, permittedPurposes: [OTHER_PURPOSE, "https://registry.trustoverip.org/dtg/purpose/task-execution/1"] }, [got(`${ERP}#response`, "x", "K")]),
    get("get-other-purpose", "C", "t1", { token: TOKEN, ref: REF, otherPurpose: true }, [err("permissionDenied", "t1")]), get("get-approved-purpose", "C", "t2", { token: TOKEN, ref: REF }, [got(`${EG}#response`, "t2")])],
  terminal: "completed", reads: ["C"], completion: { thread: "t2", assert: [{ at: "C", thread: "t2", ceremony: "completed" }] },
});
const s59 = scenario(59, {
  doc: "43", census: "ESC-01, ESC-02", title: "the Management Client replaces an entry's categories with one the grant does not cover: the answer lists exactly the new category, the grant no longer reaches the entry, and restoring the category restores it",
  spec: [T("entries/set-categories/0.1/spec.md:169 (categories replaces the old list whole)"), T("entries/set-categories/0.1/spec.md:279 (a grant reaches an entry when it covers any one of its categories; the provider applies the new categories to every request from the moment of the change)")],
  source: sESC, requires: needs(ESC),
  steps: [...readGranted, setCategories("move-category", "K", "x1", { entryId: ENTRY_ID, categories: ["work_context"] }, [got(`${ESC}#response`, "x1", "K"), pl("K", "x1", `${ESC}#response`, "entry.classification.categories", { length: 1 }), pl("K", "x1", `${ESC}#response`, "entry.classification.categories.0", { equals: "work_context" })]),
    queryAgain("query-moved", "q2", {}, [got(`${EQ}#response`, "q2"), pl("C", "q2", `${EQ}#response`, "entries", { length: 0 })]),
    setCategories("restore-category", "K", "x2", { entryId: ENTRY_ID, categories: ["preferences"] }, [got(`${ESC}#response`, "x2", "K")]),
    queryAgain("query-restored", "q3", {}, [got(`${EQ}#response`, "q3"), pl("C", "q3", `${EQ}#response`, "entries", { length: 1 })])],
  terminal: "completed", reads: ["C"], completion: { thread: "q3", assert: [{ at: "C", thread: "q3", ceremony: "completed" }] },
});

export const entriesScenarios: Scenario[] = [s25, s26, s27, s28, s29, s30, s31, s32, s33, s34, s35, s36, s37, s38, s39, s40, s41, s42, s43, s44, s45, s46, s47, s48, s49, s50, s51, s52, s53, s54, s55, s56, s57, s58, s59];

/** The whole group BH-HCP: tranche 1 (docs/42, the grant lifecycle) followed by tranche 2 (docs/43, the entries/* tasks). */
export const bhFileAll: ScenarioFile = {
  ...bhFile,
  ceremony: { ...bhFile.ceremony, name: "HCP behaviour: the grant lifecycle and the entries/* tasks (refusal and security paths, state changes)", choreography: `${bhFile.ceremony.choreography} Tranche 2 (docs/43-hcp-behavioural-entries.md) adds the entries/* tasks on the same choreography: the Management Client writes an entry, the Context Client is disclosed it by a grant-scoped ref, and the entry is read, revised, withdrawn, confirmed, restricted, recategorised and hard-deleted, each rule cited to its census row and the specification line.` },
  scenarios: [...bhFile.scenarios, ...entriesScenarios],
};
