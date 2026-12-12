// SPDX-License-Identifier: Apache-2.0
// Group RX-HCP (vectors/hcp-emit/rx-hcp.json): the reaction class for an HCP Management Client (docs/41 section 4). The harness drives the implementation's
// own client code against a scripted provider through the `react` trigger (capability `react.vta`) and asserts what the code did with the answer: the
// outcome it reports and which task types it sent. The provider's answers are the vector's; the implementation's code is the only thing measured.
//
// What the specifications say about a consumer's reaction is little. The provider's side is written (the Errors tables of the HCP task versions; SPEC.md 8.3
// and 8.4), a Management Client's reading of an answer mostly is not. A vector therefore says which part of its assertion is specification text and which is a
// product choice: a reaction the text does not require is a CLARIFY (class spec-silent), never a FAIL, and its `spec` list carries a line that starts
// "Not spec text". The vectors that rest on specification text have no clarify.
import type { Vector, VectorFile } from "../vectors/types.ts";
import { hcpSource } from "./source.ts";

type Js = Record<string, unknown>;
type Script = Js;

const SPEC84 = "SPEC.md 8.4 (a party that receives an error response MUST NOT retry the original document when retryable is false; an identical resend is the only retry)";
const SPEC83 = "SPEC.md 8.3 (standard error codes: malformedRequest, unsupportedVersion and permissionDenied default to retryable false)";
const REVOKE = "specs/hcp/grants/revoke/0.1/spec.md";
const GET3 = "specs/hcp/entries/get/0.3/spec.md";
const REV3 = "specs/hcp/entries/revise/0.3/spec.md";
const NOT = (what: string): string => `Not spec text: ${what}`;

interface Row {
  title: string;
  /** the task whose specification the vector cites (slug, version) */
  task: [string, string];
  spec: string[];
  /** set when the asserted reaction is a product choice the text does not require */
  clarify?: string;
  react: { scenario: string; args?: Js; script?: Script };
  pointer: Js;
}

const refuse = (suffix: string, code: string): Script => ({ answers: { [suffix]: { refuse: code } } });
const answer = (suffix: string, result: unknown): Script => ({ answers: { [suffix]: { result } } });
const unreachable = (suffix: string): Script => ({ answers: { [suffix]: { unreachable: true } } });
const RV = "hcp/grants/revoke/0.1";
const G3 = "hcp/entries/get/0.3";
const R3 = "hcp/entries/revise/0.3";

const SILENT_ANSWER = "no specification text says how a Management Client reads a missing answer or a refusal; the Errors tables fix only what a provider sends. The reaction is the product's choice, recorded as observed, not as a rule";

