// SPDX-License-Identifier: Apache-2.0
// Authoring source of the behavioural HCP group BH-HCP, tranche 6 (docs/47): the rules that need a moving clock, BH-HCP-153 onward. A sibling of the five earlier ceremony-hcp-*.ts files; their
// helpers build the scenario, this file's scenarios continue the numbering, and scripts/generate-bh-hcp.ts writes all six into vectors/bh-hcp/bh-hcp.json. Each scenario moves the provider's
// clock with a `clock` step (the test clock, optional capability hcpTestClock) and then reads what the provider does. A provider that cannot move its clock is skipped with the reason "needs a
// test clock" (reach, never failure). A scenario result is a scenario outcome, never a conformance count.
import type { Check, Scenario, ScenarioFile, ScenarioStep } from "../src/ceremony/scenario.ts";
import { hcpSource } from "../src/hcp/source.ts";
import { approve, createEntry, granted, queryEntries, request, revoke, setup } from "./ceremony-hcp.ts";
import { ERR, NEXT, PENDING, T, act, err, got, scenario, step } from "./ceremony-hcp-behavioural.ts";
import { BUNDLE, bigExport, exi, getChunk, oneOfCodes, pl, q19, refused, tx, bhFileAll as bhFileT5 } from "./ceremony-hcp-transfer.ts";

const S = "https://trusttasks.org/spec/";
const PROFILE = "ceremony-scenarios";
const U = (slug: string, v: string): string => `${S}${slug}/${v}`;
const GR = U("hcp/grants/request", "0.1"), GR3 = U("hcp/grants/request", "0.3"), EQ = U("hcp/entries/query", "0.1"), RW = U("hcp/grants/renew", "0.1"), EL = U("hcp/grants/elect", "0.1");
const GL = U("hcp/grants/list", "0.1"), RV = U("hcp/grants/revoke", "0.1"), RN = U("hcp/grants/revoked", "0.1"), AR = U("hcp/audit/read", "0.1"), EI = U("hcp/export/initiate", "0.1");
const src = (slug: string, v = "0.1") => hcpSource(`hcp/${slug}`, v, PROFILE);
const sGR = src("grants/request"), sGR3 = src("grants/request", "0.3"), sEQ = src("entries/query"), sRW = src("grants/renew"), sEL = src("grants/elect"), sGL = src("grants/list"), sRV = src("grants/revoke"), sAR = src("audit/read");
const sRN = src("grants/revoked");

const CLOCK = "optional:hcpTestClock";
const HOUR = 3_600_000, MIN = 60_000;
/** Move the provider's clock forward. */
const clk = (id: string, advanceMs: number): ScenarioStep => step({ id, do: { clock: { by: "P", advanceMs } } });
/** Set the provider's clock to an instant a document stated (plus `offsetMs`, default one second after). */
const clkTo = (id: string, toInstant: unknown, offsetMs?: number): ScenarioStep => step({ id, do: { clock: { by: "P", toInstant, ...(offsetMs === undefined ? {} : { offsetMs }) } } });
const GRANT_EXPIRES = { $received: { at: "C", type: `${GR}#response`, thread: "g", member: "grant.expiresAt" } };
const ELECT_BY = { $received: { at: "C", type: NEXT, thread: "g", member: "expects.0.hint.electBy" } };
const q = (cap: string, expect: Check[]): ScenarioStep => act(`query-${cap}`, sEQ, "C", "entries-query", cap, {}, expect);
const auditRead = (id: string, cap: string, args: Record<string, unknown>, expect: Check[]): ScenarioStep => act(id, sAR, "K", "audit-read", cap, args, expect);
const listBy = (id: string, cap: string, status: string, expect: Check[]): ScenarioStep => act(id, sGL, "K", "grants-list", cap, { status }, expect);
const readGranted = [...granted, createEntry, queryEntries];
const persistReq = step({ id: "request", source: sGR3, do: { initiate: { by: "C", to: "P", kind: "grants-request", capture: "g", args: { version: "0.3", grantType: "persistent" } } }, expect: [got(NEXT, "g"), { at: "C", thread: "g", ceremony: "held" }] });
const persistAgain = (id: string, expect: Check[]): ScenarioStep => step({ id, source: sGR3, do: { initiate: { by: "C", to: "P", kind: "grants-request", thread: "g", args: { version: "0.3", grantType: "persistent" } } }, expect });
const elect = (id: string, cap: string, expect: Check[]): ScenarioStep => act(id, sEL, "K", "grants-elect", cap, { requestThreadId: "$thread:g" }, expect);
const ackNotice = step({ id: "acknowledge", source: sRN, do: { initiate: { by: "C", to: "P", kind: "revoked-ack", capture: "n" } } });
const withExpect = (s: ScenarioStep, expect: Check[]): ScenarioStep => ({ ...s, expect });
const notices = (n: number | { atLeast: number }): Check => ({ at: "C", received: { type: RN, anyThread: true, ...(typeof n === "number" ? { count: n } : n) } });
/** A grant the client holds entries under, revoked: a notice is owed (RN Delivery rules, When a notice is sent). */
const revokedWithNotice = [...readGranted, revoke];
const PROVIDER_POLICY = "The lifetime of a hold is the provider's policy (grants/request 0.3 rule 6): the scenario moves the clock a week, far past any lifetime a provider would set";

