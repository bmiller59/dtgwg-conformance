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
