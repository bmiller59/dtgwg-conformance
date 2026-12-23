// SPDX-License-Identifier: Apache-2.0
// Authoring source of the behavioural HCP group BH-HCP, tranche 1, the grant lifecycle (docs/42): refusal and security paths and the rules around a grant that one
// request and response cannot show, each cited to its census row and spec line. Imported by scripts/generate-ceremony-scenarios.ts, which writes
// vectors/bh-hcp/bh-hcp.json (its own folder and manifest, like vectors/hcp-emit). The scenarios ride the ceremony runner (a Context Client `C`, the Management Client
// `K`, a provider `P`) because the provider has to be driven through a grant first; what a run of one comes to is a scenario outcome (ended-as-specified, completed,
// clarify, failed, skipped), never a conformance count and never a PASS total.
import type { Check, Scenario, ScenarioFile, ScenarioStep } from "../src/ceremony/scenario.ts";
import { SCENARIO_FORMAT } from "../src/ceremony/scenario.ts";
import { hcpSource } from "../src/hcp/source.ts";
import { HCP_BEHAVIOURAL_WATCH, HCP_BEHAVIOURAL_WATCH_T2, HCP_BEHAVIOURAL_WATCH_T3, HCP_BEHAVIOURAL_WATCH_T4, HCP_BEHAVIOURAL_WATCH_T5, HCP_BEHAVIOURAL_WATCH_T6, HCP_BEHAVIOURAL_WATCH_T7, HCP_BEHAVIOURAL_WATCH_T8 } from "../src/adapters/reference/hcp-provider.ts";
import { VTI_NOTE, approve, base, createEntry, granted, queryEntries, request, resubmit, revoke, setup } from "./ceremony-hcp.ts";

const S = "https://trusttasks.org/spec/";
const PROFILE = "ceremony-scenarios";
const U = (slug: string, v: string): string => `${S}${slug}/${v}`;
const GR = U("hcp/grants/request", "0.1"), GR3 = U("hcp/grants/request", "0.3"), EQ = U("hcp/entries/query", "0.1"), EC = U("hcp/entries/create", "0.1"), EC2 = U("hcp/entries/create", "0.2");
const RV = U("hcp/grants/revoke", "0.1"), RN = U("hcp/grants/revoked", "0.1"), RL = U("hcp/grants/relinquish", "0.1"), RW = U("hcp/grants/renew", "0.1"), EL = U("hcp/grants/elect", "0.1");
const GL = U("hcp/grants/list", "0.1"), RO = U("hcp/grants/read-own", "0.1");
export const NEXT = `${S}trust-task-next-step/0.1`, ERR = `${S}trust-task-error/0.6`;
const src = (slug: string, v: string) => hcpSource(`hcp/${slug}`, v, PROFILE);
const sGR = src("grants/request", "0.1"), sGR3 = src("grants/request", "0.3"), sEQ = src("entries/query", "0.1"), sEC = src("entries/create", "0.1"), sEC2 = src("entries/create", "0.2"), sRV = src("grants/revoke", "0.1");
const sRL = src("grants/relinquish", "0.1"), sRW = src("grants/renew", "0.1"), sEL = src("grants/elect", "0.1"), sGL = src("grants/list", "0.1"), sRO = src("grants/read-own", "0.1");
export const T = (s: string): string => `TF specs/hcp/${s}`;
export const step = (s: ScenarioStep): ScenarioStep => s;
const STATUS = "A scenario result here is a scenario outcome of a refusal or security path, never a conformance count (docs/42).";

const TOKEN = { $received: { at: "C", type: `${GR}#response`, thread: "g", member: "accessToken" } };
const TOKEN3 = { $received: { at: "C", type: `${GR3}#response`, thread: "g", member: "accessToken" } };
const GRANT_ID = { $received: { at: "C", type: `${GR}#response`, thread: "g", member: "grant.grantId" } };
export const UNKNOWN_GRANT = "urn:uuid:5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6aff";
const UNKNOWN_THREAD = "urn:uuid:5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6afe";