const s153 = scenario(153, {
  doc: "47", census: "GRQ-07", title: "a held request whose hold has lapsed is refused with permissionDenied on the next resubmission, the same refusal as a decline",
  spec: [T("grants/request/0.3/spec.md:230 (a hold has a lifetime, which is provider policy, and when it passes the policy denies; the next resubmission is permissionDenied)"), T("grants/request/0.3/spec.md:347 (Errors: the hold expired)"), PROVIDER_POLICY],
  source: sGR, requires: [CLOCK],
  steps: [...setup, request, clk("hold-lapses", 7 * 24 * HOUR), act("resubmit-after-lapse", sGR, "C", "grants-request", "g", {}, [err("permissionDenied", "g")], "g")],
  terminal: "refused", reads: ["C"], completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "refused" }] },
});
const s154 = scenario(154, {
  doc: "47", census: "GRQ-12", title: "within the hour after the first response a resubmission gets the same grant and a new token; after the hour it is refused with permissionDenied",
  spec: [T("grants/request/0.3/spec.md:367 (Repeated requests, After approval: within the hour the same grant and a newly issued token, never a second grant)"), T("grants/request/0.3/spec.md:347 (Errors: a resubmission after the post-approval window is permissionDenied)")],
  source: sGR, requires: [CLOCK],
  steps: [...granted, clk("thirty-minutes", 30 * MIN), act("resubmit-within-the-hour", sGR, "C", "grants-request", "g", {}, [got(`${GR}#response`, "g", "C", 2)], "g"), clk("past-the-hour", 31 * MIN),
    act("resubmit-after-the-hour", sGR, "C", "grants-request", "g", {}, [err("permissionDenied", "g")], "g")],
  terminal: "refused", reads: ["C"], completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "refused" },
    { agree: { a: { at: "C", thread: "g", type: `${GR}#response`, nth: 0 }, b: { at: "C", thread: "g", type: `${GR}#response`, nth: -1 }, member: "grant.grantId" } },
    { agree: { a: { at: "C", thread: "g", type: `${GR}#response`, nth: 0 }, b: { at: "C", thread: "g", type: `${GR}#response`, nth: -1 }, member: "accessToken", equal: false } }] },
});
const s155 = scenario(155, {
  doc: "47", census: "GEL-04, GRQ-09", title: "an election that arrives after electBy is refused with hcp/grants/elect:electionClosed and the grant's id, and the grant was issued temporary with election none",
  spec: [T("grants/elect/0.1/spec.md:216 (the request's electBy passed before the election arrived: electionClosed, retryable false, details.grantId)"), T("grants/request/0.3/spec.md:232 (when electBy passes with no election the provider issues the grant temporary, and the response says so: election none)")],
  source: sEL, requires: [CLOCK, U("hcp/grants/elect", "0.1"), GR3],
  steps: [...setup, persistReq, approve("approve"), clkTo("electBy-passes", ELECT_BY), elect("elect-too-late", "e1", [err("hcp/grants/elect:electionClosed", "e1", "K")]),
    persistAgain("resubmit-after-electBy", [got(`${GR3}#response`, "g")])],
  terminal: "completed", reads: ["C"], completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "completed" }, pl("K", "e1", ERR, "details.grantId", { present: true }),
    pl("C", "g", `${GR3}#response`, "election", { equals: "none" }), pl("C", "g", `${GR3}#response`, "grant.grantType", { equals: "temporary" }),
    { agree: { a: { at: "K", thread: "e1", type: ERR }, b: { at: "C", thread: "g", type: `${GR3}#response` }, member: "details.grantId", memberB: "grant.grantId" } }] },
});
const s156 = scenario(156, {
  doc: "47", census: "GEL-04, GEL-01", title: "an election that arrives a minute before electBy is accepted: the grant is persistent and the response says election persistent",
  spec: [T("grants/request/0.3/spec.md:232 (the hold continues until the person elects or electBy passes, whichever comes first)"), T("grants/elect/0.1/spec.md:216 (only an election after electBy is electionClosed)")],
  source: sEL, requires: [CLOCK, EL, GR3],
  steps: [...setup, persistReq, approve("approve"), clkTo("just-before-electBy", ELECT_BY, -MIN), elect("elect-in-time", "e1", [got(`${EL}#response`, "e1", "K")]), persistAgain("resubmit-after-election", [got(`${GR3}#response`, "g")])],
  terminal: "completed", reads: ["C"], completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "completed" }, pl("C", "g", `${GR3}#response`, "election", { equals: "persistent" }), pl("C", "g", `${GR3}#response`, "grant.grantType", { equals: "persistent" })] },
});
const s157 = scenario(157, {
  doc: "47", census: "X-05, GLS-06", title: "after the grant's expiresAt its token is refused with hcp:invalidToken and the Management Client's list shows the grant as expired",
  spec: [T("entries/query/0.1/spec.md:327 (an unknown, malformed, expired or revoked token is hcp:invalidToken, retryable false)"), T("grants/list/0.1/spec.md:186 (status expired lists the grants that have expired)")],
  source: sEQ, requires: [CLOCK, GL],
  steps: [...readGranted, clkTo("grant-expires", GRANT_EXPIRES), q("q2", [err("hcp:invalidToken", "q2")]), listBy("list-expired", "l1", "expired", [got(`${GL}#response`, "l1", "K")])],
  terminal: "refused", reads: ["C"], completion: { thread: "q2", assert: [{ at: "C", thread: "q2", ceremony: "refused" }, pl("K", "l1", `${GL}#response`, "grants", { length: 1 }), pl("K", "l1", `${GL}#response`, "grants.0.status", { equals: "expired" })] },
});
const s158 = scenario(158, {
  doc: "47", census: "GRN-02", title: "the client renews its grant after the grant's expiresAt: refused with hcp/grants/renew:grantExpired, and the grant is not renewed",
  spec: [T("grants/renew/0.1/spec.md:202 (an expired temporary grant is grantExpired, retryable false)")],
  source: sRW, requires: [CLOCK, RW],
  steps: [...granted, clkTo("grant-expires", GRANT_EXPIRES), act("renew-expired", sRW, "C", "grants-renew", "w", {}, [err("hcp/grants/renew:grantExpired", "w")])],
  terminal: "refused", reads: ["C"], completion: { thread: "w", assert: [{ at: "C", thread: "w", ceremony: "refused" }] },
});
const s159 = scenario(159, {
  doc: "47", census: "GRN-03", title: "a renewal a minute before the grant ends gets a token that does not outlast the grant",
  spec: [T("grants/renew/0.1/spec.md:154 (a renewed token never outlasts the grant's expiresAt)"), T("grants/renew/0.1/spec.md:211 (a new token under the same grant; nothing else changes)")],
  source: sRW, requires: [CLOCK, RW],
  steps: [...granted, clkTo("grant-nearly-ends", GRANT_EXPIRES, -MIN), act("renew-near-the-end", sRW, "C", "grants-renew", "w", {}, [got(`${RW}#response`, "w")])],
  terminal: "completed", reads: ["C"], completion: { thread: "w", assert: [{ at: "C", thread: "w", ceremony: "completed" },
    { agree: { a: { at: "C", thread: "w", type: `${RW}#response` }, b: { at: "C", thread: "g", type: `${GR}#response` }, member: "tokenExpiresAt", memberB: "grant.expiresAt", atMost: true } }] },
});
const s160 = scenario(160, {
  doc: "47", census: "GRV-06", title: "the Management Client revokes a grant that has expired: the revocation succeeds, the grant stays expired, the log holds no grant.revoked event and the client is sent no notice",
  spec: [T("grants/revoke/0.1/spec.md:199 (revoking an expired grant succeeds with the empty response; the status stays expired; no notice, no event)")],
  source: sRV, requires: [CLOCK, GL, U("hcp/audit/read", "0.1")],
  steps: [...readGranted, clkTo("grant-expires", GRANT_EXPIRES), revoke, listBy("list-expired", "l1", "expired", [got(`${GL}#response`, "l1", "K")]),
    auditRead("audit-revoked", "a1", { eventType: "grant.revoked" }, [got(`${AR}#response`, "a1", "K")])],
  terminal: "completed", reads: ["K"], completion: { thread: "a1", assert: [{ at: "K", thread: "a1", ceremony: "completed" }, got(`${RV}#response`, "r", "K"), pl("K", "l1", `${GL}#response`, "grants.0.status", { equals: "expired" }),
    pl("K", "a1", `${AR}#response`, "events", { length: 0 }), notices(0)] },
});
const s161 = scenario(161, {
  doc: "47", census: "ARD-02", title: "an audit cursor is still accepted 299 seconds after the provider issued it",
  spec: [T("audit/read/0.1/spec.md:309 (cursors are opaque and valid for at least 300 seconds)"), T("audit/read/0.1/spec.md:153 (cursor is a previous response's nextCursor)")],
  source: sAR, requires: [CLOCK, U("hcp/audit/read", "0.1")],
  steps: [...readGranted, auditRead("audit-first-page", "a1", { limit: 1 }, [got(`${AR}#response`, "a1", "K")]), clk("just-under-300-seconds", 299_000),
    auditRead("audit-second-page", "a2", { limit: 1, cursor: { $received: { at: "K", type: `${AR}#response`, thread: "a1", member: "nextCursor" } } }, [got(`${AR}#response`, "a2", "K")])],
  terminal: "completed", reads: ["K"], completion: { thread: "a2", assert: [{ at: "K", thread: "a2", ceremony: "completed" }, pl("K", "a2", `${AR}#response`, "events", { length: 1 })] },
});
const s162 = scenario(162, {
  doc: "47", census: "XFR-04, EXI-05", title: "once a staged export's expiresAt has passed the provider refuses the next get-chunk (terminalState, or notFound for a transfer it no longer remembers)",
  spec: [T("export/initiate/0.1/spec.md:212 (a transfer ends at the first of transfer/end, its expiresAt, the end of the authority; the provider MUST discard every byte it staged)"), T("export/initiate/0.1/spec.md:208 (later tasks of an ended transfer are refused with terminalState)")],
  clarify: q19, source: src("transfer/get-chunk"), requires: [CLOCK, U("hcp/export/initiate", "0.1"), U("hcp/transfer/get-chunk", "0.1")],
  steps: bigExport([exi("initiate", "x", { maxChunkSize: 16384 }), getChunk("chunk-0", 0, "x", BUNDLE(), [got(U("hcp/transfer/get-chunk", "0.1") + "#response", "x", "K")]),
    clkTo("transfer-expires", { $received: { at: "K", type: `${EI}#response`, thread: "x", member: "descriptor.expiresAt" } }),
    tx("chunk-after-expiry", "transfer/get-chunk", "K", "a", { bundleId: BUNDLE(), index: 1 }, [got(ERR, "a", "K")])]),
  terminal: "refused", reads: ["K"], completion: refused("a", "K", oneOfCodes("a", "hcp/transfer/get-chunk:terminalState", "hcp/transfer/get-chunk:notFound")),
});
const s163 = scenario(163, {
  doc: "47", census: "GRD-03", title: "a revocation notice the client does not acknowledge is delivered again, at least 5 attempts over at least an hour, each carrying the same noticeId",
  spec: [T("grants/revoked/0.1/spec.md:249 (Retries: until an acknowledgement, a further attempt with exponential backoff, at least 5 attempts over at least one hour; every attempt carries the notice's payload unchanged, so the same noticeId)")],
  clarify: PENDING + " (question 16: the retry is a carriage rule, a declared departure from HCP 9.9: every attempt is a new document with a fresh id and issuedAt carrying the notice's payload unchanged)", source: sRN, requires: [CLOCK],
  steps: [...revokedWithNotice, clk("ninety-minutes", 90 * MIN), withExpect(ackNotice, [{ at: "C", thread: "n", received: { type: RN, atLeast: 5 } }])],
  terminal: "completed", reads: ["C"], completion: { thread: "n", assert: [{ at: "C", thread: "n", ceremony: "completed" },
    { agree: { a: { at: "C", thread: "n", type: RN, nth: 0 }, b: { at: "C", thread: "n", type: RN, nth: -1 }, member: "noticeId" } }] },
});
const s164 = scenario(164, {
  doc: "47", census: "GRD-03", title: "a revocation notice the client acknowledged is not delivered again, however long the provider waits",
  spec: [T("grants/revoked/0.1/spec.md:249 (Retries: until it receives an acknowledgement)"), T("grants/revoked/0.1/spec.md:251 (any acknowledgement is successful delivery)")],
  source: sRN, requires: [CLOCK],
  steps: [...revokedWithNotice, withExpect(ackNotice, [{ at: "C", thread: "n", received: { type: RN, count: 1 } }]), clk("two-hours", 2 * HOUR), clk("a-day", 24 * HOUR)],
  terminal: "completed", reads: ["C"], completion: { thread: "n", assert: [{ at: "C", thread: "n", ceremony: "completed" }, notices(1)] },
});
const s165 = scenario(165, {
  doc: "47", census: "GRD-03, GRD-08", title: "a revocation notice never acknowledged is abandoned, and the log then holds one revocation.notified event for it",
  spec: [T("grants/revoked/0.1/spec.md:249 (delivery not acknowledged 24 hours after the first attempt is abandoned)"), T("grants/revoked/0.1/spec.md:251 (Audit: revocation.notified is recorded on the first acknowledgement, or when the provider abandons delivery)")],
  source: sRN, requires: [CLOCK, U("hcp/audit/read", "0.1")],
  steps: [...revokedWithNotice, clk("past-24-hours", 25 * HOUR), auditRead("audit-notified", "a1", { eventType: "revocation.notified" }, [got(`${AR}#response`, "a1", "K")])],
  terminal: "completed", reads: ["K"], completion: { thread: "a1", assert: [{ at: "K", thread: "a1", ceremony: "completed" }, pl("K", "a1", `${AR}#response`, "events", { length: 1 })] },
});

