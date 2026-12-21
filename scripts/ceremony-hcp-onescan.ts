// SPDX-License-Identifier: Apache-2.0
// Authoring source of the behavioural HCP group BH-HCP, tranche 7 (docs/48): the four families a single scan reaches, BH-HCP-167 onward. A sibling of the six earlier ceremony-hcp-*.ts files;
// their helpers build the scenario, this file's scenarios continue the numbering, and scripts/generate-bh-hcp.ts writes all seven into vectors/bh-hcp/bh-hcp.json. A scenario result is a
// scenario outcome, never a conformance count.
import type { Check, Scenario, ScenarioFile, ScenarioStep } from "../src/ceremony/scenario.ts";
import { hcpSource } from "../src/hcp/source.ts";
import { approve, createEntry, queryEntries, revoke, setup } from "./ceremony-hcp.ts";
import { ERR, PENDING, T, act, err, got, scenario, step } from "./ceremony-hcp-behavioural.ts";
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

export const onescanScenarios: Scenario[] = [s167, s168, s169, s170, s171, s172, s173];

/** The whole group BH-HCP: tranches 1 to 6 and tranche 7 (docs/48, the four families a single scan reaches). */
export const bhFileAll: ScenarioFile = {
  ...bhFileT6,
  ceremony: { ...bhFileT6.ceremony, name: `${bhFileT6.ceremony.name}, and the families a single scan reaches`,
    choreography: `${bhFileT6.ceremony.choreography} Tranche 7 (docs/48-hcp-behavioural-onescan.md): the onward-sharing report (a share the grant allowed, a share it did not, the token) of hcp/shares/report.` },
  scenarios: [...bhFileT6.scenarios, ...onescanScenarios],
};
void ERR;
