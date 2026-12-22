// SPDX-License-Identifier: Apache-2.0
// Authoring source of the behavioural HCP group BH-HCP, tranche 7 (docs/48): the four families a single scan reaches, BH-HCP-167 onward. A sibling of the six earlier ceremony-hcp-*.ts files;
// their helpers build the scenario, this file's scenarios continue the numbering, and scripts/generate-bh-hcp.ts writes all seven into vectors/bh-hcp/bh-hcp.json. A scenario result is a
// scenario outcome, never a conformance count.
import type { Check, Scenario, ScenarioFile, ScenarioStep } from "../src/ceremony/scenario.ts";
import { hcpSource } from "../src/hcp/source.ts";
import { approve, createEntry, queryEntries, revoke, setup } from "./ceremony-hcp.ts";
import { ERR, PENDING, T, act, err, got, scenario, step } from "./ceremony-hcp-behavioural.ts";
import { s188 } from "./ceremony-hcp-audit.ts";
import { bhFileAll as bhFileT6 } from "./ceremony-hcp-clock.ts";

const S = "https://trusttasks.org/spec/";
const PROFILE = "ceremony-scenarios";
const U = (slug: string, v: string): string => `${S}${slug}/${v}`;
const GR = U("hcp/grants/request", "0.1"), AR = U("hcp/audit/read", "0.1"), SHR = U("hcp/shares/report", "0.1");
const src = (slug: string, v = "0.1") => hcpSource(`hcp/${slug}`, v, PROFILE);
const sGR = src("grants/request"), sAR = src("audit/read"), sSHR = src("shares/report");
const pl = (at: string, thread: string, type: string, member: string, test: Record<string, unknown>): Check => ({ at, thread, payload: { type, member, ...test } });

const TOKEN = { $received: { at: "C", type: `${GR}#response`, thread: "g", member: "accessToken" } };
const SHARING_GATE = "optional:hcpOnwardSharing";
const SHARING = { onwardSharing: { domains: ["restaurants.example"] } };
const sharingRequest = (args: Record<string, unknown>): ScenarioStep => step({ id: "request", source: sGR, do: { initiate: { by: "C", to: "P", kind: "grants-request", capture: "g", args } },
  expect: [{ at: "C", thread: "g", received: { type: `${S}trust-task-next-step/0.1`, count: 1 } }, { at: "C", thread: "g", ceremony: "held" }] });
const sharingResubmit = (args: Record<string, unknown>): ScenarioStep => step({ id: "resubmit", source: sGR, do: { initiate: { by: "C", to: "P", kind: "grants-request", thread: "g", args } },
  expect: [{ at: "C", thread: "g", received: { type: `${GR}#response`, count: 1 } }, { at: "C", thread: "g", ceremony: "completed" }] });
/** A grant (with onward sharing requested when `args` says so), one entry created and disclosed to the client: the share the client then reports is of that entry. */
const sharedGrant = (args: Record<string, unknown> = {}): ScenarioStep[] => [...setup, sharingRequest(args), approve("approve"), sharingResubmit(args), createEntry, queryEntries];
const reportShare = (id: string, args: Record<string, unknown>, expect: Check[], by: "C" | "K" = "C"): ScenarioStep => act(id, sSHR, by, "shares-report", "s", args, expect);
const auditShared = (): ScenarioStep => act("audit-shared", sAR, "K", "audit-read", "a1", { eventType: "context.shared" }, [got(`${AR}#response`, "a1", "K")]);
const recorded = (permitted: boolean): Check[] => [pl("K", "a1", `${AR}#response`, "events", { length: 1 }), pl("K", "a1", `${AR}#response`, "events.0.eventType", { equals: "context.shared" }), pl("K", "a1", `${AR}#response`, "events.0.data.permitted", { equals: permitted })];
const DATA_NOTE = "The audit/read payload leaves an event's `data` open (the family says only that the event records permitted: the suite reads it as data.permitted, the way the oracle writes it; a provider that places it elsewhere is a question for the specification, not a finding)";
const REFUSED_BUT_RECORDED = (what: string, mutantLine?: string): string[] => [T("shares/report/0.1/spec.md:91 (a share the grant did not allow is still recorded, with permitted false, and the task fails with permissionDenied; the event is recorded either way)"), what, ...(mutantLine === undefined ? [] : [mutantLine]), DATA_NOTE];

