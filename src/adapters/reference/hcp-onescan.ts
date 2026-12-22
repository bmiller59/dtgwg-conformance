// SPDX-License-Identifier: Apache-2.0
// The reference model of the onward-sharing report (hcp/shares/report 0.1, docs/48): the Context Client tells the provider which entries it drew on, whom it told, for which
// purpose and when; the provider checks the share against the grant, records a `context.shared` event either way (before any refusal) and answers the empty object when the share was
// allowed, permissionDenied when it was not. Independence: nothing here imports src/adapters/vti-hcp or any VTI adapter; every rule is written from the specification text:
//   SHR = vectors/imported/hcp/specs/hcp/shares/report/0.1/spec.md   (a heading name stands for the section of that spec.md)
// Where the specification says "pending HCP confirmation" the rule is the reading the specification takes; it is cited with its question number.
// Not modelled: a provider-set `notTo` (a standing rule that denies a recipient, HCP 6.1.5, 6.3: the engine reads it where a grant carries one, but the oracle sets none), and eligibility of an entry under the person's standing rules (HCP 7.4: the model treats an entry as eligible when the provider disclosed it to this grant, by its grant-scoped ref).
type Doc = Record<string, any>;

/** Deliberate defects of the share-report engine, each breaking one rule of the specification; a scenario or a model probe must end red for each. */
export const HCP_SHARE_MUTANTS = {
  shareNotRecordedWhenRefused: "records no context.shared event for a share the grant did not allow, and refuses (SHR Authorization: a share the grant did not allow is still recorded, with permitted false, before the refusal; HCP 5.2.8)",
  shareRefusedRecordedPermitted: "records a share the grant did not allow with permitted true (SHR Authorization: the event records permitted: false)",
  shareNotRecordedWhenAllowed: "answers an allowed share with the empty response but records no context.shared event (SHR Side effects: the provider appends a context.shared event for every report)",
  shareRefusedAnswersOk: "answers a share the grant did not allow with the empty response instead of permissionDenied (SHR Authorization and Errors: the task fails with permissionDenied)",
  shareNeedsNoOnwardSharing: "allows a share under a grant whose authorization detail carries no onwardSharing (SHR Authorization: a share is allowed only where the detail covering the entries carries onwardSharing)",
  shareDomainNotChecked: "ignores the detail's domains and notTo when it decides whether the share was allowed (SHR Authorization: the recipient's domain is within domains, where present, and not in notTo)",
  sharePurposeNotChecked: "allows a share for a purpose that is not one of the detail's purposes (SHR Authorization: purpose is one of the detail's purposes)",
  shareUnknownRefAllowed: "allows a share that names an entry ref the provider never disclosed under the grant (SHR Authorization: every entry was eligible; the report is not taken as proof)",
  shareEventNamesRef: "records the entries in the context.shared event by the grant-scoped ref the client sent instead of the entry's id (SHR Retention: the event names the entries by their id)",
  shareReportedBy: "records the share with the Management Client as initiator instead of the client that reported it (SHR Retention: the person's record shows which client reported which share)",
} as const;
export type HcpShareMutant = keyof typeof HCP_SHARE_MUTANTS;
export const HCP_SHARE_MUTANT_IDS = Object.keys(HCP_SHARE_MUTANTS) as HcpShareMutant[];
/** The task versions this engine serves. */
export const HCP_SHARE_SERVED: Readonly<Record<string, readonly string[]>> = { "hcp/shares/report": ["0.1"] };

export interface ShareGrant { grantId: string; client: string; access: Doc[] }
export interface ShareHost {
  has(mutant: string): boolean;
  uri(slug: string, version: string): string;
  answer(req: Doc, type: string, payload: unknown): Doc;
  denied(req: Doc, reason: string): Doc;
  malformed(req: Doc): Doc;
  payloadOk(req: Doc, uri: string): boolean;
  /** The grant the token evidences (bound to the issuer), or the refusal (hcp:invalidToken, permissionDenied). */
  tokenCheck(req: Doc, token: unknown): ShareGrant | Doc;
  /** The entries the provider disclosed under the grant: grant-scoped ref -> the entry's stable id. */
  disclosedRefs(grantId: string): ReadonlyMap<string, string>;
  audit(e: { type: string; initiator: { role: "context-client" | "management-client"; id: string }; client: string; grantId: string; categories?: string[]; purpose?: string; data?: Doc }): void;
}

export class HcpShareEngine {
  private readonly h: ShareHost;
  constructor(host: ShareHost) { this.h = host; }
  private m(id: HcpShareMutant): boolean { return this.h.has(id); }