export const err = (code: string, thread: string, at = "C"): Check => ({ at, thread, received: { type: ERR, code, count: 1 } });
/** The refusal the specification gives, or `permissionDenied` from a host access gate that refuses a sender it does not admit before the task runs: the second is a labelled difference (docs/42 section 4), not a failure. */
export const errOrGate = (code: string, thread: string, at = "C"): Check => { const c = err(`${code}|permissionDenied`, thread, at); return { ...c, received: { ...c.received!, difference: ["permissionDenied"] } }; };
export const got = (type: string, thread: string, at = "C", count = 1): Check => ({ at, thread, received: { type, count } });
/** One document a participant builds and sends to the provider, with the checks on what comes back. */
export const act = (id: string, source: ScenarioStep["source"], by: "C" | "K", kind: string, capture: string, args: Record<string, unknown>, expect: Check[], thread?: string): ScenarioStep =>
  step({ id, source, do: { initiate: { by, to: "P", kind, ...(thread === undefined ? { capture } : { thread }), args } }, expect });

const watch = (id: string, doc = "42"): string => `Oracle mutants that end this scenario failed (reference HCP provider, docs/${doc}): ${((HCP_BEHAVIOURAL_WATCH[id] ?? HCP_BEHAVIOURAL_WATCH_T2[id] ?? HCP_BEHAVIOURAL_WATCH_T3[id] ?? HCP_BEHAVIOURAL_WATCH_T4[id] ?? HCP_BEHAVIOURAL_WATCH_T5[id] ?? HCP_BEHAVIOURAL_WATCH_T6[id] ?? HCP_BEHAVIOURAL_WATCH_T7[id] ?? HCP_BEHAVIOURAL_WATCH_T8[id]) ?? []).join(", ")}`;
export const PENDING = "CLARIFY (pending HCP confirmation): the rule is the family's own reading of HCP, not HCP text; the specification marks it so (see the cited question)";

export function scenario(n: number, o: { doc?: "42" | "43" | "44" | "45" | "46" | "47" | "48"; census: string; title: string; spec: string[]; source: ScenarioStep["source"]; steps: ScenarioStep[]; terminal: "completed" | "refused"; reads: string[]; completion: { thread: string; assert: Check[] }; requires?: string[]; noMc?: boolean; clarify?: string }): Scenario {
  const id = `BH-HCP-${String(n).padStart(3, "0")}`;
  const doc = o.doc ?? "42";
  const requires = ["optional:trigger.hcpSetup", GR, EQ, EC, RV, ...(o.requires ?? [])];
  return {
    id, title: o.title,
    spec: [`Census ${o.census} (docs/${doc})`, ...o.spec, ...(o.clarify === undefined ? [] : [o.clarify]), VTI_NOTE, doc === "42" ? STATUS : STATUS.replace("docs/42", `docs/${doc}`), watch(id, doc)],
    source: o.source!, ...base, participants: { ...base.participants, P: { role: "provider", requires } },
    reads: o.reads, steps: o.steps, allowedTerminals: [o.terminal], completion: o.completion,
  };
}
const stillWorks = (id = "query-after"): ScenarioStep => step({ id, source: sEQ, do: { initiate: { by: "C", to: "P", kind: "entries-query", capture: "q2" } }, expect: [got(`${EQ}#response`, "q2")] });
const SPEC_DENIED = T("grants/revoke/0.1/spec.md:177 (not authorized is permissionDenied, one fixed message)");