const s167 = scenario(167, {
  doc: "48", census: "SHR-01", title: "a Context Client reports a share under a grant that carries no onward sharing: refused with permissionDenied, and the log holds one context.shared event with permitted false",
  spec: REFUSED_BUT_RECORDED("shares/report/0.1/spec.md:89 (a share is one the grant allowed only where the authorization detail covering the entries carries onwardSharing)"),
  source: sSHR, requires: [SHR, AR],
  steps: [...sharedGrant(), reportShare("report-not-allowed", {}, [err("permissionDenied", "s")]), auditShared()],
  terminal: "completed", reads: ["K"], completion: { thread: "a1", assert: [{ at: "K", thread: "a1", ceremony: "completed" }, ...recorded(false)] },
});
const s168 = scenario(168, {
  doc: "48", census: "SHR-01", title: "a Context Client reports a share with an organization outside the grant's domains: refused with permissionDenied, and recorded with permitted false",
  spec: REFUSED_BUT_RECORDED("shares/report/0.1/spec.md:89 (the recipient's domain is within the detail's domains, where present)"),
  source: sSHR, requires: [SHR, AR, SHARING_GATE],
  steps: [...sharedGrant(SHARING), reportShare("report-other-domain", { domain: "elsewhere.example" }, [err("permissionDenied", "s")]), auditShared()],
  terminal: "completed", reads: ["K"], completion: { thread: "a1", assert: [{ at: "K", thread: "a1", ceremony: "completed" }, ...recorded(false)] },
});
const s169 = scenario(169, {
  doc: "48", census: "SHR-01", title: "a Context Client reports a share for a purpose that is not one of the grant's purposes: refused with permissionDenied, and recorded with permitted false",
  spec: REFUSED_BUT_RECORDED("shares/report/0.1/spec.md:89 (purpose is one of the detail's purposes)"),
  source: sSHR, requires: [SHR, AR, SHARING_GATE],
  steps: [...sharedGrant(SHARING), reportShare("report-other-purpose", { purpose: "https://registry.trustoverip.org/dtg/purpose/personalisation/1" }, [err("permissionDenied", "s")]), auditShared()],
  terminal: "completed", reads: ["K"], completion: { thread: "a1", assert: [{ at: "K", thread: "a1", ceremony: "completed" }, ...recorded(false)] },
});
const s170 = scenario(170, {
  doc: "48", census: "SHR-01", title: "a Context Client reports a share of an entry the provider never disclosed to it: refused with permissionDenied, and recorded with permitted false (the report is not taken as proof)",
  spec: REFUSED_BUT_RECORDED("shares/report/0.1/spec.md:89,91 (every entry was eligible; the provider checks this against its own state, the client's report is not taken as proof that the share was allowed)"),
  source: sSHR, requires: [SHR, AR, SHARING_GATE],
  steps: [...sharedGrant(SHARING), reportShare("report-unknown-ref", { refs: ["ref-never-disclosed-to-this-client"] }, [err("permissionDenied", "s")]), auditShared()],
  terminal: "completed", reads: ["K"], completion: { thread: "a1", assert: [{ at: "K", thread: "a1", ceremony: "completed" }, ...recorded(false)] },
});
const s171 = scenario(171, {
  doc: "48", census: "SHR-02", title: "a Context Client reports a share the grant allowed: answered with the empty object, and the log holds one context.shared event with permitted true",
  spec: [T("shares/report/0.1/spec.md:127 (the provider answers when the report is recorded and the share was one the grant allowed; the payload is the empty object)"), T("shares/report/0.1/spec.md:37 (the provider appends a context.shared audit event for every report)"), DATA_NOTE],
  source: sSHR, requires: [SHR, AR, SHARING_GATE],
  steps: [...sharedGrant(SHARING), reportShare("report-allowed", {}, [got(`${SHR}#response`, "s")]), auditShared()],
  terminal: "completed", reads: ["K"], completion: { thread: "a1", assert: [{ at: "K", thread: "a1", ceremony: "completed" }, ...recorded(true)] },
});
const s172 = scenario(172, {
  doc: "48", census: "SHR-03, X-06", title: "the Management Client presents the Context Client's access token on a share report: refused with permissionDenied (a token is bound to the client it was issued to), and nothing is recorded",
  spec: [T("shares/report/0.1/spec.md:93 (a token issued to a client other than the one the issuer VID identifies is refused with permissionDenied)"), PENDING + " (question 22, token binding)"],
  source: sSHR, requires: [SHR, AR],
  steps: [...sharedGrant(), reportShare("report-with-others-token", { token: TOKEN, refs: ["ref-1"] }, [err("permissionDenied", "s", "K")], "K"), auditShared()],
  terminal: "completed", reads: ["K"], completion: { thread: "a1", assert: [{ at: "K", thread: "a1", ceremony: "completed" }, pl("K", "a1", `${AR}#response`, "events", { length: 0 })] },
});
const s173 = scenario(173, {
  doc: "48", census: "SHR-04, X-05", title: "a Context Client reports a share under a grant that was revoked: refused with hcp:invalidToken, and nothing is recorded",
  spec: [T("shares/report/0.1/spec.md:22-27 (hcp:invalidToken: a token issued under a revoked grant fails here too, pending HCP confirmation, question 2)"), PENDING + " (question 2, revoked-token error)"],
  source: sSHR, requires: [SHR, AR],
  steps: [...sharedGrant(), revoke, reportShare("report-after-revoke", {}, [err("hcp:invalidToken", "s")]), auditShared()],
  terminal: "completed", reads: ["K"], completion: { thread: "a1", assert: [{ at: "K", thread: "a1", ceremony: "completed" }, pl("K", "a1", `${AR}#response`, "events", { length: 0 })] },
});

