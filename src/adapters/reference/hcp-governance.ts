// SPDX-License-Identifier: Apache-2.0
// The governance tasks of the reference HCP provider (docs/45), composed by hcp-provider.ts: hcp/directives/{set,list,remove}, hcp/rules/{set,list,remove}, hcp/context-sources/{get,set},
// hcp/management-client/{get,set} and hcp/delegations/{list,end}, all 0.1. A sibling of hcp-provider.ts, hcp-entries.ts and hcp-audit.ts only to keep those files readable: like them it
// imports nothing from src/adapters/vti-hcp and nothing of VTI. Every rule is written from the specification text and cited by file and line in the comment of the code that applies it:
//   DIS = vectors/imported/hcp/specs/hcp/directives/set/0.1/spec.md   DIL = .../directives/list/0.1   DIR = .../directives/remove/0.1
//   RUS = .../rules/set/0.1   RUL = .../rules/list/0.1   RUR = .../rules/remove/0.1
//   CSS = .../context-sources/set/0.1   CSG = .../context-sources/get/0.1   MCS = .../management-client/set/0.1   MCG = .../management-client/get/0.1
//   DLL = .../delegations/list/0.1   DLE = .../delegations/end/0.1
// A heading name stands for the section of that spec.md. Where the specification says "pending HCP confirmation" the rule is the reading the specification takes; it is cited with its question
// number. Not modelled: the delegate as a caller (no actor in the suite acts for a delegate), the Management Client's access token (only a Context Client's grant token exists here), the
// provider exclusions (always empty), the acceptance policy for categories, the removal delay's effect over time, the compromise mark, a second administrator.
type Doc = Record<string, any>;
const isObj = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);
const iso = (ms: number): string => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");
const uuid = (): string => { const h = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join(""); return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (isObj(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

/** Deliberate defects of the governance tasks, each breaking one rule (a model probe in test/hcp-governance.test.ts and a BH-HCP scenario each; docs/45). */
export const HCP_GOV_MUTANTS = {
  // ---- who may call (DIS, DIL, DIR, RUS, RUL, RUR Authorization: a Management Client acting for the Context Subject; a Context Client's grant never authorizes) ----
  directiveSetAnyone: "answers directives/set to a sender that is not the enrolled Management Client and presents no token (DIS Authorization, question 56: any other issuer is permissionDenied)",
  directiveListAnyone: "answers directives/list to a sender that is not the enrolled Management Client and presents no token (DIL Authorization, question 56)",
  directiveRemoveAnyone: "removes a directive for a sender that is not the enrolled Management Client and presents no token (DIR Authorization, question 56)",
  ruleSetAnyone: "answers rules/set to a sender that is not the enrolled Management Client and presents no token (RUS Authorization, question 56)",
  ruleListAnyone: "answers rules/list to a sender that is not the enrolled Management Client and presents no token (RUL Authorization, question 56)",
  ruleRemoveAnyone: "removes a rule for a sender that is not the enrolled Management Client and presents no token (RUR Authorization, question 56)",
  governanceTokenAuthorizes: "lets a Context Client's grant token authorize directives/set and rules/set (DIS and RUS Authorization: a grant held by a Context Client never authorizes it, whatever its scopes; HCP 6.1.9)",
  // ---- what a directive and a rule hold (DIS and RUS Response, Rules carried from HCP) ----
  directiveNotStored: "answers directives/set but holds no directive, so the list stays empty (DIS Rules carried from HCP, Delivery: the provider stores it; DIL Response)",
  directiveSetByWrong: "records a directive's setBy as something other than context-subject for a Management Client acting for the person (DIS Authorization: the provider records who set the directive in setBy)",
  directiveRemoveKeeps: "answers directives/remove but keeps the directive (DIR Rules carried from HCP, Effect: from the moment it is removed the provider no longer holds it)",
  directiveRemoveUnknownOk: "answers the removal of an unknown or already-removed directive with the empty response instead of permissionDenied (DIR Repeated requests, question 27)",
  ruleNotStored: "answers rules/set but holds no rule, so the list stays empty (RUS Response; RUL Response)",
  ruleEffectNotDeny: "records a standing rule's effect as something other than deny (RUS Rules carried from HCP, A standing rule only denies)",
  ruleRemoveKeeps: "answers rules/remove but keeps the rule (RUR Rules carried from HCP: the provider no longer holds a removed rule)",
  ruleRemoveUnknownOk: "answers the removal of an unknown or already-removed rule with the empty response instead of permissionDenied (RUR Repeated requests, question 27)",
  ruleNeitherAccepted: "accepts a rule that names neither operators nor requires (RUS Request: HCP 9.4.14 requires operators, requires, or both; a request with neither is malformedRequest)",
  // ---- delivery of a directive (DIS Rules carried from HCP, Delivery; DIR Effect; DIL Response) ----
  directiveNotDelivered: "leaves a directive that applies out of the directives of a query result (DIS Rules carried from HCP, Delivery: every query result carries each directive that applies)",
  directiveRemovedStillDelivered: "keeps delivering a directive after it was removed (DIR Rules carried from HCP, Effect: a removed directive is no longer delivered)",
  directiveCategoryIgnored: "delivers a directive whose categories name none of the categories of the entries disclosed (DIS Rules carried from HCP, Delivery: categories include a category of an entry disclosed, or are absent)",
  directiveNotInReadOwn: "leaves the directives that apply out of a client's read of its own grant (DIS Rules carried from HCP, Delivery: a client reading its own grant receives the directives that apply; HCP 5.2.6)",
  // ---- the audit events (DIS, DIR, RUS, RUR Rules carried from HCP, Audit) ----
  auditSkipsDirectiveSet: "appends no directive.set event when a directive is set (DIS Rules carried from HCP, Audit)",
  auditSkipsDirectiveRemoved: "appends no directive.removed event when a directive is removed (DIR Rules carried from HCP, Audit)",
  auditSkipsRuleSet: "appends no rule.set event when a rule is set (RUS Rules carried from HCP, Audit)",
  auditSkipsRuleRemoved: "appends no rule.removed event when a rule is removed (RUR Rules carried from HCP, Audit)",
  // ---- the events of the entries/* governance tasks that tranche 3 left (read back through audit/read) ----
  auditSkipsConfirmed: "appends no context.confirmed event when the person confirms an entry (entries/confirm 0.1 Side effects, line 54: the provider appends a context.confirmed audit event)",
  auditSkipsHardDeleted: "appends no context.hardDeleted event when an entry is hard-deleted (entries/hard-delete 0.1 Side effects, line 52)",
  auditSkipsRestricted: "appends no context.restricted event when an entry's purposes are restricted (entries/restrict-purposes 0.1 Side effects, line 53)",
  auditSkipsRecategorized: "appends no context.recategorized event when an entry's categories are set (entries/set-categories 0.1 Side effects, line 110)",
  // ---- context sources (CSG, CSS) ----
  csGetAnyone: "answers context-sources/get to a sender that is neither the Management Client in effect nor an administrator (CSG Authorization: any other caller, a Context Client included, is permissionDenied)",
  csSetAnyone: "changes the setting for a sender that is not the Management Client in effect (CSS Authorization: any other issuer, an administrator that is not the Management Client included, is permissionDenied)",
  csTooManyAccepted: "accepts more sources than it allows (CSS Checks 1 and Errors: tooManySources with details.maxSources)",
  csUnknownContextAccepted: "accepts a source naming a context the provider does not hold for the person (CSS Checks 2: unknownContext with details.contextId)",
  csDuplicatePrefixAccepted: "accepts a prefix map that names a prefix twice (CSS Checks 3: invalidMap, reason duplicatePrefix)",
  csFallbackExcludedAccepted: "accepts a source that excludes the fallback key prefix hcp/ (CSS Checks 3 and The provider exclusions and the fallback prefix: invalidMap, reason fallbackExcluded; the person's mistake is refused)",
  csSameSettingChanged: "answers a request that names the setting already in effect with changed true (CSS Changing the setting, rule 1: same setting, changed false)",
  csPreviousOmitted: "leaves the context that left the setting out of previous (CSS Changing the setting, rule 2 and Response: previous names the contexts that left)",
  csClearKeepsEntries: "keeps answering queries with the entries of a context that left the setting (CSS Changing the setting, rule 2: queries no longer return them)",
  csClearDeletes: "deletes the entries of a context that left the setting, so moving back does not restore them (CSS Changing the setting, rules 2 and 3: the provider MUST NOT delete anything; moving back restores)",
  csClearedCreateAllowed: "stores an entry although the setting is empty and there is nowhere to put it (CSS Changing the setting, rule 6: entries/create is refused with permissionDenied)",
  // ---- the Management Client (MCG, MCS) ----
  mcGetAnyone: "answers management-client/get to a sender that is not an administrator (MCG Authorization: any other VID is permissionDenied)",
  mcSetAnyone: "changes the Management Client for a sender that is not an administrator unrestricted in scope (MCS Authorization: a Context Client and any other VID are permissionDenied)",
  mcSetIgnoresConfig: "changes the Management Client although the provider's configuration names it (MCS Errors: fixedByProvider, details.current; MCG Response: config wins over any value set)",
  mcGetSourceWrong: "reports the source of a Management Client its configuration names as store (MCG Response, source: config is where the provider's own configuration names it)",
  mcMixedMembersAccepted: "accepts replace given with an action other than set (MCS Request and Errors: a member given with an action it does not belong to is malformedRequest)",
  mcNotEligibleAccepted: "makes a VID that is not an administrator unrestricted in scope the Management Client (MCS Errors: notEligible; Definitions, Candidate)",
  mcSameValueChanged: "answers a set that leaves the list as it is with changed true (MCS Repeated requests: changed false)",
  mcLastKeyRemoved: "removes the last key from the list (MCS Errors: lastKey, a remove that would leave the list empty)",
  mcPrimaryNotListedAccepted: "makes a key that is not on the list the primary (MCS Errors: notListed)",
  mcCancelNothingAccepted: "answers a cancelRemoval with nothing pending as a success (MCS Errors and Repeated requests: noPendingRemoval)",
  mcSetByUnlisted: "lets an administrator that is not on the list in effect replace it (MCS Authorization: every change to a list in effect is the act of a key on it; alreadySet)",
  // ---- delegations (DLL, DLE) ----
  dlgListAnyone: "answers delegations/list to a sender that is not the enrolled Management Client (DLL Authorization, question 56: permissionDenied)",
  dlgEndAnyone: "ends a delegation for a sender that is not the enrolled Management Client (DLE Authorization, question 56: permissionDenied)",
  dlgEndUnknownOk: "answers the ending of an unknown delegation with the empty response instead of permissionDenied (DLE Errors: the delegationId is unknown or not visible)",
  dlgSubjectEndsAny: "lets the Context Subject end a delegation that rests on a basis other than appointed (DLE Authorization: the Context Subject ends only a delegation whose basis.method is appointed; any other is permissionDenied)",
  dlgEndKeepsGrants: "leaves the grants under an ended delegation active (DLE Rules carried from HCP: every grant under it ends at that moment, status expired)",
  dlgEndNoNotice: "sends the client no notice when a grant ends with its delegation although it was disclosed context (DLE Rules carried from HCP: each client holding one is sent the revocation notice)",
  dlgNoticeReasonWrong: "sends the revocation notice for a grant that ended with its delegation with no reason delegation-ended (DLE Rules carried from HCP, question 17: reason delegation-ended)",
  dlgEndNoAudit: "appends no delegation.ended event when a delegation ends (DLE Rules carried from HCP: the provider appends delegation.ended, recording delegationId and reason)",
  dlgEndedReasonWrong: "records a delegation the Context Subject ended with a reason other than ended-by-subject (DLE Authorization table: the reason recorded follows from who the caller acts for)",
  dlgListIgnoresStatus: "lists ended delegations without status ended (DLL Request, question 31: without status, only the delegations that hold)",
  dlgListHidesEnded: "leaves the ended delegations out of the list for status ended (DLL Request, question 31: with status ended, those that hold and those that have ended)",
} as const;
/** Deliberate defects of the removal notice (hcp/management-client/removal-notice 0.1, docs/48), each breaking one rule; a model probe in test/hcp-removal-notice.test.ts and a BH-HCP scenario each. */
export const HCP_RN_MUTANTS = {
  rnNoNotice: "sends no removal notice for any event of a removal (MCL Events and Delivery 1: the provider sends a notice for each event to every listed key and to the target)",
  rnNotToTarget: "leaves the target of the removal out of the recipients of the notice (MCL Delivery 1: the notice goes to the target, whether it is still listed or not)",
  rnNotToRequester: "leaves the requesting key out of the recipients of the notice (MCL Delivery 1: every key on the Management Client list, the requester included)",
  rnNoticeIdPerRecipient: "mints a different noticeId for each recipient of one event (MCL Request: noticeId MUST be the same value for every recipient of that event)",
  rnNoticeIdReused: "gives the notices of one removal the noticeId of its first event (MCL Request: noticeId MUST be fresh for each event; Correlation: random per event)",
  rnToContextClient: "also sends the notice to every registered Context Client (MCL Delivery 1: MUST NOT be sent to a Context Client or to anyone else)",
  rnCancelledByMissing: "sends the cancelled notice without cancelledBy (MCL Request: cancelledBy is REQUIRED with the event cancelled)",
  rnCancelledByOnRequested: "sends the requested notice with a cancelledBy (MCL Request: cancelledBy is present with cancelled, and with no other event)",
  rnNoNoticeOnCancel: "sends no notice when a removal is cancelled (MCL Events: cancelled is sent when a listed key's cancelRemoval ended it)",
  rnNoNoticeOnApplied: "sends no notice when a removal takes effect (MCL Events: applied is sent when it took effect)",
  rnRemovalNotApplied: "never applies a removal at its effectiveAt: the target stays listed (MCS Removal delay item 3: at effectiveAt the target leaves the list)",
  rnNoNoticeOnHeld: "sends no notice when the provider's configuration comes to name the Management Client while a removal is pending (MCL Events: held)",
  rnResumedKeepsDelay: "resumes a held removal with the effectiveAt it had instead of a fresh delay (MCS Removal delay item 5, MCL Events: resumed carries the new instant)",
  rnAppliedWhileHeld: "applies a removal at its effectiveAt while the configuration names the Management Client (MCS Removal delay item 5: a held removal does not take effect)",
} as const;
export type HcpGovMutant = keyof typeof HCP_GOV_MUTANTS | keyof typeof HCP_RN_MUTANTS;
export const HCP_RN_MUTANT_IDS = Object.keys(HCP_RN_MUTANTS) as (keyof typeof HCP_RN_MUTANTS)[];
export const HCP_GOV_MUTANT_IDS = Object.keys(HCP_GOV_MUTANTS) as (keyof typeof HCP_GOV_MUTANTS)[];

/** The versions of each governance family the model serves. */
export const HCP_GOV_SERVED: Readonly<Record<string, readonly string[]>> = Object.fromEntries([
  "hcp/directives/set", "hcp/directives/list", "hcp/directives/remove", "hcp/rules/set", "hcp/rules/list", "hcp/rules/remove", "hcp/context-sources/get", "hcp/context-sources/set",
  "hcp/management-client/get", "hcp/management-client/set", "hcp/delegations/list", "hcp/delegations/end",
].map((s) => [s, ["0.1"]]));

/** What the engine needs of the provider that holds it. */
export interface GovHost {
  has(mutant: string): boolean;
  now(): number;
  providerId(): string;
  answer(req: Doc, type: string, payload: unknown): Doc;
  error(req: Doc, code: string, message: string, retryable?: boolean, details?: Doc): Doc;
  denied(req: Doc, reason: string): Doc;
  malformed(req: Doc): Doc;
  payloadOk(req: Doc, uri: string): boolean;
  uri(slug: string, version: string): string;
  /** A Context Client's grant token: "grant" when it evidences a grant (the caller is refused either way), else the refusal. */
  tokenCheck(req: Doc, token: unknown): "grant" | Doc;
  /** The Management Client the provider's configuration names, or null. */
  config(): string | null;
  /** The administrators of the provider unrestricted in scope (candidates). */
  admins(): string[];
  audit(e: { type: string; initiator: { role: "management-client"; id: string }; data?: Doc; categories?: string[] }): void;
  /** Grants that ended with a delegation: the provider expires them and sends the notices (the engine says which delegation). */
  endGrantsUnder(delegationId: string, push: { to: string; doc: Doc }[]): void;
  /** A signed document from the provider to a recipient (the removal notice is the provider's own carrier push). */
  envelope(to: string, type: string, threadId: string, payload: unknown): Doc;
  /** The registered Context Clients (a removal notice is never sent to one). */
  clients(): string[];
}

interface Directive { directiveId: string; action: string; effect: string; text: string; categories?: string[]; operators?: string[]; setBy: string; createdAt: string }
interface Rule { ruleId: string; effect: string; operators?: string[]; requires?: string[]; categories?: string[]; setBy: string; createdAt: string }
interface Key { did: string; addedAt: string | null; addedBy: string | null }
export interface DelegationSeed { delegationId: string; delegate?: Doc; relationship?: string; basis?: Doc; scope?: Doc; term?: Doc; mayDelegate?: boolean; ended?: Doc; grantsUnder?: boolean }

const DEFAULT_SOURCE = { contextId: "general", prefixes: [], defaultCategory: "general_preferences" };
const S_RN = "https://trusttasks.org/spec/hcp/management-client/removal-notice/0.1";
const MAX_KEYS = 8, MAX_PENDING = 8, REMOVAL_DELAY = 86_400;

export class HcpGovernanceEngine {
  private readonly h: GovHost;
  private directives: Directive[] = [];
  private rules: Rule[] = [];
  private sources: Doc[] = [];
  /** The contexts the provider holds for the person (a deployment fact; the model holds one). */
  private readonly held = ["general"];
  private keys: Key[] = [];
  private pending: Doc[] = [];
  /** The removal notices sent, by the recipient's thread: who got which notice and whether it acknowledged (MCL Delivery). */
  private readonly notices = new Map<string, { recipient: string; noticeId: string; event: string; acknowledged: boolean }>();
  /** The noticeId of the first event of each removal (only the defect rnNoticeIdReused reads it). */
  private readonly firstNotice = new Map<string, string>();
  private delegations: DelegationSeed[] = [];
  constructor(host: GovHost) { this.h = host; }
  private m(id: HcpGovMutant): boolean { return this.h.has(id); }
  reset(): void { this.directives = []; this.rules = []; this.sources = []; this.keys = []; this.pending = []; this.notices.clear(); this.firstNotice.clear(); this.delegations = []; this.removedKept = []; }

  // ---- deployment hooks (not spec text: how the setting and delegations come to exist is outside these tasks) ----
  /** `hcp/configure`: the setting (true for the demo's one source, a list, or null for none) and the delegations the Authorization Service established (DLL Rules carried from HCP, Established elsewhere). */
  configure(o: { contextSources?: unknown; delegations?: unknown }): void {
    if (o.contextSources === true || o.contextSources === undefined) this.sources = [structuredClone(DEFAULT_SOURCE)];
    else if (Array.isArray(o.contextSources)) this.sources = structuredClone(o.contextSources as Doc[]);
    else if (o.contextSources === false || o.contextSources === null) this.sources = [];
    if (Array.isArray(o.delegations)) this.delegations = structuredClone(o.delegations as DelegationSeed[]);
  }
  /** The setting is empty: there is nowhere to put an entry and nothing is an entry (CSS Changing the setting, rules 2 and 6). */
  cleared(): boolean { return this.sources.length === 0; }
  /** The delegation a grant issued now is made under (a seeded delegation that holds and says so). */
  delegationForNewGrant(): string | undefined { return this.delegations.find((d) => d.grantsUnder === true && d.ended === undefined)?.delegationId; }

  // ---- who may call --------------------------------------------------------------------------------------------------------------------------------------
  /** Authorization of the six directive and rule tasks, delegations/list and delegations/end: with a token, a Context Client's grant never authorizes (HCP 6.1.9); with none, only the enrolled Management Client's proof (question 56). null when allowed. */
  private authorize(req: Doc, anyone: HcpGovMutant | undefined, tokenAuthorizes = false): Doc | null {
    if (req.payload.accessToken !== undefined) {
      const t = this.h.tokenCheck(req, req.payload.accessToken);
      if (t !== "grant") return t;
      return tokenAuthorizes && this.m("governanceTokenAuthorizes") ? null : this.h.denied(req, "a Context Client's grant never authorizes a governance task");
    }
    if (req.issuer === this.h.config() || (anyone !== undefined && this.m(anyone))) return null;
    return this.h.denied(req, "not the management client");
  }
  /** The Management Client in effect (MCS, Choosing the Management Client): the configuration, else the stored list's keys, else the sole administrator. */
  private source(): "config" | "store" | "soleAdmin" | "none" { return this.h.config() !== null ? "config" : this.keys.length > 0 ? "store" : this.h.admins().length === 1 ? "soleAdmin" : "none"; }
  private primary(): string | null { const s = this.source(); return s === "config" ? this.h.config() : s === "store" ? this.keys[0]!.did : s === "soleAdmin" ? this.h.admins()[0]! : null; }
  private inEffect(did: string): boolean { const s = this.source(); return s === "store" ? this.keys.some((k) => k.did === did) : this.primary() === did; }
  private isAdmin(did: string): boolean { return this.h.admins().includes(did); }

  // ---- directives ----------------------------------------------------------------------------------------------------------------------------------------
  directiveSet(req: Doc): Doc {
    const uri = this.h.uri("hcp/directives/set", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const no = this.authorize(req, "directiveSetAnyone", true);
    if (no !== null) return no;
    // DIS Response: directiveId, setBy and createdAt are set by the provider, never taken from the request; setBy is context-subject for a Management Client acting for the person (DIS Authorization)
    const p = req.payload;
    const d: Directive = { directiveId: uuid(), action: p.action, effect: p.effect, text: p.text, ...(p.categories === undefined ? {} : { categories: p.categories }), ...(p.operators === undefined ? {} : { operators: p.operators }), setBy: this.m("directiveSetByWrong") ? "delegation" : "context-subject", createdAt: iso(this.h.now()) };
    if (!this.m("directiveNotStored")) this.directives.push(d);
    // DIS Rules carried from HCP, Audit: directive.set recording directiveId, action, effect, categories, operators and setBy
    if (!this.m("auditSkipsDirectiveSet")) this.h.audit({ type: "directive.set", initiator: { role: "management-client", id: String(req.issuer) }, ...(d.categories === undefined ? {} : { categories: d.categories }), data: { directiveId: d.directiveId, action: d.action, effect: d.effect, setBy: d.setBy } });
    return this.h.answer(req, `${uri}#response`, { directive: d });
  }
  directiveList(req: Doc): Doc {
    const uri = this.h.uri("hcp/directives/list", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const no = this.authorize(req, "directiveListAnyone");
    if (no !== null) return no;
    // DIL Response: directives, every one the provider holds (the Context Subject's list carries every directive), empty when there is none
    return this.h.answer(req, `${uri}#response`, { directives: this.directives });
  }
  directiveRemove(req: Doc): Doc {
    const uri = this.h.uri("hcp/directives/remove", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const no = this.authorize(req, "directiveRemoveAnyone");
    if (no !== null) return no;
    const i = this.directives.findIndex((d) => d.directiveId === req.payload.directiveId);
    // DIR Repeated requests (question 27): an unknown or already-removed directiveId is permissionDenied, the same fixed message
    if (i < 0) return this.m("directiveRemoveUnknownOk") ? this.h.answer(req, `${uri}#response`, {}) : this.h.denied(req, "unknown directive");
    const d = this.directives[i]!;
    // DIR Rules carried from HCP, Effect: from the moment it is removed the provider no longer holds it
    if (!this.m("directiveRemoveKeeps")) this.directives.splice(i, 1);
    if (this.m("directiveRemovedStillDelivered")) this.removedKept.push(d);
    if (!this.m("auditSkipsDirectiveRemoved")) this.h.audit({ type: "directive.removed", initiator: { role: "management-client", id: String(req.issuer) }, ...(d.categories === undefined ? {} : { categories: d.categories }), data: { directiveId: d.directiveId, action: d.action, effect: d.effect, setBy: d.setBy } });
    return this.h.answer(req, `${uri}#response`, {});
  }
  /** The directives a query or a read of one's own grant carries (DIS Rules carried from HCP, Delivery): each one whose categories are absent or include a category of an entry disclosed. The grant is the client's; no operator is modelled (an absent `operators` applies to every client). */
  directivesFor(categories: string[], own = false): Doc[] {
    if (own && this.m("directiveNotInReadOwn")) return [];
    if (this.m("directiveNotDelivered") && !own) return [];
    return [...this.directives, ...this.removedKept].filter((d) => d.categories === undefined || d.categories.some((c) => categories.includes(c)) || this.m("directiveCategoryIgnored")).map((d) => ({ ...d }));
  }
  /** Mutant support: a removed directive still delivered. */
  private removedKept: Directive[] = [];

  // ---- standing rules ------------------------------------------------------------------------------------------------------------------------------------
  ruleSet(req: Doc): Doc {
    const uri = this.h.uri("hcp/rules/set", "0.1");
    const p = req.payload;
    const neither = isObj(p) && p.operators === undefined && p.requires === undefined;
    // RUS Request: HCP 9.4.14 requires operators, requires, or both, and the schema requires at least one of them; a request with neither is malformedRequest
    if (neither && this.m("ruleNeitherAccepted")) { /* the defect: the check is skipped */ } else if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const no = this.authorize(req, "ruleSetAnyone", true);
    if (no !== null) return no;
    const r: Rule = { ruleId: uuid(), effect: this.m("ruleEffectNotDeny") ? "ask-first" : "deny", ...(p.operators === undefined ? {} : { operators: p.operators }), ...(p.requires === undefined ? {} : { requires: p.requires }), ...(p.categories === undefined ? {} : { categories: p.categories }), setBy: "context-subject", createdAt: iso(this.h.now()) };
    if (!this.m("ruleNotStored")) this.rules.push(r);
    if (!this.m("auditSkipsRuleSet")) this.h.audit({ type: "rule.set", initiator: { role: "management-client", id: String(req.issuer) }, ...(r.categories === undefined ? {} : { categories: r.categories }), data: { ruleId: r.ruleId, setBy: r.setBy } });
    return this.h.answer(req, `${uri}#response`, { rule: r });
  }
  ruleList(req: Doc): Doc {
    const uri = this.h.uri("hcp/rules/list", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const no = this.authorize(req, "ruleListAnyone");
    if (no !== null) return no;
    return this.h.answer(req, `${uri}#response`, { rules: this.rules });
  }
  ruleRemove(req: Doc): Doc {
    const uri = this.h.uri("hcp/rules/remove", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const no = this.authorize(req, "ruleRemoveAnyone");
    if (no !== null) return no;
    const i = this.rules.findIndex((r) => r.ruleId === req.payload.ruleId);
    // RUR Repeated requests (question 27): an unknown or already-removed ruleId is permissionDenied, the same fixed message
    if (i < 0) return this.m("ruleRemoveUnknownOk") ? this.h.answer(req, `${uri}#response`, {}) : this.h.denied(req, "unknown rule");
    const r = this.rules[i]!;
    if (!this.m("ruleRemoveKeeps")) this.rules.splice(i, 1);
    if (!this.m("auditSkipsRuleRemoved")) this.h.audit({ type: "rule.removed", initiator: { role: "management-client", id: String(req.issuer) }, ...(r.categories === undefined ? {} : { categories: r.categories }), data: { ruleId: r.ruleId, setBy: r.setBy } });
    return this.h.answer(req, `${uri}#response`, {});
  }

  // ---- context sources ------------------------------------------------------------------------------------------------------------------------------------
  contextSourcesGet(req: Doc): Doc {
    const uri = this.h.uri("hcp/context-sources/get", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    // CSG Authorization: the Management Client in effect or an administrator; a Context Client is permissionDenied
    if (!this.inEffect(String(req.issuer)) && !this.isAdmin(String(req.issuer)) && !this.m("csGetAnyone")) return this.h.denied(req, "not the management client or an administrator");
    return this.h.answer(req, `${uri}#response`, { sources: this.sources, maxSources: 1, providerExcludedPrefixes: [] });
  }
  contextSourcesSet(req: Doc): Doc {
    const uri = this.h.uri("hcp/context-sources/set", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    // CSS Authorization: only the Management Client in effect; where none is in effect every request is refused; an administrator that is not it is refused too
    if (!this.inEffect(String(req.issuer)) && !this.m("csSetAnyone")) return this.h.denied(req, "not the management client in effect");
    const next: Doc[] = req.payload.sources;
    const refuse = (code: string, details: Doc): Doc => this.h.error(req, `hcp/context-sources/set:${code}`, "The setting cannot be applied.", false, details);
    // CSS Checks, in this order, first failure wins and nothing changes: (1) tooManySources, (2) unknownContext, (3) invalidMap, (4) categoryNotAccepted (the model accepts every category)
    if (next.length > 1 && !this.m("csTooManyAccepted")) return refuse("tooManySources", { maxSources: 1 });
    for (const s of next) if (!this.held.includes(s.contextId) && !this.m("csUnknownContextAccepted")) return refuse("unknownContext", { contextId: s.contextId });
    for (const s of next) {
      const seen = new Set<string>();
      for (const row of s.prefixes as Doc[]) {
        if (seen.has(row.prefix) && !this.m("csDuplicatePrefixAccepted")) return refuse("invalidMap", { contextId: s.contextId, reason: "duplicatePrefix", prefix: row.prefix });
        seen.add(row.prefix);
      }
      const ex = (s.excludedPrefixes as string[] | undefined)?.find((e) => "hcp/".startsWith(e));
      if (ex !== undefined && !this.m("csFallbackExcludedAccepted")) return refuse("invalidMap", { contextId: s.contextId, reason: "fallbackExcluded", prefix: "hcp/", excludedPrefix: ex, excludedBy: "source" });
    }
    // CSS Changing the setting, rule 1: the same setting changes nothing and answers changed false
    if (canon(next) === canon(this.sources)) return this.h.answer(req, `${uri}#response`, { sources: this.sources, changed: this.m("csSameSettingChanged") });
    // rule 2: a context that leaves stops being entries and is named in previous; nothing is deleted (rule 3: moving back restores)
    const left = this.sources.map((s) => s.contextId as string).filter((c) => !next.some((n) => n.contextId === c));
    this.sources = structuredClone(next);
    if (left.length > 0 && this.m("csClearDeletes")) this.wipe?.();
    return this.h.answer(req, `${uri}#response`, { sources: this.sources, changed: true, ...(left.length > 0 && !this.m("csPreviousOmitted") ? { previous: left } : {}) });
  }
  /** The provider wires this to delete its entries (the csClearDeletes defect only). */
  wipe: (() => void) | undefined;

  // ---- the Management Client ------------------------------------------------------------------------------------------------------------------------------
  managementClientGet(req: Doc): Doc {
    const uri = this.h.uri("hcp/management-client/get", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    // MCG Authorization: any administrator of the provider; any other VID is permissionDenied
    if (!this.isAdmin(String(req.issuer)) && !this.m("mcGetAnyone")) return this.h.denied(req, "not an administrator");
    const s = this.source(), p = this.primary();
    const keys = s === "store" ? this.keys : p === null ? [] : [{ did: p, addedAt: null, addedBy: null }];
    return this.h.answer(req, `${uri}#response`, {
      managementClient: p, keys, maxKeys: MAX_KEYS, removalDelaySeconds: REMOVAL_DELAY, maxPendingRemovals: MAX_PENDING, pendingRemovals: this.pending, formerKeys: [],
      source: s === "config" && this.m("mcGetSourceWrong") ? "store" : s, hcpServed: true,
      reachable: p === null ? [] : [{ transport: "in-process", lastSeenAt: iso(this.h.now()) }],
      readiness: p === null ? { ready: false, reason: this.h.admins().length === 0 ? "noCandidate" : "ambiguous" } : { ready: true, reason: "ready" },
    });
  }
  managementClientSet(req: Doc, push: { to: string; doc: Doc }[] = []): Doc {
    const uri = this.h.uri("hcp/management-client/set", "0.1");
    const p = req.payload;
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    // MCS Authorization: an administrator unrestricted in scope; a Context Client and any other VID are permissionDenied
    if (!this.isAdmin(String(req.issuer)) && !this.m("mcSetAnyone")) return this.h.denied(req, "not an administrator");
    const action: string = p.action ?? "set";
    // MCS Request and Errors: a member given with an action it does not belong to is malformedRequest
    if (((p.replace !== undefined && action !== "set") || (p.compromised !== undefined && action !== "remove") || (p.compromisedSince !== undefined && p.compromised !== true)) && !this.m("mcMixedMembersAccepted")) return this.h.malformed(req);
    const refuse = (code: string, details?: Doc): Doc => this.h.error(req, `hcp/management-client/set:${code}`, "The Management Client cannot be changed.", false, details);
    // MCS Errors: the provider's configuration names the Management Client: fixedByProvider, details.current (MCG Response: config wins over any value set)
    if (this.source() === "config" && !this.m("mcSetIgnoresConfig")) return refuse("fixedByProvider", { current: this.h.config() });
    const done = (changed: boolean): Doc => this.h.answer(req, `${uri}#response`, { managementClient: this.primary(), keys: this.keys, source: this.source(), changed });
    const listed = this.keys.length > 0;
    if (action === "cancelRemoval" || action === "remove" || action === "primary") {
      if (!listed) return refuse("notListed");
    }
    // MCS Authorization: every change to a list in effect is the act of a key on it; a different administrator is alreadySet
    if (listed && !this.keys.some((k) => k.did === req.issuer) && !this.m("mcSetByUnlisted")) return refuse("alreadySet", { current: this.primary() });
    switch (action) {
      case "set": case "add": {
        // MCS Errors: did must be a candidate, an administrator unrestricted in scope (notEligible)
        if (!this.isAdmin(p.did) && !this.m("mcNotEligibleAccepted")) return refuse("notEligible");
        const entry: Key = { did: p.did, addedAt: iso(this.h.now()), addedBy: String(req.issuer) };
        if (action === "add") {
          if (this.keys.some((k) => k.did === p.did)) return done(this.m("mcSameValueChanged"));
          if (this.keys.length >= MAX_KEYS) return refuse("tooManyKeys", { maxKeys: MAX_KEYS });
          this.keys.push(entry); return done(true);
        }
        if (listed && this.keys.length === 1 && this.keys[0]!.did === p.did) return done(this.m("mcSameValueChanged"));
        if (listed && p.replace !== true) return refuse("alreadySet", { current: this.primary() });
        if (listed && this.keys.length > 1) return refuse("otherKeysListed");
        this.keys = [entry]; return done(true);
      }
      case "primary": {
        const i = this.keys.findIndex((k) => k.did === p.did);
        if (i < 0 && !this.m("mcPrimaryNotListedAccepted")) return refuse("notListed");
        if (i < 0) { this.keys.unshift({ did: p.did, addedAt: iso(this.h.now()), addedBy: String(req.issuer) }); return done(true); }
        if (i === 0) return done(this.m("mcSameValueChanged"));
        this.keys.unshift(...this.keys.splice(i, 1)); return done(true);
      }
      case "remove": {
        if (!this.keys.some((k) => k.did === p.did)) return refuse("notListed");
        const pendingTargets = new Set(this.pending.map((x) => x.did as string));
        if (pendingTargets.has(p.did)) return refuse("removalPending", { effectiveAt: this.pending.find((x) => x.did === p.did)!.effectiveAt });
        // MCS Errors, lastKey: a remove that would leave the list empty, counting pending removals
        if (this.keys.filter((k) => !pendingTargets.has(k.did) && k.did !== p.did).length === 0 && !this.m("mcLastKeyRemoved")) return refuse("lastKey");
        if (this.keys.length === 1) { this.keys = []; return done(true); }
        if (this.pending.length >= MAX_PENDING) return refuse("tooManyPendingRemovals", { maxPendingRemovals: MAX_PENDING });
        const removal: Doc = { did: p.did, requestedBy: String(req.issuer), requestedAt: iso(this.h.now()), effectiveAt: iso(this.h.now() + REMOVAL_DELAY * 1000), compromised: p.compromised === true };
        this.pending.push(removal);
        // MCL Events: requested, when a listed key's remove of another key is recorded as pending
        this.announce("requested", removal, push);
        return done(true);
      }
      default: { // cancelRemoval
        const i = this.pending.findIndex((x) => x.did === p.did);
        if (i < 0) return this.m("mcCancelNothingAccepted") ? done(false) : refuse("noPendingRemoval");
        const [ended] = this.pending.splice(i, 1);
        // MCL Events: cancelled, when a listed key's cancelRemoval ended it; cancelledBy names that key
        if (!this.m("rnNoNoticeOnCancel")) this.announce("cancelled", ended!, push, { cancelledBy: String(req.issuer) });
        return done(true);
      }
    }
  }

  // ---- removal notices (hcp/management-client/removal-notice 0.1, docs/48) --------------------------------------------------------------------------------------
  /** MCL Delivery 1: one notice per event to every key on the stored list, the Management Client in effect, and the target; each recipient gets its own document and thread. Best effort (rule 3): nothing here changes the removal. */
  private announce(event: string, removal: Doc, push: { to: string; doc: Doc }[], extra: Doc = {}): void {
    if (this.m("rnNoNotice")) return;
    const recipients = new Set<string>();
    for (const k of this.keys) recipients.add(k.did);
    const inEffect = this.h.config(); if (inEffect !== null) recipients.add(inEffect);
    if (!this.m("rnNotToTarget")) recipients.add(String(removal.did));
    if (this.m("rnNotToRequester")) recipients.delete(String(removal.requestedBy));
    if (this.m("rnToContextClient")) for (const c of this.h.clients()) recipients.add(c);
    const key = `${removal.did}|${removal.requestedAt}`;
    let noticeId = uuid();
    if (this.m("rnNoticeIdReused")) { noticeId = this.firstNotice.get(key) ?? noticeId; this.firstNotice.set(key, noticeId); }
    for (const to of recipients) {
      const id = this.m("rnNoticeIdPerRecipient") ? uuid() : noticeId;
      const threadId = uuid();
      const payload: Doc = { noticeId: id, event, occurredAt: iso(this.h.now()), removal: structuredClone(removal), ...extra };
      if (event === "cancelled" && this.m("rnCancelledByMissing")) delete payload.cancelledBy;
      if (event === "requested" && this.m("rnCancelledByOnRequested")) payload.cancelledBy = String(removal.requestedBy);
      this.notices.set(threadId, { recipient: to, noticeId: id, event, acknowledged: false });
      push.push({ to, doc: this.h.envelope(to, `${S_RN}#request`, threadId, payload) });
    }
  }
  /** MCL Response: the recipient's empty acknowledgement ends delivery to it; only the notified recipient's counts. */
  acknowledge(doc: Doc): void {
    const n = this.notices.get(String(doc.threadId));
    if (n !== undefined && n.recipient === doc.issuer) n.acknowledged = true;
  }
  noticeAcknowledged(threadId: string): boolean | undefined { return this.notices.get(threadId)?.acknowledged; }
  /** What the provider does when time passes: a removal whose effectiveAt has come takes effect or lapses (MCS Removal delay items 3 and 4), and the notice goes out (MCL Events: applied, lapsed). A removal held by the configuration waits (item 5). */
  tick(push: { to: string; doc: Doc }[]): void {
    const t = this.h.now();
    for (const r of [...this.pending]) {
      if (Date.parse(String(r.effectiveAt)) > t || this.m("rnRemovalNotApplied")) continue;
      if (this.h.config() !== null && !this.m("rnAppliedWhileHeld")) continue;
      this.pending.splice(this.pending.indexOf(r), 1);
      const requesterListed = this.keys.some((k) => k.did === r.requestedBy);
      const lapse = !requesterListed ? "requesterNotListed" : this.keys.filter((k) => k.did !== r.did).length === 0 ? "lastKey" : undefined;
      if (lapse !== undefined) { this.announce("lapsed", r, push, { lapseReason: lapse }); continue; }
      this.keys = this.keys.filter((k) => k.did !== r.did);
      if (!this.m("rnNoNoticeOnApplied")) this.announce("applied", r, push);
    }
  }
  /** The configuration changed: a removal pending while it comes to name the Management Client is held, and resumed with a fresh delay when it no longer does (MCS Removal delay item 5; MCL Events). */
  configChanged(before: string | null, push: { to: string; doc: Doc }[]): void {
    const after = this.h.config();
    if ((before === null) === (after === null)) return;
    for (const r of this.pending) {
      if (after !== null) { if (!this.m("rnNoNoticeOnHeld")) this.announce("held", r, push); }
      else { if (!this.m("rnResumedKeepsDelay")) r.effectiveAt = iso(this.h.now() + REMOVAL_DELAY * 1000); this.announce("resumed", r, push); }
    }
  }

  // ---- export and import (docs/46, hcp-transfer.ts) ------------------------------------------------------------------------------------------------------------
  /** The Context Subject's standing rules, directives and delegations as an export carries them (export 0.1 Rules carried from HCP: the delegations, ended ones included, as a record). */
  exportRules(): Doc[] { return structuredClone(this.rules) as unknown as Doc[]; }
  exportDirectives(): Doc[] { return structuredClone(this.directives) as unknown as Doc[]; }
  exportDelegations(): Doc[] { return this.delegations.map((d) => this.delegationObject(d)); }
  /** Apply an imported standing rule or directive as the Context Subject's own, keeping its id and recording it (import 0.2 Rules carried from HCP, Standing rules and delegations); one held under the id is not overwritten. true when it was loaded. */
  loadRule(r: Doc): boolean {
    if (this.rules.some((x) => x.ruleId === r.ruleId)) return false;
    this.rules.push({ ruleId: r.ruleId, effect: "deny", ...(r.operators === undefined ? {} : { operators: r.operators }), ...(r.requires === undefined ? {} : { requires: r.requires }), ...(r.categories === undefined ? {} : { categories: r.categories }), setBy: "context-subject", createdAt: typeof r.createdAt === "string" ? r.createdAt : iso(this.h.now()) });
    return true;
  }
  loadDirective(d: Doc): boolean {
    if (this.directives.some((x) => x.directiveId === d.directiveId)) return false;
    this.directives.push({ directiveId: d.directiveId, action: d.action, effect: d.effect, text: d.text, ...(d.categories === undefined ? {} : { categories: d.categories }), ...(d.operators === undefined ? {} : { operators: d.operators }), setBy: "context-subject", createdAt: typeof d.createdAt === "string" ? d.createdAt : iso(this.h.now()) });
    return true;
  }
  /** Establish a delegation from an import (the defect importEstablishesDelegations). */
  loadDelegation(d: Doc): void { this.delegations.push({ delegationId: String(d.delegationId ?? uuid()), ...d } as DelegationSeed); }
  heldRules(): number { return this.rules.length; }
  heldDirectives(): number { return this.directives.length; }

  // ---- delegations ----------------------------------------------------------------------------------------------------------------------------------------
  private delegationObject(d: DelegationSeed): Doc {
    const { grantsUnder, ...rest } = d; void grantsUnder;
    return { subject: { id: "hcp-sub-oracle" }, relationship: "caregiver", basis: { method: "appointed", description: "The person appointed this delegate.", establishedBy: "https://auth.oracle.example", establishedAt: "2026-01-01T00:00:00Z" },
      scope: { categories: ["preferences"], actions: ["read"] }, term: { endsAt: "2030-01-01T00:00:00Z", atMajority: false }, delegate: { id: "person-delegate", name: "Casey Delegate" }, ...rest };
  }
  delegationsList(req: Doc): Doc {
    const uri = this.h.uri("hcp/delegations/list", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const no = this.authorize(req, "dlgListAnyone");
    if (no !== null) return no;
    // DLL Request (question 31): without status only the delegations that hold; with status ended those and the ones that have ended
    const withEnded = req.payload.status === "ended" || this.m("dlgListIgnoresStatus");
    const shown = this.delegations.filter((d) => d.ended === undefined || (withEnded && !(req.payload.status === "ended" && this.m("dlgListHidesEnded"))));
    return this.h.answer(req, `${uri}#response`, { delegations: shown.map((d) => this.delegationObject(d)) });
  }
  delegationsEnd(req: Doc, push: { to: string; doc: Doc }[]): Doc {
    const uri = this.h.uri("hcp/delegations/end", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const no = this.authorize(req, "dlgEndAnyone");
    if (no !== null) return no;
    const d = this.delegations.find((x) => x.delegationId === req.payload.delegationId);
    // DLE Errors: the delegationId is unknown or not visible to the caller: permissionDenied, one fixed message
    if (d === undefined || d.ended !== undefined) return this.m("dlgEndUnknownOk") ? this.h.answer(req, `${uri}#response`, {}) : this.h.denied(req, "unknown delegation");
    // DLE Authorization table: the Context Subject (the Management Client acts for them here) ends a delegation whose basis.method is appointed, reason ended-by-subject; any other basis is permissionDenied
    const method = (d.basis ?? {}).method ?? "appointed";
    if (method !== "appointed" && !this.m("dlgSubjectEndsAny")) return this.h.denied(req, "not an appointed delegation");
    d.ended = { at: iso(this.h.now()), reason: this.m("dlgEndedReasonWrong") ? "relinquished" : "ended-by-subject" };
    // DLE Rules carried from HCP: every grant under it ends at that moment (status expired) and each client holding one is sent the notice; the provider appends delegation.ended
    if (!this.m("dlgEndKeepsGrants")) this.h.endGrantsUnder(d.delegationId, push);
    if (!this.m("dlgEndNoAudit")) this.h.audit({ type: "delegation.ended", initiator: { role: "management-client", id: String(req.issuer) }, data: { delegationId: d.delegationId, reason: (d.ended as Doc).reason } });
    return this.h.answer(req, `${uri}#response`, {});
  }
}