const s1 = scenario(1, {
  census: "GRV-01, X-08, X-09", title: "a Context Client that is not the enrolled Management Client revokes with no token: refused with permissionDenied, and the grant still works",
  spec: [T("grants/revoke/0.1/spec.md:91 (only the enrolled Management Client's proof authorizes a revocation without a token)"), SPEC_DENIED],
  source: sRV, requires: [],
  steps: [...granted, createEntry, act("revoke-by-client", sRV, "C", "grants-revoke", "r", {}, [err("permissionDenied", "r")]), stillWorks()],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [got(`${EQ}#response`, "q2")] },
});
const s2 = scenario(2, {
  census: "GRV-02, X-09", title: "a Context Client revokes its grant by presenting its own access token on grants/revoke: refused with permissionDenied, and the grant still works",
  spec: [T("grants/revoke/0.1/spec.md:95 (a Context Client token is not a revocation credential here)"), SPEC_DENIED],
  source: sRV,
  steps: [...granted, createEntry, act("revoke-with-token", sRV, "C", "grants-revoke", "r", { token: TOKEN }, [err("permissionDenied", "r")]), stillWorks()],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [got(`${EQ}#response`, "q2")] },
});
const s3 = scenario(3, {
  census: "GRV-04", title: "the Management Client revokes a grantId the provider does not know: refused with permissionDenied (a grant that is not visible is indistinguishable from one that does not exist)",
  spec: [T("grants/revoke/0.1/spec.md:200,177 (an unknown grantId, or one the caller cannot see, is permissionDenied)")],
  source: sRV,
  steps: [...granted, act("revoke-unknown", sRV, "K", "grants-revoke", "r", { grantId: UNKNOWN_GRANT }, [err("permissionDenied", "r", "K")])],
  terminal: "refused", reads: ["K"], completion: { thread: "r", assert: [{ at: "K", thread: "r", ceremony: "refused" }] },
});
const s4 = scenario(4, {
  census: "GRV-05", title: "the Management Client revokes the same grant twice: both succeed with the empty response and the client is told once (no second hcp/grants/revoked notice)",
  spec: [T("grants/revoke/0.1/spec.md:198 (a repeat revocation of an already-revoked grant succeeds with the empty response; no second audit event, no second notice)"), T("grants/revoked/0.1/spec.md:248 (a notice is owed only if the client holds entries disclosed under the grant)")],
  source: sRV,
  steps: [...granted, createEntry, queryEntries, revoke,
    act("revoke-again", sRV, "K", "grants-revoke", "r2", { grantId: GRANT_ID }, [got(`${RV}#response`, "r2", "K")])],
  terminal: "completed", reads: ["K"],
  completion: { thread: "r2", assert: [{ at: "K", thread: "r2", ceremony: "completed" }, { at: "C", received: { type: RN, count: 1, anyThread: true } }] },
});
const s5 = scenario(5, {
  census: "X-06", title: "the Management Client presents the Context Client's access token on a query: refused with permissionDenied (a token is bound to the client it was issued to)",
  spec: [T("entries/query/0.1/spec.md:379 (a token presented by a sender other than the client it was issued to is permissionDenied)"), PENDING + " (question 22, token binding)"],
  source: sEQ,
  steps: [...granted, createEntry, act("query-with-others-token", sEQ, "K", "entries-query", "q", { token: TOKEN }, [err("permissionDenied", "q", "K")]), stillWorks()],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [got(`${EQ}#response`, "q2")] },
});
const s6 = scenario(6, {
  census: "EQ-02", title: "the Context Client queries for a purpose its grant does not approve: refused with permissionDenied, and a query for the approved purpose still works",
  spec: [T("entries/query/0.1/spec.md:328 (a purpose or category outside the grant is permissionDenied, one fixed message)")],
  source: sEQ,
  steps: [...granted, createEntry, act("query-other-purpose", sEQ, "C", "entries-query", "q", { otherPurpose: true }, [err("permissionDenied", "q")]), stillWorks()],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [got(`${EQ}#response`, "q2")] },
});
const s7 = scenario(7, {
  census: "X-04", title: "three refusals for three reasons (a non-Management-Client revoke, an unknown grant, an out-of-scope purpose) carry one and the same permissionDenied message",
  spec: [T("grants/revoke/0.1/spec.md:177 (one fixed message whatever the reason)"), "SPEC 8.2.1 (a message is derived from the code, never from internal state). The scenario compares the messages with each other, not with a string: the specification does not fix the text"],
  source: sRV,
  steps: [...granted, createEntry,
    act("refusal-wrong-sender", sRV, "C", "grants-revoke", "r1", {}, [err("permissionDenied", "r1")]),
    act("refusal-unknown-grant", sRV, "K", "grants-revoke", "r2", { grantId: UNKNOWN_GRANT }, [err("permissionDenied", "r2", "K")]),
    act("refusal-out-of-scope", sEQ, "C", "entries-query", "r3", { otherPurpose: true }, [err("permissionDenied", "r3")])],
  terminal: "refused", reads: ["C"],
  completion: { thread: "r3", assert: [{ at: "C", thread: "r3", ceremony: "refused" },
    { agree: { a: { at: "C", thread: "r1", type: ERR }, b: { at: "K", thread: "r2", type: ERR }, member: "message" } },
    { agree: { a: { at: "C", thread: "r1", type: ERR }, b: { at: "C", thread: "r3", type: ERR }, member: "message" } }] },
});
const s8 = scenario(8, {
  census: "X-05, ECR-10, GRO-03", title: "after the grant is revoked, a write and a read-own under the old token are refused with hcp:invalidToken",
  spec: [T("entries/query/0.1/spec.md:327 (an unknown, malformed, expired or revoked token is hcp:invalidToken, retryable false)"), T("entries/create/0.2/spec.md q2 (the revoked-token refusal applies to a write too)"), T("grants/read-own/0.1/spec.md:246 (a revoked grant's token is hcp:invalidToken)"), PENDING + " (question 2, revoked-token error)"],
  source: sEC, requires: [RO],
  steps: [...granted, revoke,
    act("create-after-revoke", sEC, "C", "entries-create", "c", { token: TOKEN }, [err("hcp:invalidToken", "c")]),
    act("read-own-after-revoke", sRO, "C", "grants-read-own", "o", { token: TOKEN }, [err("hcp:invalidToken", "o")])],
  terminal: "refused", reads: ["C"], completion: { thread: "o", assert: [{ at: "C", thread: "o", ceremony: "refused" }] },
});
const s9 = scenario(9, {
  census: "ECR-01", title: "a Context Client holding a read-only grant writes an entry under its token: refused with permissionDenied",
  spec: [T("entries/create/0.2/spec.md:334 (with a token, the category must be one the grant lets the caller write; otherwise permissionDenied)")],
  source: sEC,
  steps: [...granted, act("create-under-read-grant", sEC, "C", "entries-create", "c", { token: TOKEN }, [err("permissionDenied", "c")])],
  terminal: "refused", reads: ["C"], completion: { thread: "c", assert: [{ at: "C", thread: "c", ceremony: "refused" }] },
});
const writeReq = step({ id: "request", source: sGR, do: { initiate: { by: "C", to: "P", kind: "grants-request", capture: "g", args: { write: true } } }, expect: [got(NEXT, "g"), { at: "C", thread: "g", ceremony: "held" }] });
const writeResubmit = step({ id: "resubmit", source: sGR, do: { initiate: { by: "C", to: "P", kind: "grants-request", thread: "g", args: { write: true } } }, expect: [got(`${GR}#response`, "g"), { at: "C", thread: "g", ceremony: "completed" }] });
const s10 = scenario(10, {
  census: "ECR-01, ECR-03", title: "under a read and write grant a write for the approved purpose (entries/create 0.2) succeeds, and a write for a purpose the grant does not approve is refused with permissionDenied",
  spec: [T("entries/create/0.2/spec.md:334 (a category the grant lets the caller write)"), T("entries/create/0.2/spec.md:207,356 (purpose is REQUIRED and must be approved by the covering grant, HCP 6.1.5.2)")],
  source: sEC2, requires: [EC2],
  steps: [...setup, writeReq, approve("approve"), writeResubmit,
    act("create-approved-purpose", sEC2, "C", "entries-create", "c1", { token: TOKEN, version: "0.2" }, [got(`${EC2}#response`, "c1")]),
    act("create-other-purpose", sEC2, "C", "entries-create", "c2", { token: TOKEN, version: "0.2", purpose: "https://registry.trustoverip.org/dtg/purpose/personalisation/1" }, [err("permissionDenied", "c2")])],
  terminal: "refused", reads: ["C"], completion: { thread: "c2", assert: [{ at: "C", thread: "c2", ceremony: "refused" }, got(`${EC2}#response`, "c1")] },
});
const s11 = scenario(11, {
  census: "ECR-02, X-08", title: "a Context Client writes an entry with no token: refused with permissionDenied (without a token only the enrolled Management Client may write)",
  spec: [T("entries/create/0.2/spec.md:168,334 (no token: the issuer is authenticated by proof as the enrolled Management Client; any other issuer is permissionDenied)"), PENDING + " (question 56, enrolling the Management Client)"],
  source: sEC,
  steps: [...granted, act("create-by-client", sEC, "C", "entries-create", "c", {}, [err("permissionDenied", "c")])],
  terminal: "refused", reads: ["C"], completion: { thread: "c", assert: [{ at: "C", thread: "c", ceremony: "refused" }] },
});
const s12 = scenario(12, {
  census: "ECR-03", title: "entries/create 0.2 without a purpose is refused with malformedRequest; with one the Management Client's write succeeds",
  spec: [T("entries/create/0.2/spec.md:207,356 (purpose is REQUIRED in 0.2; a missing purpose is malformedRequest)")],
  source: sEC2, requires: [EC2],
  steps: [...setup, act("create-no-purpose", sEC2, "K", "entries-create", "c1", { version: "0.2", omitPurpose: true }, [err("malformedRequest", "c1", "K")]),
    act("create-with-purpose", sEC2, "K", "entries-create", "c2", { version: "0.2" }, [got(`${EC2}#response`, "c2", "K")])],
  terminal: "completed", reads: ["K"], completion: { thread: "c2", assert: [{ at: "K", thread: "c2", ceremony: "completed" }] },
});
const s13 = scenario(13, {
  census: "GRQ-05", title: "a resubmission on a held thread with a different payload is refused with malformedRequest and the held request is unaffected: after approval the original resubmission gets the grant",
  spec: [T("grants/request/0.3/spec.md:228,344 (a resubmission whose payload differs is malformedRequest; the held request is unaffected)")],
  source: sGR,
  steps: [...setup, request, act("resubmit-different", sGR, "C", "grants-request", "g", { purpose: "https://registry.trustoverip.org/dtg/purpose/personalisation/1" }, [err("malformedRequest", "g")], "g"), approve("approve"), resubmit],
  terminal: "completed", reads: ["C"], completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "completed" }, got(`${GR}#response`, "g")] },
});
const s14 = scenario(14, {
  census: "GRQ-12", title: "a second resubmission within the hour gets the same grant (one grantId) and a newly issued token, never a second grant",
  spec: [T("grants/request/0.3/spec.md:367 (within the post-approval hour a resubmission gets the same grant and a new token, never a second grant)")],
  source: sGR,
  steps: [...granted, act("resubmit-again", sGR, "C", "grants-request", "g", {}, [got(`${GR}#response`, "g", "C", 2)], "g")],
  terminal: "completed", reads: ["C"],
  completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "completed" },
    { agree: { a: { at: "C", thread: "g", type: `${GR}#response`, nth: 0 }, b: { at: "C", thread: "g", type: `${GR}#response`, nth: -1 }, member: "grant.grantId" } },
    { agree: { a: { at: "C", thread: "g", type: `${GR}#response`, nth: 0 }, b: { at: "C", thread: "g", type: `${GR}#response`, nth: -1 }, member: "accessToken", equal: false } }] },
});
const s15 = scenario(15, {
  census: "GRL-02", title: "the Context Client relinquishes its own grant: the provider answers, the token is then refused with hcp:invalidToken and no revoked notice goes to the client that relinquished",
  spec: [T("grants/relinquish/0.1/spec.md:174,180 (relinquishment is a revocation: the token then fails; never rate limited)"), T("grants/revoked/0.1/spec.md:253 (no notice goes to a client for its own relinquishment)")],
  source: sRL, requires: [RL],
  steps: [...granted, createEntry, queryEntries,
    act("relinquish", sRL, "C", "grants-relinquish", "x", {}, [got(`${RL}#response`, "x")]),
    act("query-after-relinquish", sEQ, "C", "entries-query", "q2", {}, [err("hcp:invalidToken", "q2")])],
  terminal: "refused", reads: ["C"], completion: { thread: "q2", assert: [{ at: "C", thread: "q2", ceremony: "refused" }, { at: "C", received: { type: RN, count: 0, anyThread: true } }] },
});
const s16 = scenario(16, {
  census: "GRL-01, X-06", title: "the Management Client presents the Context Client's token to relinquish its grant: refused with permissionDenied, and the grant still works",
  spec: [T("grants/relinquish/0.1/spec.md:89,175 (a grantId that is not the grant the token was issued under, or a token presented by another party, is permissionDenied)"), PENDING + " (question 22, token binding)"],
  source: sRL, requires: [RL],
  steps: [...granted, createEntry, act("relinquish-by-manager", sRL, "K", "grants-relinquish", "x", { token: TOKEN, grantId: GRANT_ID }, [err("permissionDenied", "x", "K")]), stillWorks()],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [got(`${EQ}#response`, "q2")] },
});
const s17 = scenario(17, {
  census: "GRN-01, GRN-03", title: "the Management Client renews the Context Client's grant: refused with permissionDenied; the client's own renewal gets a new token that works",
  spec: [T("grants/renew/0.1/spec.md:93,200 (the renewal credential is the request proof by the grant's client; another client or a Management Client is permissionDenied)"), T("grants/renew/0.1/spec.md:154,211 (renewal is repeatable and changes nothing else)")],
  source: sRW, requires: [RW],
  steps: [...granted, createEntry, act("renew-by-manager", sRW, "K", "grants-renew", "w1", { grantId: GRANT_ID }, [err("permissionDenied", "w1", "K")]),
    act("renew-by-client", sRW, "C", "grants-renew", "w2", {}, [got(`${RW}#response`, "w2")]),
    act("query-new-token", sEQ, "C", "entries-query", "q2", { token: { $received: { at: "C", type: `${RW}#response`, thread: "w2", member: "accessToken" } } }, [got(`${EQ}#response`, "q2")])],
  terminal: "completed", reads: ["C"], completion: { thread: "q2", assert: [got(`${EQ}#response`, "q2")] },
});
const s18 = scenario(18, {
  census: "GRN-02", title: "renewing a grant that was revoked is refused with hcp/grants/renew:grantRevoked (retryable false)",
  spec: [T("grants/renew/0.1/spec.md:201 (a revoked or relinquished grant is grantRevoked)")],
  source: sRW, requires: [RW],
  steps: [...granted, revoke, act("renew-after-revoke", sRW, "C", "grants-renew", "w", {}, [err("hcp/grants/renew:grantRevoked", "w")])],
  terminal: "refused", reads: ["C"], completion: { thread: "w", assert: [{ at: "C", thread: "w", ceremony: "refused" }] },
});
const persistReq = step({ id: "request", source: sGR3, do: { initiate: { by: "C", to: "P", kind: "grants-request", capture: "g", args: { version: "0.3", grantType: "persistent" } } }, expect: [got(NEXT, "g"), { at: "C", thread: "g", ceremony: "held" }] });
const persistAgain = (id: string, expect: Check[]): ScenarioStep => step({ id, source: sGR3, do: { initiate: { by: "C", to: "P", kind: "grants-request", thread: "g", args: { version: "0.3", grantType: "persistent" } } }, expect });
const elect = (id: string, by: "C" | "K", cap: string, args: Record<string, unknown>, expect: Check[]): ScenarioStep => act(id, sEL, by, "grants-elect", cap, args, expect);
const s19 = scenario(19, {
  census: "GEL-01, GEL-06, GRQ-09", title: "a persistent request (grants/request 0.3): approval alone issues no grant; the Context Client's own election is refused with permissionDenied; the Management Client's election issues a persistent grant",
  spec: [T("grants/request/0.3/spec.md:232,383 (a persistent request is held until the person elects; the grant is not issued at approval)"), T("grants/elect/0.1/spec.md:213 (an election from a sender that is not the Management Client is permissionDenied)"), T("grants/elect/0.1/spec.md:198 (a persistent approval issues no grant until the election)")],
  source: sEL, requires: [GR3, EL],
  steps: [...setup, persistReq, approve("approve"),
    persistAgain("resubmit-before-election", [got(NEXT, "g", "C", 2), { at: "C", thread: "g", ceremony: "held" }]),
    elect("elect-by-client", "C", "e1", { requestThreadId: "$thread:g" }, [err("permissionDenied", "e1")]),
    elect("elect-by-manager", "K", "e2", { requestThreadId: "$thread:g" }, [got(`${EL}#response`, "e2", "K")]),
    persistAgain("resubmit-after-election", [got(`${GR3}#response`, "g")])],
  terminal: "completed", reads: ["C"], completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "completed" }, got(`${GR3}#response`, "g")] },
});
const s20 = scenario(20, {
  census: "GEL-05, GEL-03", title: "a second election for the same request is refused with hcp/grants/elect:alreadyElected, and an election for a request no one awaits is refused with hcp/grants/elect:notAwaiting",
  spec: [T("grants/elect/0.1/spec.md:217 (a second election is alreadyElected, with details.grantId and details.grantType)"), T("grants/elect/0.1/spec.md:215 (no request awaiting an election under requestThreadId is notAwaiting)")],
  source: sEL, requires: [GR3, EL],
  steps: [...setup, persistReq, approve("approve"),
    elect("elect-first", "K", "e1", { requestThreadId: "$thread:g" }, [got(`${EL}#response`, "e1", "K")]),
    elect("elect-second", "K", "e2", { requestThreadId: "$thread:g" }, [err("hcp/grants/elect:alreadyElected", "e2", "K")]),
    elect("elect-unknown", "K", "e3", { requestThreadId: UNKNOWN_THREAD }, [err("hcp/grants/elect:notAwaiting", "e3", "K")])],
  terminal: "refused", reads: ["K"], completion: { thread: "e3", assert: [{ at: "K", thread: "e3", ceremony: "refused" }] },
});
const s21 = scenario(21, {
  census: "GRQ-10", title: "grants/request 0.3 with no Management Client the provider can choose is refused at once with hcp/grants/request:managementClientNotConfigured and is not held",
  spec: [T("grants/request/0.3/spec.md:234,349,382 (a provider that cannot choose a Management Client MUST NOT hold the request and refuses it at once; 0.3 only, 0.2 holds)")],
  source: sGR3, requires: [GR3],
  steps: [step({ id: "connect", do: { connect: "all" } }), step({ id: "request-without-management-client", source: sGR3, do: { initiate: { by: "C", to: "P", kind: "grants-request", capture: "g", args: { version: "0.3" } } }, expect: [err("hcp/grants/request:managementClientNotConfigured", "g"), got(NEXT, "g", "C", 0)] })],
  terminal: "refused", reads: ["C"], completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "refused" }] },
});
const s22 = scenario(22, {
  census: "X-16", title: "a grants/request document of a version the provider does not serve is refused with unsupportedVersion (a permissionDenied from the host's access gate is a labelled difference) and is not held",
  spec: [T("entries/query/0.1/spec.md:334 (a provider never serves a different HCP version silently; unsupportedVersion)")],
  source: sGR3, requires: [GR3],
  clarify: "Labelled difference (docs/42 section 4): the code for a version the provider does not serve is settled by the text (SPEC 5.2, unsupportedVersion); what the text does not say is whether a sender the host refuses before the task runs gets that code or the admission refusal. This scenario accepts permissionDenied from the host's access gate and records it as a difference, not a failure; see the draft spec question 07",
  steps: [...setup, step({ id: "request-unserved-version", source: sGR3, do: { initiate: { by: "C", to: "P", kind: "grants-request", capture: "g", args: { version: "0.4" } } }, expect: [errOrGate("unsupportedVersion", "g"), got(NEXT, "g", "C", 0)] })],
  terminal: "refused", reads: ["C"], completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "refused" }] },
});
const s23 = scenario(23, {
  census: "GLS-01, GLS-02", title: "the Management Client lists the person's grants; a Context Client with no token asking for the list is refused with permissionDenied",
  spec: [T("grants/list/0.1/spec.md:110-112 (the Management Client lists the person's grants)"), T("grants/list/0.1/spec.md:244 (a caller that is neither the Management Client nor a Context Client with a token is permissionDenied)")],
  source: sGL, requires: [GL],
  steps: [...granted, act("list-by-manager", sGL, "K", "grants-list", "l1", {}, [got(`${GL}#response`, "l1", "K")]), act("list-by-client-without-token", sGL, "C", "grants-list", "l2", {}, [err("permissionDenied", "l2")])],
  terminal: "refused", reads: ["C"], completion: { thread: "l2", assert: [{ at: "C", thread: "l2", ceremony: "refused" }] },
});
const s24 = scenario(24, {
  census: "GRO-01, X-06", title: "the Context Client reads its own grant under its token; the Management Client presenting that token is refused with permissionDenied",
  spec: [T("grants/read-own/0.1/spec.md:111,247 (a token reads its own grant; a token that evidences no grant the caller acts under is permissionDenied)"), PENDING + " (question 22, token binding)"],
  source: sRO, requires: [RO],
  steps: [...granted, act("read-own", sRO, "C", "grants-read-own", "o1", { token: TOKEN }, [got(`${RO}#response`, "o1")]), act("read-own-by-manager", sRO, "K", "grants-read-own", "o2", { token: TOKEN }, [err("permissionDenied", "o2", "K")])],
  terminal: "refused", reads: ["K"], completion: { thread: "o2", assert: [{ at: "K", thread: "o2", ceremony: "refused" }, got(`${RO}#response`, "o1")] },
});

export const behaviouralScenarios: Scenario[] = [s1, s2, s3, s4, s5, s6, s7, s8, s9, s10, s11, s12, s13, s14, s15, s16, s17, s18, s19, s20, s21, s22, s23, s24];
void queryEntries; void resubmit; void TOKEN3; void EC; void RN;

export const bhFile: ScenarioFile = {
  format: SCENARIO_FORMAT, group: "BH-HCP", family: "ceremony-scenarios", evidence: "complete-ceremony",
  ceremony: { name: "HCP behaviour: the grant lifecycle (refusal and security paths)", channel: "proposed", choreography: "docs/42-hcp-behavioural-grants.md: the FC-HCP choreography (a Context Client's grant request is held, the Management Client approves, the client collects the grant and its token) followed by the refusal and security paths the grant tasks state: a wrong sender or token, an unknown grant, a repeat revoke, scope escalation, the fixed refusal message, the version ladder, election, relinquish, renew, list and read-own. Each scenario cites the census row (docs/42) and the specification line." },
  scenarios: behaviouralScenarios,
};