// ---- the removal notice (MCL-05, MCL-07) -----------------------------------------------------------------------------------------------------------------------
const MS = U("hcp/management-client/set", "0.1"), MG = U("hcp/management-client/get", "0.1"), RNQ = `${U("hcp/management-client/removal-notice", "0.1")}#request`;
const FR = U("hcp/grants/fetch-request", "0.1"), ISS = `${U("hcp/grants/issued", "0.1")}#request`;
const sMS = src("management-client/set"), sMG = src("management-client/get"), sRN = src("management-client/removal-notice"), sFR = src("grants/fetch-request"), sIS = src("grants/issued");
const SECOND_GATE = "optional:hcpSecondManager", SITE_GATE = "optional:hcpFetchSite", CLOCK_GATE = "optional:hcpTestClock";
const NEXT = U("trust-task-next-step", "0.1"), CREQ = U("task-consent/request", "0.1");
const q84 = PENDING + " (question 84, the channel that tells the person's devices of a removal; question 83, the delay)";
/** Two keys on the Management Client list: the deployment names none, K sets itself, C is enrolled as a further administrator and K adds it. */
const twoKeys = (): ScenarioStep[] => [
  step({ id: "connect", do: { connect: "all" } }),
  step({ id: "configure", do: { decide: { by: "P", action: "hcp.configure", args: { managementClient: false, contextSources: true } } } }),
  step({ id: "enrol-second", do: { decide: { by: "P", action: "hcp.admin", args: { did: "$C" } } } }),
  act("first-key", sMS, "K", "management-client-set", "m1", { payload: { did: "$K" } }, [got(`${MS}#response`, "m1", "K")]),
  act("add-second", sMS, "K", "management-client-set", "m2", { payload: { action: "add", did: "$C" } }, [got(`${MS}#response`, "m2", "K")]),
];
const askRemoval = (): ScenarioStep => act("remove-second", sMS, "K", "management-client-set", "m3", { payload: { action: "remove", did: "$C" } }, [got(`${MS}#response`, "m3", "K")]);
const ackNotice = (id: string, by: "C" | "K", cap: string, event: string): ScenarioStep => act(id, sRN, by, "removal-ack", cap, { event }, [got(RNQ, cap, by)]);
const noticeIs = (at: "C" | "K", thread: string, member: string, test: Record<string, unknown>): Check => pl(at, thread, RNQ, member, test);
const MCL_WHOM = T("management-client/removal-notice/0.1/spec.md:259 (one notice per event to every key on the Management Client list and to the target, each with its own document and thread)");
const MCL_ID = T("management-client/removal-notice/0.1/spec.md:124 (noticeId: fresh for each event, the same value to every recipient of that event)");