const s166 = scenario(166, {
  doc: "47", census: "GRQ-09, GEL-04", title: "when electBy passes with no election the next resubmission gets the grant issued temporary with election none, and a later election is refused with hcp/grants/elect:electionClosed naming that grant",
  spec: [T("grants/request/0.3/spec.md:232 (when electBy passes with no election, the provider issues the grant temporary, and the response says so: election none)"), T("grants/elect/0.1/spec.md:216 (the request's electBy passed before the election arrived: electionClosed, retryable false, details.grantId)")],
  source: sGR3, requires: [CLOCK, EL, GR3],
  steps: [...setup, persistReq, approve("approve"), clkTo("electBy-passes", ELECT_BY), persistAgain("resubmit-after-electBy", [got(`${GR3}#response`, "g")]), elect("elect-too-late", "e1", [err("hcp/grants/elect:electionClosed", "e1", "K")])],
  terminal: "completed", reads: ["C"], completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "completed" }, pl("C", "g", `${GR3}#response`, "election", { equals: "none" }), pl("C", "g", `${GR3}#response`, "grant.grantType", { equals: "temporary" }),
    { agree: { a: { at: "K", thread: "e1", type: ERR }, b: { at: "C", thread: "g", type: `${GR3}#response` }, member: "details.grantId", memberB: "grant.grantId" } }] },
});

export const clockScenarios: Scenario[] = [s153, s154, s155, s156, s157, s158, s159, s160, s161, s162, s163, s164, s165, s166];

/** The whole group BH-HCP: tranches 1 to 5 and tranche 6 (docs/47, the rules that need a moving clock). */
export const bhFileAll: ScenarioFile = {
  ...bhFileT5,
  ceremony: { ...bhFileT5.ceremony, name: `${bhFileT5.ceremony.name}, and the rules that need a moving clock`,
    choreography: `${bhFileT5.ceremony.choreography} Tranche 6 (docs/47-hcp-behavioural-clock.md): the rules that depend on time (a hold that lapses, the hour after approval, electBy and the election, a grant's expiry and its renewal and revocation, a revocation notice's retries and abandonment, an audit cursor's validity, a transfer's life), each played by moving the provider's clock with a clock step; a provider that cannot move its clock is skipped with the reason "needs a test clock".` },
  scenarios: [...bhFileT5.scenarios, ...clockScenarios],
};