  report(req: Doc): Doc {
    const uri = this.h.uri("hcp/shares/report", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const g = this.h.tokenCheck(req, req.payload.accessToken);
    if (!("grantId" in g)) return g;
    const p = req.payload, disclosed = this.h.disclosedRefs(g.grantId);
    // SHR Authorization: a share is allowed only where the detail covering the entries carries onwardSharing, every entry was eligible, purpose is one of the detail's purposes, and the
    // recipient's domain is within the detail's domains, where present, and not in its notTo (HCP 5.2.8, 6.1.5); the provider checks it against its own state, not the client's say-so
    const domain = String(p.recipient.domain).toLowerCase();
    const inList = (list: unknown): boolean => Array.isArray(list) && list.some((d) => String(d).toLowerCase() === domain);
    const allowedBy = (d: Doc): boolean => {
      const o = d.onwardSharing;
      if ((o === undefined || o === null || o === false) && !this.m("shareNeedsNoOnwardSharing")) return false;
      const rules: Doc = typeof o === "object" && o !== null ? o : {};
      if (!this.m("shareDomainNotChecked") && Array.isArray(rules.domains) && !inList(rules.domains)) return false;
      if (!this.m("shareDomainNotChecked") && inList(rules.notTo)) return false;
      if (!this.m("sharePurposeNotChecked") && !(Array.isArray(d.purposes) && d.purposes.some((x: Doc) => x.code === p.purpose))) return false;
      return true;
    };
    const eligible = (p.refs as string[]).every((r) => disclosed.has(r)) || this.m("shareUnknownRefAllowed");
    const permitted = eligible && g.access.some(allowedBy);
    // SHR Authorization para 2 and Retention: the event is appended either way, BEFORE the refusal, naming the entries by their id (never the ref a client received)
    const ids = (p.refs as string[]).map((r) => (this.m("shareEventNamesRef") ? r : disclosed.get(r) ?? r));
    const record = (ok: boolean): void => this.h.audit({
      type: "context.shared", initiator: { role: this.m("shareReportedBy") ? "management-client" : "context-client", id: this.m("shareReportedBy") ? "management-client" : g.client }, client: g.client, grantId: g.grantId, purpose: p.purpose,
      data: { recipient: p.recipient, entries: ids, sharedAt: p.sharedAt, permitted: ok },
    });
    if (permitted || this.m("shareRefusedAnswersOk")) {
      if (!(permitted ? this.m("shareNotRecordedWhenAllowed") : this.m("shareNotRecordedWhenRefused"))) record(permitted || this.m("shareRefusedRecordedPermitted"));
      return this.h.answer(req, `${uri}#response`, {});
    }
    if (!this.m("shareNotRecordedWhenRefused")) record(this.m("shareRefusedRecordedPermitted"));
    return this.h.denied(req, "the grant did not allow the share");
  }
}

/** Deliberate defects of the fetch-request and grant-issued rules (hcp/grants/fetch-request 0.1, hcp/grants/issued 0.1, docs/48); a model probe in test/hcp-fetch.test.ts and a BH-HCP scenario each. */
export const HCP_FETCH_MUTANTS = {
  fetchAnyone: "takes a leg A fetch-request from a Context Client (GFR Authorization, Errors: leg A from an issuer that is not the Management Client in effect is permissionDenied; a Context Client never fetches a request)",
  fetchSitePeerDidOptional: "takes a leg A fetch-request that names no sitePeerDid and fetches from the one site it knows (GFR Request, Errors: leg A without sitePeerDid is malformedRequest)",
  fetchLegBCarriesSitePeerDid: "puts sitePeerDid in the leg B request it sends the site (GFR Request: in leg B the site is the recipient, so the payload does not name it again; requestId only)",
  fetchHandedOverTwice: "has the site hand a request over a second time under the same requestId and holds it again (GFR Authorization leg B, Repeated requests: the site hands over at most once; a second scan gets notFetched)",
  fetchIssuerNotChecked: "holds a fetched request whose issuer is not sitePeerDid (GFR Holding the fetched request item 3: the issuer must be sitePeerDid, else invalidRequest, nothing held)",
  fetchRecipientNotChecked: "holds a fetched request addressed to another provider (GFR Holding the fetched request item 2: the recipient must be this provider, else invalidRequest)",
  fetchProofNotChecked: "holds a fetched request whose proof does not verify (GFR Holding the fetched request item 2: its proof must verify, else invalidRequest)",
  fetchResponseCarriesGrant: "answers leg A with the grant response members as well as the thread (GFR Holding the fetched request: the Management Client MUST NOT receive the access token or the grant through this task)",
  fetchNextStepToSite: "sends the site a next step while the person decides (GFR Holding the fetched request: the provider does not send the site a next step; the site waits for the push)",
  fetchNotFetchedNotRetryable: "answers a request the site did not hand over with notFetched but retryable false (GFR Errors, the code's meaning: the provider could not obtain the request, retryable true)",
  fetchAmbiguousHeld: "holds the fetched request when several candidates exist and none is named (GFR Errors: managementClientNotConfigured, details.reason ambiguous, details.setWith; nothing is fetched)",
  issuedNotPushed: "never pushes the grant of a fetched request once the person approved (GIS Delivery 1: the provider MUST send the push for a request it fetched)",
  issuedToManagementClient: "pushes the grant of a fetched request to the Management Client instead of the site (GIS Delivery 2: only to the client's notice VID, to no other VID; GFR: the token goes only to the site)",
  issuedSecondGrant: "issues a second grant when the push is made (GIS Delivery 5: neither a retry nor a resubmission issues a second grant)",
  issuedOnDecline: "pushes a response to the site when the person declined (GIS Delivery 6: nothing is pushed for a request that was declined)",
} as const;
export type HcpFetchMutant = keyof typeof HCP_FETCH_MUTANTS;
export const HCP_FETCH_MUTANT_IDS = Object.keys(HCP_FETCH_MUTANTS) as HcpFetchMutant[];
export const HCP_FETCH_SERVED: Readonly<Record<string, readonly string[]>> = { "hcp/grants/fetch-request": ["0.1"] };