const s174 = scenario(174, {
  doc: "48", census: "MCL-05", title: "a listed key asks to remove another listed key: the requester and the target are each told it was requested, with one noticeId, and each acknowledges",
  spec: [T("management-client/removal-notice/0.1/spec.md:111 (requested: a listed key's remove of another key is recorded as pending)"), MCL_WHOM, MCL_ID, T("management-client/removal-notice/0.1/spec.md:128 (cancelledBy comes with the event cancelled, and with no other)")],
  clarify: q84, source: sRN, requires: [MS, SECOND_GATE],
  steps: [...twoKeys(), askRemoval(), ackNotice("target-acknowledges", "C", "n1", "requested"), ackNotice("requester-acknowledges", "K", "n2", "requested")],
  terminal: "completed", reads: ["K"], completion: { thread: "n2", assert: [{ at: "K", thread: "n2", ceremony: "completed" }, { at: "C", thread: "n1", ceremony: "completed" },
    noticeIs("K", "n2", "event", { equals: "requested" }), noticeIs("K", "n2", "removal.did", { present: true }), noticeIs("K", "n2", "removal.requestedBy", { present: true }), noticeIs("K", "n2", "cancelledBy", { absent: true }),
    { at: "K", agree: { a: { at: "K", thread: "n2", type: RNQ }, b: { at: "C", thread: "n1", type: RNQ }, member: "noticeId" } }] },
});
const s175 = scenario(175, {
  doc: "48", census: "MCL-05, MCL-07", title: "the removal is cancelled: the target and the requester are told it was cancelled, with cancelledBy naming the key that cancelled it",
  spec: [T("management-client/removal-notice/0.1/spec.md:114 (cancelled: a listed key's cancelRemoval ended it; cancelledBy names that key)"), T("management-client/removal-notice/0.1/spec.md:128 (cancelledBy is REQUIRED with the event cancelled)"), MCL_WHOM],
  clarify: q84, source: sRN, requires: [MS, SECOND_GATE],
  steps: [...twoKeys(), askRemoval(), ackNotice("target-acknowledges-requested", "C", "n1", "requested"),
    act("cancel-removal", sMS, "C", "management-client-set", "m4", { payload: { action: "cancelRemoval", did: "$C" } }, [got(`${MS}#response`, "m4", "C")]),
    ackNotice("target-acknowledges-cancelled", "C", "n3", "cancelled"), ackNotice("requester-acknowledges-cancelled", "K", "n4", "cancelled")],
  terminal: "completed", reads: ["K"], completion: { thread: "n4", assert: [{ at: "K", thread: "n4", ceremony: "completed" }, { at: "C", thread: "n3", ceremony: "completed" },
    noticeIs("K", "n4", "event", { equals: "cancelled" }), noticeIs("K", "n4", "cancelledBy", { present: true }), noticeIs("C", "n3", "cancelledBy", { present: true }),
    { at: "K", agree: { a: { at: "C", thread: "n3", type: RNQ }, b: { at: "C", thread: "n1", type: RNQ }, member: "noticeId", equal: false } }, { at: "K", agree: { a: { at: "K", thread: "n4", type: RNQ }, b: { at: "C", thread: "n3", type: RNQ }, member: "noticeId" } }] },
});
const s176 = scenario(176, {
  doc: "48", census: "MCL-05", title: "the delay passes and the removal takes effect: the target has left the list, and the target and the requester are told it was applied",
  spec: [T("management-client/removal-notice/0.1/spec.md:115 (applied: it took effect, the target left the list)"), T("management-client/removal-notice/0.1/spec.md:259 (the target is told whether it is still listed or not)"), T("management-client/set/0.1/spec.md Removal delay item 3 (at effectiveAt the target leaves the list)")],
  clarify: q84, source: sRN, requires: [MS, MG, SECOND_GATE, CLOCK_GATE],
  steps: [...twoKeys(), askRemoval(), step({ id: "a-day-passes", do: { clock: { by: "P", advanceMs: 25 * 3_600_000 } } }), ackNotice("target-acknowledges", "C", "n1", "applied"), ackNotice("requester-acknowledges", "K", "n2", "applied"),
    act("read-list", sMG, "K", "management-client-get", "g1", { payload: {} }, [got(`${MG}#response`, "g1", "K")])],
  terminal: "completed", reads: ["K"], completion: { thread: "g1", assert: [{ at: "K", thread: "g1", ceremony: "completed" }, noticeIs("C", "n1", "event", { equals: "applied" }), pl("K", "g1", `${MG}#response`, "keys", { length: 1 }), pl("K", "g1", `${MG}#response`, "pendingRemovals", { length: 0 })] },
});
const s177 = scenario(177, {
  doc: "48", census: "MCL-05", title: "the provider's configuration names the Management Client while a removal is pending, then stops naming one: the target is told held, then resumed",
  spec: [T("management-client/removal-notice/0.1/spec.md:112 (held: the configuration names the Management Client while the removal is pending)"), T("management-client/removal-notice/0.1/spec.md:113 (resumed: the configuration no longer names one, and the removal is pending again with a fresh delay)")],
  clarify: q84, source: sRN, requires: [MS, SECOND_GATE],
  steps: [...twoKeys(), askRemoval(), ackNotice("target-acknowledges-requested", "C", "n1", "requested"),
    step({ id: "configuration-names-one", do: { decide: { by: "P", action: "hcp.configure", args: { managementClient: "$K", contextSources: true } } } }), ackNotice("target-acknowledges-held", "C", "n2", "held"),
    step({ id: "configuration-names-none", do: { decide: { by: "P", action: "hcp.configure", args: { managementClient: false, contextSources: true } } } }), ackNotice("target-acknowledges-resumed", "C", "n3", "resumed")],
  terminal: "completed", reads: ["C"], completion: { thread: "n3", assert: [{ at: "C", thread: "n3", ceremony: "completed" }, noticeIs("C", "n2", "event", { equals: "held" }), noticeIs("C", "n3", "event", { equals: "resumed" }), noticeIs("C", "n3", "removal.did", { present: true })] },
});