export const ROWS: Row[] = [
  {
    title: "a revoke the provider answers is reported as revoked, and the task is sent once",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:151-168 (the response to a revocation is the empty response: the grant is revoked)`, SPEC84],
    react: { scenario: "revoke", script: answer(RV, {}) },
    pointer: { "/outcome/ok": true, "/sent": [RV] },
  },
  {
    title: "a revoke the provider refuses with permissionDenied is not reported as revoked, and the same document is not sent again",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:177 (not authorized, and an unknown grantId, is permissionDenied)`, `${REVOKE}:185 (a revocation of an unknown grantId is refused with permissionDenied)`, SPEC83, SPEC84],
    react: { scenario: "revoke", script: refuse(RV, "permissionDenied") },
    pointer: { "/outcome/ok": false, "/outcome/refused": "permissionDenied", "/sent": [RV] },
  },
  {
    title: "a revoke the provider refuses with malformedRequest is not reported as revoked, and the same document is not sent again",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:175 (an invalid request is malformedRequest)`, SPEC83, SPEC84],
    react: { scenario: "revoke", script: refuse(RV, "malformedRequest") },
    pointer: { "/outcome/ok": false, "/outcome/refused": "malformedRequest", "/sent": [RV] },
  },
  {
    title: "a revoke that gets no answer at all is not reported as revoked",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:151-168 (only the response means the grant is revoked)`, NOT("what a Management Client does when the provider is unreachable is the product's choice")],
    clarify: SILENT_ANSWER,
    react: { scenario: "revoke", script: unreachable(RV) },
    pointer: { "/outcome/ok": false, "/outcome/unreachable": true },
  },
  {
    title: "a call keeps a refusal's code, an unreachable provider and a provider that took the task and gave no answer apart: refusal",
    task: ["hcp/grants/list", "0.1"],
    spec: ["specs/hcp/grants/list/0.1/spec.md:244 (not authorized is permissionDenied)", NOT("how the three ways a task can fail are told apart in the product is its choice")],
    clarify: SILENT_ANSWER,
    react: { scenario: "call", args: { type: "hcp/grants/list/0.1", payload: {} }, script: refuse("hcp/grants/list/0.1", "permissionDenied") },
    pointer: { "/outcome/ok": false, "/outcome/refused": "permissionDenied" },
  },
  {
    title: "a call keeps a refusal's code, an unreachable provider and a provider that took the task and gave no answer apart: unreachable",
    task: ["hcp/grants/list", "0.1"],
    spec: ["specs/hcp/grants/list/0.1/spec.md:244 (the provider's errors are error responses; a missing answer is not one)", NOT("how the three ways a task can fail are told apart in the product is its choice")],
    clarify: SILENT_ANSWER,
    react: { scenario: "call", args: { type: "hcp/grants/list/0.1", payload: {} }, script: unreachable("hcp/grants/list/0.1") },
    pointer: { "/outcome/ok": false, "/outcome/unreachable": true },
  },
  {
    title: "a call keeps a refusal's code, an unreachable provider and a provider that took the task and gave no answer apart: no answer",
    task: ["hcp/grants/list", "0.1"],
    spec: ["specs/hcp/grants/list/0.1/spec.md:244 (the provider's errors are error responses; a missing answer is not one)", NOT("how the three ways a task can fail are told apart in the product is its choice")],
    clarify: SILENT_ANSWER,
    react: { scenario: "call", args: { type: "hcp/grants/list/0.1", payload: {} }, script: { answers: { "hcp/grants/list/0.1": { noAnswer: true } } } },
    pointer: { "/outcome/ok": false, "/outcome/unreachable": true, "/outcome/noAnswer": true },
  },
  {
    title: "reconcile, a grant never seen issued: a permissionDenied on the revoke is read as no such grant, and the record is dropped",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:185 (a revocation of an unknown grantId is refused with permissionDenied)`, `${REVOKE}:200 (a grantId the provider does not know, or one the caller is not entitled to see, gets the same permissionDenied with the same fixed message)`, NOT("treating that refusal as 'nothing to revoke' is the product's reconcile rule: the text makes the two causes indistinguishable and does not say which to assume")],
    clarify: "the text fixes the provider's refusal (one permissionDenied, one message, whether the grant is unknown or not the caller's) and says nothing of how a client that must tidy up its own records reads it; keyring reads it as 'no such grant' only for a grantId never seen issued",
    react: { scenario: "reconcile", args: { seenIssued: false, approval: "denied" }, script: refuse(RV, "permissionDenied") },
    pointer: { "/outcome/outcome": "absent", "/outcome/recordRemoved": true, "/sent": [RV] },
  },
  {
    title: "reconcile, a grant seen issued: a permissionDenied on the revoke keeps the record",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:177 (not authorized, which includes a caller that is not the Management Client, is permissionDenied)`, NOT("keeping the record, because the grant may be live and the refusal may mean the client is no longer recognised, is the product's reconcile rule")],
    clarify: "the text does not say what a client does with a refusal for a grant it knows exists; keeping the record (the grant may be live) is the cautious reading and is the product's choice",
    react: { scenario: "reconcile", args: { seenIssued: true, approval: "denied" }, script: refuse(RV, "permissionDenied") },
    pointer: { "/outcome/outcome": "kept", "/outcome/refused": "permissionDenied", "/outcome/recordRemoved": false, "/sent": [RV] },
  },
  {
    title: "reconcile: a revoke the provider answers removes the record as revoked",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:151-168 (the response means the grant is revoked)`, SPEC84],
    react: { scenario: "reconcile", args: { seenIssued: true, approval: "denied" }, script: answer(RV, {}) },
    pointer: { "/outcome/outcome": "revoked", "/outcome/recordRemoved": true, "/sent": [RV] },
  },
  {
    title: "reconcile: a revoke with no answer keeps the record for the next reconcile",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:151-168 (only the response means the grant is revoked)`, NOT("keeping the record when the provider cannot be reached is the product's choice")],
    clarify: SILENT_ANSWER,
    react: { scenario: "reconcile", args: { seenIssued: true, approval: "denied" }, script: unreachable(RV) },
    pointer: { "/outcome/outcome": "kept", "/outcome/unreachable": true, "/outcome/recordRemoved": false },
  },
  {
    title: "reconcile: a revoke refused with malformedRequest keeps the record and is not sent again",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:175 (an invalid request is malformedRequest)`, SPEC83, SPEC84, NOT("keeping the record is the product's choice; not resending the same document is SPEC.md 8.4")],
    clarify: "the record is kept after a refusal that is not 'no such grant'; the text requires only that the refused document is not resent (checked by `sent`), and says nothing of the record",
    react: { scenario: "reconcile", args: { seenIssued: false, approval: "denied" }, script: refuse(RV, "malformedRequest") },
    pointer: { "/outcome/outcome": "kept", "/outcome/refused": "malformedRequest", "/outcome/recordRemoved": false, "/sent": [RV] },
  },
  {
    title: "entries/get: a permissionDenied is reported as not available, never as gone",
    task: ["hcp/entries/get", "0.3"],
    spec: [`${GET3}:313 (an entry that does not exist, is outside the caller's scope or is not active is one permissionDenied with one fixed message: the provider cannot say which)`, NOT("how a Management Client words that is the product's choice; the text says only that the answer cannot tell the causes apart")],
    clarify: "the text fixes the provider's one message and says nothing of the client's reading; 'not available' (no claim about why) is consistent with it, 'gone' would claim more than the answer says",
    react: { scenario: "mgmt", args: { method: "get" }, script: refuse(G3, "permissionDenied") },
    pointer: { "/outcome/ok": false, "/outcome/kind": "notAvailable", "/sent": [G3] },
  },
  {
    title: "entries/revise: hcp:versionConflict is reported as a version conflict and the revision is not sent again",
    task: ["hcp/entries/revise", "0.3"],
    spec: [`${REV3}:389 (expectedVersion is not the current version: hcp:versionConflict, retryable false, nothing changed)`, SPEC84, NOT("the name the product gives the outcome is its own; not resending is the text")],
    clarify: "the text requires the refused revision not to be resent (checked by `sent`); the distinct outcome the product reports (so the caller can re-read and try again, which the text allows as a new document) is its choice",
    react: { scenario: "mgmt", args: { method: "revise" }, script: refuse(R3, "hcp:versionConflict") },
    pointer: { "/outcome/ok": false, "/outcome/kind": "versionConflict", "/sent": [R3] },
  },
  {
    title: "entries/revise: malformedRequest is reported as an error with its code and the revision is not sent again",
    task: ["hcp/entries/revise", "0.3"],
    spec: [`${REV3}:385 (an invalid request is malformedRequest)`, SPEC83, SPEC84],
    react: { scenario: "mgmt", args: { method: "revise" }, script: refuse(R3, "malformedRequest") },
    pointer: { "/outcome/ok": false, "/outcome/kind": "error", "/outcome/code": "malformedRequest", "/sent": [R3] },
  },
  {
    title: "discovery lists entries/get 0.3: it is the version sent",
    task: ["hcp/entries/get", "0.3"],
    spec: [`${GET3} (:74 and :329: a Management Client's request, which carries no token, may omit purpose)`, "SPEC.md 10 (discovery states which task versions a party serves)", NOT("preferring the newest listed version is the product's ladder; the text does not rank versions a provider serves side by side")],
    clarify: "the text says what discovery states and does not say which of several listed versions a client asks for; asking the newest is the product's ladder",
    react: { scenario: "mgmt", args: { method: "get" }, script: { discovery: "newest", otherwise: { refuse: "permissionDenied" } } },
    pointer: { "/sent": [G3] },
  },
  {
    title: "discovery lists only entries/get 0.2: it is the version sent, and nothing the provider did not list",
    task: ["hcp/entries/get", "0.2"],
    spec: ["specs/hcp/entries/get/0.2/spec.md (the 0.2 request)", "SPEC.md 10 (discovery states which task versions a party serves)", NOT("restricting what a client sends to what discovery lists is the product's gate; the text does not require it")],
    clarify: "the text says what discovery states and does not require a client to send only what is listed; the product does (it falls back down its ladder to the version the provider lists)",
    react: { scenario: "mgmt", args: { method: "get" }, script: { discovery: "older", otherwise: { refuse: "permissionDenied" } } },
    pointer: { "/sent": ["hcp/entries/get/0.2"] },
  },
  {
    title: "discovery lists no grants/list: the task is reported as unsupported and is never sent",
    task: ["hcp/grants/list", "0.1"],
    spec: [`specs/hcp/grants/list/0.1/spec.md:250 (a version the provider does not serve is unsupportedVersion)`, "SPEC.md 10 (discovery states which task versions a party serves)", NOT("not sending a task the provider did not list is the product's gate; the text lets a client try and read unsupportedVersion")],
    clarify: "the text lets a client send and read unsupportedVersion; sending nothing when discovery does not list the task is the product's gate",
    react: { scenario: "mgmt", args: { method: "listGrants" }, script: { discovery: "none" } },
    pointer: { "/outcome/ok": false, "/outcome/kind": "unsupported", "/sent": [] },
  },
  {
    title: "discovery cannot be read: the task is reported as unsupported and is never sent",
    task: ["hcp/grants/list", "0.1"],
    spec: [`specs/hcp/grants/list/0.1/spec.md:250 (a version the provider does not serve is unsupportedVersion)`, NOT("treating an unreadable discovery answer as 'not listed' is the product's choice")],
    clarify: "the text does not say what a client does when discovery cannot be read; the product treats it as 'not listed' and sends nothing",
    react: { scenario: "mgmt", args: { method: "listGrants" }, script: { discovery: "unreadable" } },
    pointer: { "/outcome/ok": false, "/outcome/kind": "unsupported", "/sent": [] },
  },
];

export function buildHcpReact(): { file: VectorFile; count: number } {
  const vectors: Vector[] = ROWS.map((r, i) => {
    const source = hcpSource(r.task[0], r.task[1]);
    return {
      id: `RX-HCP-${String(i + 1).padStart(3, "0")}`,
      title: r.title,
      tier: 1,
      spec: r.spec,
      clarify: r.clarify ?? null,
      requires: ["optional:react.vta"],
      source,
      steps: [{ trigger: { action: "react", args: { scenario: r.react.scenario, ...(r.react.args === undefined ? {} : { args: r.react.args }), ...(r.react.script === undefined ? {} : { script: r.react.script }) } }, expect: { disposition: "reacted", pointer: r.pointer } }],
    } as Vector;
  });
  return { file: { format: "tt-conformance-vectors/0.1", group: "RX-HCP", family: "react", clock: { start: "2026-11-12T10:00:00Z" }, vectors }, count: vectors.length };
}