// ---- grants/fetch-request and grants/issued (GFR-01 to GFR-06, GIS-01) ----------------------------------------------------------------------------------------
const legA = (id: string, by: "C" | "K", cap: string, args: Record<string, unknown>, expect: Check[]): ScenarioStep => act(id, sFR, by, "fetch-request", cap, args, expect);
const SITE = { sitePeerDid: "$C" };
const q77 = PENDING + " (question 77, a request the provider fetches; question 78, pushing the token; question 74, which Management Client is asked)";
const MCP_ERR = (c: string, at: "C" | "K"): Check => err(`hcp/grants/fetch-request:${c}`, "f", at);
const s178 = scenario(178, {
  doc: "48", census: "GFR-01", title: "a Context Client asks the provider to fetch a request (leg A): refused with permissionDenied, and nothing is fetched or held",
  spec: [T("grants/fetch-request/0.1/spec.md:121 (leg A: unless the issuer is the Management Client in effect, permissionDenied with one fixed message; a Context Client never fetches a request)"), T("grants/fetch-request/0.1/spec.md:224 (errors table: leg A from an issuer that is not the Management Client in effect)")],
  clarify: q77, source: sFR, requires: [FR],
  steps: [...setup, legA("context-client-asks", "C", "f", SITE, [err("permissionDenied", "f")])],
  terminal: "refused", reads: ["C"], completion: { thread: "f", assert: [{ at: "C", thread: "f", ceremony: "refused" }, { at: "K", received: { type: CREQ, count: 0, anyThread: true } }] },
});
const s179 = scenario(179, {
  doc: "48", census: "GFR-02", title: "the Management Client asks the provider to fetch a request (leg A) without naming the site: refused with malformedRequest",
  spec: [T("grants/fetch-request/0.1/spec.md:130 (sitePeerDid is REQUIRED in leg A)"), T("grants/fetch-request/0.1/spec.md:223 (errors table: leg A without sitePeerDid is malformedRequest)")],
  source: sFR, requires: [FR],
  steps: [...setup, legA("ask-without-site", "K", "f", {}, [err("malformedRequest", "f", "K")])],
  terminal: "refused", reads: ["K"], completion: { thread: "f", assert: [{ at: "K", thread: "f", ceremony: "refused" }] },
});
const s180 = scenario(180, {
  doc: "48", census: "GFR-04", title: "no Management Client is named and two keys could be: the fetch is refused with managementClientNotConfigured (reason ambiguous, setWith management-client/set) and nothing is fetched",
  spec: [T("grants/fetch-request/0.1/spec.md:225 (no Management Client can be chosen: managementClientNotConfigured, retryable false, with details.reason and details.setWith)"), T("grants/fetch-request/0.1/spec.md:70 (the Management Client asking is a candidate, but more than one is, and none is named: details.reason is ambiguous)")],
  clarify: q77, source: sFR, requires: [FR, SECOND_GATE],
  steps: [step({ id: "connect", do: { connect: "all" } }), step({ id: "configure", do: { decide: { by: "P", action: "hcp.configure", args: { managementClient: false, contextSources: true } } } }),
    step({ id: "enrol-second", do: { decide: { by: "P", action: "hcp.admin", args: { did: "$C" } } } }), legA("ask", "K", "f", SITE, [MCP_ERR("managementClientNotConfigured", "K")])],
  terminal: "refused", reads: ["K"], completion: { thread: "f", assert: [{ at: "K", thread: "f", ceremony: "refused" }, pl("K", "f", ERR, "details.reason", { equals: "ambiguous" }), pl("K", "f", ERR, "details.setWith", { equals: `${MS}#request` }), pl("K", "f", ERR, "retryable", { equals: false })] },
});
const s181 = scenario(181, {
  doc: "48", census: "GFR-04", title: "the site hands over no request under the requestId the code carried: the fetch is refused with notFetched, retryable true",
  spec: [T("grants/fetch-request/0.1/spec.md:52 (notFetched: the provider could not obtain the request from the site)"), T("grants/fetch-request/0.1/spec.md:222 (errors table: notFetched, retryable true)")],
  clarify: q77, source: sFR, requires: [FR, SITE_GATE],
  steps: [...setup, legA("ask", "K", "f", SITE, [MCP_ERR("notFetched", "K")])],
  terminal: "refused", reads: ["K"], completion: { thread: "f", assert: [{ at: "K", thread: "f", ceremony: "refused" }, pl("K", "f", ERR, "retryable", { equals: true })] },
});
const offer = (args: Record<string, unknown> = {}): ScenarioStep => act("site-offers", sFR, "C", "site-offer", "g", args, []);
const fetched = (): ScenarioStep => legA("ask", "K", "f", SITE, [got(`${FR}#response`, "f", "K")]);
const s182 = scenario(182, {
  doc: "48", census: "GFR-03, GFR-06, GIS-01", title: "the site offers its request and the Management Client asks the provider to fetch it: the provider holds it as the site's own and answers with its thread only; once the person approves, the grant is pushed to the site, which acknowledges",
  spec: [T("grants/fetch-request/0.1/spec.md:117 (the provider answers leg A with the held request's threadId once it holds the request)"), T("grants/fetch-request/0.1/spec.md:215 (the Management Client MUST NOT receive the access token or the grant through this task)"),
    T("grants/fetch-request/0.1/spec.md:213 (the provider does not send the site a next step while the person decides; it sends the grant with hcp/grants/issued once the person approves)"), T("grants/issued/0.1/spec.md:202 (the provider MUST push the grant for a request it fetched)"), T("grants/issued/0.1/spec.md:203 (only to the client's notice VID and to no other VID)")],
  clarify: q77, source: sIS, requires: [FR, SITE_GATE],
  steps: [...setup, offer(), fetched(), approve("approve"), act("site-acknowledges", sIS, "C", "issued-ack", "i", {}, [got(ISS, "i", "C")])],
  terminal: "completed", reads: ["C"], completion: { thread: "i", assert: [{ at: "C", thread: "i", ceremony: "completed" }, { at: "K", thread: "f", ceremony: "completed" }, pl("K", "f", `${FR}#response`, "requestThreadId", { present: true }),
    pl("K", "f", `${FR}#response`, "accessToken", { absent: true }), pl("K", "f", `${FR}#response`, "grant", { absent: true }), { at: "C", agree: { a: { at: "C", thread: "i", type: ISS }, b: { at: "K", thread: "f", type: `${FR}#response` }, member: "response.threadId", memberB: "requestThreadId" } }, pl("C", "i", ISS, "response.payload.grant.client.id", { present: true }),
    { at: "C", received: { type: NEXT, count: 0, anyThread: true } }, { at: "K", received: { type: ISS, count: 0, anyThread: true } }] },
});
const s183 = scenario(183, {
  doc: "48", census: "GFR-03", title: "the same code is scanned twice: the site hands the request over once, and the second fetch is refused with notFetched, so the person is asked once",
  spec: [T("grants/fetch-request/0.1/spec.md:123 (the site hands a request over at most once under a requestId)"), T("grants/fetch-request/0.1/spec.md:233 (a new leg A document for the same sitePeerDid and requestId gets notFetched if the site has already handed the request over)")],
  clarify: q77, source: sFR, requires: [FR, SITE_GATE],
  steps: [...setup, offer(), fetched(), legA("ask-again", "K", "f2", SITE, [err("hcp/grants/fetch-request:notFetched", "f2", "K")])],
  terminal: "refused", reads: ["K"], completion: { thread: "f2", assert: [{ at: "K", thread: "f2", ceremony: "refused" }, { at: "K", received: { type: CREQ, count: 1, anyThread: true } }] },
});
const notHeld = (by: "C" | "K", args: Record<string, unknown>, rule: string, n: number, title: string): Scenario => scenario(n, {
  doc: "48", census: "GFR-05", title, spec: [T(`grants/fetch-request/0.1/spec.md:207-211 (${rule}; any failure is invalidRequest, and nothing is held)`), T("grants/fetch-request/0.1/spec.md:224 (errors table: the site's answer is not a request the provider can hold, invalidRequest, retryable false)")],
  clarify: q77, source: sFR, requires: [FR, SITE_GATE],
  steps: [...setup, act("site-offers", sFR, by, "site-offer", "g", args, []), legA("ask", "K", "f", SITE, [err("hcp/grants/fetch-request:invalidRequest", "f", "K")])],
  terminal: "refused", reads: ["K"], completion: { thread: "f", assert: [{ at: "K", thread: "f", ceremony: "refused" }, { at: "K", received: { type: CREQ, count: 0, anyThread: true } }, pl("K", "f", ERR, "retryable", { equals: false })] },
});
const s184 = notHeld("K", { site: "$C" }, "the fetched request's issuer must be sitePeerDid", 184, "the site's offer is a request that another party signed: refused with invalidRequest, nothing is held and the person is not asked");
const s185 = notHeld("C", { recipient: "$K" }, "the fetched request's recipient must be this provider", 185, "the site answers with a request addressed to another party: refused with invalidRequest, nothing is held and the person is not asked");
const s186 = notHeld("C", { tamper: true }, "the fetched request's proof must verify", 186, "the site answers with a request whose proof does not verify: refused with invalidRequest, nothing is held and the person is not asked");
const s187 = scenario(187, {
  doc: "48", census: "GIS-01", title: "the person declines a fetched request: nothing is pushed to the site, and the site's resubmission is refused with permissionDenied",
  spec: [T("grants/issued/0.1/spec.md:207 (nothing is pushed for a request that was declined; a client that resubmits gets permissionDenied)"), T("grants/fetch-request/0.1/spec.md:213 (a decline sends nothing)")],
  clarify: q77, source: sIS, requires: [FR, SITE_GATE],
  steps: [...setup, offer(), fetched(), approve("deny"), act("site-resubmits", sGR, "C", "grants-request", "g", {}, [err("permissionDenied", "g")], "g")],
  terminal: "refused", reads: ["C"], completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "refused" }, { at: "C", received: { type: ISS, count: 0, anyThread: true } }] },
});

export const onescanScenarios: Scenario[] = [s167, s168, s169, s170, s171, s172, s173, s174, s175, s176, s177, s178, s179, s180, s181, s182, s183, s184, s185, s186, s187, s188];

/** The whole group BH-HCP: tranches 1 to 6 and tranche 7 (docs/48, the four families a single scan reaches). */
export const bhFileAll: ScenarioFile = {
  ...bhFileT6,
  ceremony: { ...bhFileT6.ceremony, name: `${bhFileT6.ceremony.name}, and the families a single scan reaches`,
    choreography: `${bhFileT6.ceremony.choreography} Tranche 7 (docs/48-hcp-behavioural-onescan.md): the onward-sharing report (a share the grant allowed, a share it did not, the token) of hcp/shares/report, the removal notice of a Management Client key, and the fetch-request and grant-issued pair (one scan).` },
  scenarios: [...bhFileT6.scenarios, ...onescanScenarios],
};
void ERR; 
