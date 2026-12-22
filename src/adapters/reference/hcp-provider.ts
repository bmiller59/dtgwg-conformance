// SPDX-License-Identifier: Apache-2.0
// The reference model of the HCP provider role (docs/40): a pure TypeScript state machine that holds a grant request for the person, takes the person's
// decision, issues the grant and its access token, answers `hcp/entries/create` and `hcp/entries/query`, revokes a grant for the Management Client, refuses a
// query under a revoked grant with `hcp:invalidToken` and delivers `hcp/grants/revoked` when the client was disclosed context. It is the independent oracle of the
// FC-HCP ceremonies: the same scenario that is run against VTI's provider (src/adapters/vti-hcp) runs here, in process.
//
// Independence. This file imports nothing from src/adapters/vti-hcp (no type URI, no document builder, no payload helper, no seed), nor from any adapter of VTI. The
// type URIs, the error messages and every rule are written here from the specification text. The only suite code it uses is the framework-level proof code
// (src/crypto) and the payload-schema check over the vendored HCP schemas (src/hcp/validate.ts), neither of which is on the VTI path.
//
// What is a rule. A rule is implemented only where it is stated by a specification text, cited in the comment of the code that applies it:
//   GR  = vectors/imported/hcp/specs/hcp/grants/request/0.1/spec.md         EQ = .../hcp/entries/query/0.1/spec.md
//   EC  = .../hcp/entries/create/0.1/spec.md                                RV = .../hcp/grants/revoke/0.1/spec.md
//   RN  = .../hcp/grants/revoked/0.1/spec.md                                SPEC = the framework SPEC.md (pinned, framework 0.6.0)
// Where the specification says "pending HCP confirmation" the rule is the reading the specification takes; it is cited with its question number.
// What is NOT a rule (kept out of the model's verdicts, a class-D choice of the suite or of the deployment): how the person decides (here a
// `task-consent/decision` from the configured Management Client, the suite's choreography), how the Management Client is enrolled (`configure`), how relevant an
// entry is to a query (a lexical match; the specifications leave the method to the provider, EQ Response `minimization.method`), the lifetime of a hold
// (provider policy, GR rule 6), and the token's text. Retries of a notice (RN "Retries"), the duplicate-execution record (SPEC 7.2 item 11), the audit events and
// delegations are not modelled.
import { randomBytes } from "node:crypto";
import type { Ed25519Signer } from "../../crypto/didkey.ts";
import { digestMultibase } from "../../crypto/digest.ts";
import { signDocument, verifyDocumentProof } from "../../crypto/proof.ts";
import type { KeyResolver } from "../../crypto/proof.ts";
import { hcpTaskFor } from "../../hcp/catalog.ts";
import { payloadErrors } from "../../hcp/validate.ts";
import { HCP_ENTRY_MUTANTS, HCP_ENTRY_SERVED, HcpEntryEngine } from "./hcp-entries.ts";
import type { EntryGrant } from "./hcp-entries.ts";
import { HCP_AUDIT_MUTANTS, HCP_AUDIT_MUTANT_IDS, HCP_AUDIT_SERVED, HcpAuditEngine } from "./hcp-audit.ts";
import type { AuditInput, HcpAuditMutant } from "./hcp-audit.ts";
import { HCP_GOV_MUTANTS, HCP_GOV_MUTANT_IDS, HCP_RN_MUTANTS, HCP_GOV_SERVED, HcpGovernanceEngine } from "./hcp-governance.ts";
import { HCP_FETCH_MUTANTS, HCP_FETCH_SERVED, HCP_SHARE_MUTANTS, HCP_SHARE_SERVED, HcpShareEngine } from "./hcp-onescan.ts";
import { HCP_TRANSFER_MUTANTS, HCP_TRANSFER_MUTANT_IDS, HCP_TRANSFER_SERVED, HcpTransferEngine } from "./hcp-transfer.ts";
import type { HcpTransferMutant } from "./hcp-transfer.ts";

type Doc = Record<string, any>;
const S = "https://trusttasks.org/spec/";
/** The type URIs the model serves or sends, written from the specifications (not taken from the VTI adapter). */
export const HCP_URI = {
  grantRequest: `${S}hcp/grants/request/0.1`,
  entriesCreate: `${S}hcp/entries/create/0.1`,
  entriesQuery: `${S}hcp/entries/query/0.1`,
  grantRevoke: `${S}hcp/grants/revoke/0.1`,
  grantRevoked: `${S}hcp/grants/revoked/0.1`,
  removalNotice: `${S}hcp/management-client/removal-notice/0.1`,
  fetchRequest: `${S}hcp/grants/fetch-request/0.1`,
  grantIssued: `${S}hcp/grants/issued/0.1`,
  grantRelinquish: `${S}hcp/grants/relinquish/0.1`,
  grantRenew: `${S}hcp/grants/renew/0.1`,
  grantElect: `${S}hcp/grants/elect/0.1`,
  grantList: `${S}hcp/grants/list/0.1`,
  grantReadOwn: `${S}hcp/grants/read-own/0.1`,
  mgmtClientSet: `${S}hcp/management-client/set/0.1`,
  nextStep: `${S}trust-task-next-step/0.1`,
  error: `${S}trust-task-error/0.6`,
  consentRequest: `${S}task-consent/request/0.1`,
  consentDecision: `${S}task-consent/decision/0.2`,
  discovery: `${S}trust-task-discovery/0.4`,
} as const;

/** The versions of each task family the model serves (the pinned latest, and the older ones the version ladder needs: grants/request 0.1 to 0.3, entries/create 0.1 and 0.2). */
export const HCP_SERVED: Readonly<Record<string, readonly string[]>> = {
  "hcp/grants/request": ["0.1", "0.2", "0.3"], "hcp/entries/create": ["0.1", "0.2"], "hcp/entries/query": ["0.1"], "hcp/grants/revoke": ["0.1"], "hcp/grants/revoked": ["0.1"],
  "hcp/grants/relinquish": ["0.1"], "hcp/grants/renew": ["0.1"], "hcp/grants/elect": ["0.1"], "hcp/grants/list": ["0.1"], "hcp/grants/read-own": ["0.1"],
  ...HCP_ENTRY_SERVED, ...HCP_AUDIT_SERVED, ...HCP_GOV_SERVED, ...HCP_TRANSFER_SERVED, ...HCP_SHARE_SERVED, ...HCP_FETCH_SERVED,
};
/** The Type URI of a served task at a version. */
export const hcpUri = (slug: string, version: string): string => `${S}${slug}/${version}`;
const TYPE_RE = /^https:\/\/trusttasks\.org\/spec\/(hcp\/[a-z-]+(?:\/[a-z-]+)?)\/(\d+\.\d+)(#response)?$/;
const KNOWN_FAMILIES = new Set(Object.keys(HCP_SERVED));

/** The one `message` every `permissionDenied` carries, whatever the reason (EQ/EC/RV Errors tables; GR Errors; SPEC 8.2.1: derived from the code, never from internal state). */
export const FIXED_DENIED_MESSAGE = "The request is not permitted.";
const INVALID_TOKEN_MESSAGE = "The access token is not valid.";
const HOUR_MS = 3_600_000;
const HCP_GOV_URI = (slug: string): string => hcpUri(slug, "0.1");

/** Deliberate defects of the model, each breaking one rule; a ceremony scenario or a model test must end `failed` / red for each (docs/40 section 3). */
/** The mutants added in tranche 6 (docs/47): each breaks one rule that depends on time. Probed in test/hcp-clock.test.ts, watched by HCP_BEHAVIOURAL_WATCH_T6. */
export const HCP_CLOCK_MUTANTS = {
  postApprovalWindowShort: "ends the post-approval window after ten minutes instead of an hour, so a resubmission 30 minutes after the response is refused (grants/request 0.3 After approval: within the hour the same grant and a new token)",
  electByHoldsForever: "keeps a persistent request awaiting the election after electBy has passed instead of issuing the grant temporary (grants/request 0.3 rule 7: when electBy passes with no election, the provider issues the grant temporary, election none)",
  electAfterClosedSucceeds: "answers an election that arrives after electBy otherwise than with electionClosed: it issues the grant the person chose, or says alreadyElected (grants/elect Errors: the request's electBy passed before the election arrived: electionClosed, the grant was issued temporary)",
  electClosesEarly: "closes the election an hour before electBy, so an election just before electBy is refused (grants/elect: the person may elect until electBy)",
  renewExpiredIssues: "issues a token on the renewal of a temporary grant that has expired instead of grantExpired (grants/renew, When a grant can be renewed: an expired temporary grant is grantExpired)",
  expiredTokenAccepted: "accepts the token of a grant whose expiresAt has passed (entries/query Errors: an expired token is hcp:invalidToken; a token never outlasts its grant)",
  expiredStatusActive: "shows a grant whose expiresAt has passed as active in the list (grants/list Request: status expired lists the grants that have expired)",
  revokeExpiredFails: "answers the revocation of an expired grant with an error instead of the empty response (grants/revoke Repeated requests: revoking an expired grant succeeds)",
  revokeExpiredRevokes: "marks an expired grant revoked, appends a grant.revoked event and sends a notice when it is revoked (grants/revoke Repeated requests: the status stays expired and no notice is sent)",
  noticeNotRetried: "sends a revocation notice once and never again when the client does not acknowledge it (grants/revoked Delivery rules, Retries: at least 5 attempts over at least one hour)",
  noticeRetriesTooFew: "gives up on an unacknowledged revocation notice after four attempts (grants/revoked Delivery rules, Retries: at least 5 attempts over at least one hour)",
  noticeRetriedAfterAck: "keeps retrying a revocation notice after the client acknowledged it (grants/revoked Delivery rules, Retries: until it receives an acknowledgement)",
  noticeAttemptNewNoticeId: "gives each retry of a revocation notice a new noticeId (grants/revoked Delivery rules, Retries: every attempt carries the notice's payload unchanged, so the same noticeId)",
  noticeAbandonNotRecorded: "records no revocation.notified event when it abandons a notice that was never acknowledged (grants/revoked Delivery rules, Audit: recorded on the first acknowledgement or when it abandons delivery)",
  noticeRetriedPast24h: "keeps making delivery attempts more than 24 hours after the notice's first attempt (grants/revoked Delivery rules, Retries: no attempt more than 24 hours after the first)",
  auditCursorShortLived: "stops accepting an audit cursor 60 seconds after it issued it (audit/read Rules carried from HCP, Cursors: opaque, valid for at least 300 seconds)",
  transferNeverExpires: "keeps serving a transfer after its expiresAt has passed (export/initiate Chunked transfer, Life and cleanup: a transfer ends at its expiresAt and its later tasks are refused)",
} as const;
export const HCP_CLOCK_MUTANT_IDS = Object.keys(HCP_CLOCK_MUTANTS) as (keyof typeof HCP_CLOCK_MUTANTS)[];
export const HCP_PROVIDER_MUTANTS = {
  grantWithoutHold: "answers a new grant request with the grant at once, without asking the person (GR rule 1, SPEC 8.6 a hold is a next step)",
  holdAsError: "answers a held request with an error instead of a next step (GR rule 1: MUST NOT answer it with an error response)",
  reAskPerson: "puts a second request to the person when a held thread is resubmitted (GR rule 4)",
  resubmitDifferentAccepted: "accepts a resubmission whose payload differs from the held request instead of malformedRequest (GR rule 4, Errors)",
  anyIssuerCollects: "answers a document on a held thread from an issuer other than the held request's (GR rule 3)",
  decisionFromAnyone: "accepts the person's decision from a sender that is not the Management Client (SPEC 4.13.3 rule 2)",
  declinedStillGrants: "issues the grant although the person declined (GR rule 6, Errors; SPEC 4.13.3 rule 2)",
  declineAsNextStep: "answers the resubmission after a decline with a further next step instead of permissionDenied (GR Errors; SPEC 8.6)",
  holdNeverExpires: "never ends a hold when its lifetime passes (GR rule 6; SPEC 4.13.3 rule 5)",
  secondGrantOnResubmit: "issues a second grant to a resubmission after approval, within the hour (GR After approval)",
  resubmitAfterRevokeIssuesToken: "issues a token to a resubmission after the grant was revoked (GR After approval: refused, no token)",
  noPostApprovalWindow: "answers a resubmission with a response however long after the first response (GR After approval, after that hour: permissionDenied)",
  unknownTokenAccepted: "answers a query that presents a token it never issued (EQ Authorization: the token must be valid)",
  revokedTokenStillWorks: "keeps honouring the token of a revoked grant (RV Revocation rules, Immediate; EQ question 2)",
  tokenNotBound: "accepts a token presented by a client other than the one it was issued to (EQ The access token, token binding; question 22)",
  scopeNotEnforced: "answers a query whose purpose or categories the grant does not cover (EQ Authorization; HCP 5.2.1)",
  noProofRequired: "answers a request that carries no proof (SPEC 4.7, 7.2 item 10; EQ question 53)",
  anyoneMayCreate: "accepts an entry written by a sender that is not the enrolled Management Client and holds no token (EC Authorization, question 56)",
  anyoneMayRevoke: "revokes a grant for a sender that is not the enrolled Management Client (RV Authorization; HCP 6.1.9)",
  revokeUnknownSucceeds: "answers the revocation of a grant it does not know with the empty response instead of permissionDenied (RV Repeated requests, question 15)",
  noNotice: "sends no hcp/grants/revoked notice although the client was disclosed context (RV Revocation rules; RN Delivery rules, When a notice is sent)",
  noticeWithoutDisclosure: "sends the notice although the client was never disclosed any entry (RN Delivery rules, When a notice is sent: only if the client holds entries)",
  noticeOnRepeat: "sends a second notice when an already-revoked grant is revoked again (RV Repeated requests: no second notice)",
  // ---- tranche 1 (docs/42): the grant lifecycle beyond the first five tasks ----
  servesOtherVersion: "answers a version of a task it does not serve as if it were the version it serves, instead of unsupportedVersion (framework: a provider never serves a different version silently; census X-16)",
  noManagementClientCheck: "holds a 0.3 request although no Management Client is configured, instead of refusing it at once with managementClientNotConfigured (grants/request 0.3 rule 8)",
  persistentGrantAtApproval: "issues the grant when the person approves a persistent request, before any election (grants/elect Persistence; grants/request 0.3 rule 7)",
  createPurposeOptional: "accepts an entries/create 0.2 request that names no purpose (entries/create 0.2: purpose is REQUIRED)",
  createPurposeNotApproved: "accepts an entries/create under a token for a purpose the covering grant does not approve (entries/create 0.2 Authorization, HCP 6.1.5.2)",
  electAnyone: "accepts an election from a sender that is not the enrolled Management Client (grants/elect Errors)",
  electRepeatAccepted: "answers a second election for the same request with a success instead of alreadyElected (grants/elect Errors)",
  electNotAwaitingSucceeds: "answers an election for a thread that awaits none with a success instead of notAwaiting (grants/elect Errors)",
  relinquishAnyGrant: "relinquishes a grant other than the one the token was issued under (grants/relinquish Authorization, HCP 5.2.7)",
  relinquishKeepsGrant: "answers a relinquishment but leaves the grant and its token in force (grants/relinquish: relinquishment is a revocation)",
  relinquishSendsNotice: "sends the client an hcp/grants/revoked notice for its own relinquishment (grants/revoked: no notice for a client's own relinquishment)",
  renewAnyIssuer: "renews a grant for a sender other than the client the grant was issued to (grants/renew Authorization)",
  renewRevokedIssues: "issues a token on renewal of a revoked or relinquished grant instead of grantRevoked (grants/renew, When a grant can be renewed, rule 1)",
  renewOutlastsGrant: "issues a renewed token that outlasts the grant's expiresAt (grants/renew: a token never outlasts the grant)",
  listAnyCaller: "lists the grants for a caller that is neither the Management Client nor a token holder (grants/list Authorization)",
  listCrossClient: "lists every client's grants to a Context Client token holder, not only its own (grants/list: no cross-client disclosure)",
  readOwnAnyClient: "answers read-own to a client other than the one the token was issued to (grants/read-own Authorization; token binding, question 22)",
  contextTokenMayRevoke: "lets a Context Client revoke its own grant with its access token on grants/revoke (grants/revoke Authorization: a Management Client's task; a Context Client token is permissionDenied)",
  readGrantMayWrite: "accepts an entries/create under a token whose grant authorizes read only, for a category the grant does not let the caller write (entries/create Authorization)",
  repeatRevokeFails: "answers a repeat revocation of an already-revoked grant with an error instead of the empty response (grants/revoke Repeated requests)",
  permissionMessageVaries: "puts the reason into the permissionDenied message (SPEC 8.2.1; Errors tables: one fixed message whatever the reason)",
  // ---- tranche 2 (docs/43): the entries/* tasks, defined with their rules in hcp-entries.ts ----
  ...HCP_ENTRY_MUTANTS,
  // ---- tranche 3 (docs/44): the audit log, the disclosure summary, what grants/list and read-own show, discovery and duplicate delivery ----
  ...HCP_AUDIT_MUTANTS,
  discoveryOmitsServed: "leaves a task version it serves out of its trust-task-discovery answer (census X-17: the provider advertises the tasks it serves through trust-task-discovery, exact versions; grants/list 0.1 Conformance)",
  discoveryAdvertisesUnserved: "advertises a version of a task family that it does not serve (census X-17: exact versions; a provider never serves another version silently)",
  listStatusIgnored: "lists grants of every status whatever the status asked for (grants/list 0.1 Request: status lists only grants with that status, absent means active)",
  listClientNameIsId: "names the client of a listed grant by its opaque identifier (grants/list 0.1 Rules carried from HCP, A recognizable name: client.name MUST be a name the person can recognize)",
  readOwnNoDirectives: "leaves the directives out of a read-own answer (grants/read-own 0.1 Response: directives is present, empty when none applies; question 42)",
  renewIssuesSecondGrant: "answers a renewal with a token under a second grant instead of the same grant (grants/renew 0.1 Rules: a renewal gets a token under the same grant; nothing else changes)",
  // ---- tranche 4 (docs/45): the governance tasks, defined with their rules in hcp-governance.ts ----
  ...HCP_GOV_MUTANTS,
  ...HCP_RN_MUTANTS,
  // ---- tranche 5 (docs/46): export, import and the chunked transfer, defined with their rules in hcp-transfer.ts ----
  ...HCP_TRANSFER_MUTANTS,
  // ---- tranche 6 (docs/47): the rules that need a moving clock (the test clock, capability hcpTestClock) ----
  ...HCP_CLOCK_MUTANTS,
  // ---- tranche 7 (docs/48): the four families a single scan reaches (shares/report here, defined with its rules in hcp-onescan.ts) ----
  ...HCP_SHARE_MUTANTS,
  ...HCP_FETCH_MUTANTS,
  duplicateReexecuted: "executes a re-delivered document again instead of answering it with the original response (SPEC 7.2 item 11; entries/query 0.1 question 4: a re-delivered document with the same id and content is not executed twice)",
} as const;
export type HcpProviderMutant = keyof typeof HCP_PROVIDER_MUTANTS;
/**
 * The mutants each tranche 6 BH-HCP scenario (BH-HCP-153 onward, the rules that need a moving clock, docs/47) ends `failed` for. The generator writes this into the scenario's citations and
 * test/hcp-behavioural-clock.test.ts runs every pair; a probe per mutant in test/hcp-clock.test.ts shows the mutant breaks its rule on its own. A mutant not listed here (noticeRetriedPast24h)
 * needs the time of each attempt, which a scenario cannot compare with the first attempt's.
 */
export const HCP_BEHAVIOURAL_WATCH_T6: Readonly<Record<string, readonly HcpProviderMutant[]>> = {
  "BH-HCP-153": ["holdNeverExpires"], "BH-HCP-154": ["noPostApprovalWindow", "postApprovalWindowShort", "secondGrantOnResubmit"], "BH-HCP-155": ["electAfterClosedSucceeds"],
  "BH-HCP-156": ["electClosesEarly"], "BH-HCP-157": ["expiredTokenAccepted", "expiredStatusActive"], "BH-HCP-158": ["renewExpiredIssues"], "BH-HCP-159": ["renewOutlastsGrant"],
  "BH-HCP-160": ["revokeExpiredFails", "revokeExpiredRevokes"], "BH-HCP-161": ["auditCursorShortLived"], "BH-HCP-162": ["transferNeverExpires"],
  "BH-HCP-163": ["noticeNotRetried", "noticeRetriesTooFew", "noticeAttemptNewNoticeId"], "BH-HCP-164": ["noticeRetriedAfterAck"], "BH-HCP-165": ["noticeAbandonNotRecorded", "noticeNotRetried"], "BH-HCP-166": ["electByHoldsForever", "electAfterClosedSucceeds"],
};
/**
 * The mutants each tranche 7 BH-HCP scenario (BH-HCP-167 onward, the families a single scan reaches, docs/48) ends `failed` for. The generator writes this into the scenario's citations and
 * test/hcp-behavioural-onescan.test.ts runs every pair; a probe per mutant in test/hcp-onescan.test.ts shows the mutant breaks its rule on a single request. A mutant not listed here needs
 * what a scenario cannot compare (the log's entry names across the report's refs, the log's initiator) and is caught by its model probe only.
 */
export const HCP_BEHAVIOURAL_WATCH_T7: Readonly<Record<string, readonly HcpProviderMutant[]>> = {
  "BH-HCP-167": ["shareNotRecordedWhenRefused", "shareRefusedRecordedPermitted", "shareRefusedAnswersOk", "shareNeedsNoOnwardSharing"], "BH-HCP-168": ["shareDomainNotChecked"], "BH-HCP-169": ["sharePurposeNotChecked"],
  "BH-HCP-170": ["shareUnknownRefAllowed"], "BH-HCP-171": ["shareNotRecordedWhenAllowed"], "BH-HCP-172": ["tokenNotBound"], "BH-HCP-173": ["revokedTokenStillWorks"],
  "BH-HCP-174": ["rnNoNotice", "rnNotToRequester", "rnNoticeIdPerRecipient", "rnCancelledByOnRequested"], "BH-HCP-175": ["rnNoNoticeOnCancel", "rnCancelledByMissing", "rnNoticeIdReused"],
  "BH-HCP-176": ["rnNoNoticeOnApplied", "rnRemovalNotApplied", "rnNotToTarget"], "BH-HCP-177": ["rnNoNoticeOnHeld"],
  "BH-HCP-178": ["fetchAnyone"], "BH-HCP-179": ["fetchSitePeerDidOptional"], "BH-HCP-180": ["fetchAmbiguousHeld"], "BH-HCP-181": ["fetchNotFetchedNotRetryable"],
  "BH-HCP-182": ["fetchResponseCarriesGrant", "fetchNextStepToSite", "issuedNotPushed", "issuedToManagementClient"], "BH-HCP-183": ["fetchHandedOverTwice"],
  "BH-HCP-184": ["fetchIssuerNotChecked"], "BH-HCP-185": ["fetchRecipientNotChecked"], "BH-HCP-186": ["fetchProofNotChecked"], "BH-HCP-187": ["issuedOnDecline"],
};
/** The mutants added in tranche 7 (docs/48): the share report's, the removal notice's and the fetch-request and grant-issued rules'. Probed in test/hcp-onescan.test.ts, test/hcp-removal-notice.test.ts and test/hcp-fetch.test.ts. */
export const HCP_T7_MUTANT_IDS: readonly string[] = [...Object.keys(HCP_SHARE_MUTANTS), ...Object.keys(HCP_RN_MUTANTS), ...Object.keys(HCP_FETCH_MUTANTS)];
/** The mutants added in tranche 5 (docs/46): the export, import and transfer engine's (hcp-transfer.ts). Probed in test/hcp-transfer.test.ts, watched by HCP_BEHAVIOURAL_WATCH_T5. */
export const HCP_T5_MUTANT_IDS: readonly HcpTransferMutant[] = HCP_TRANSFER_MUTANT_IDS;
/** The mutants added in tranche 4 (docs/45): the governance engine's (hcp-governance.ts). Probed in test/hcp-governance.test.ts, watched by HCP_BEHAVIOURAL_WATCH_T4. */
export const HCP_T4_MUTANT_IDS: typeof HCP_GOV_MUTANT_IDS = HCP_GOV_MUTANT_IDS;
/** The mutants added in tranche 3 (docs/44): the audit ones (hcp-audit.ts) and the discovery, list, read-own, renew and duplicate ones. Probed in test/hcp-audit.test.ts, watched by HCP_BEHAVIOURAL_WATCH_T3. */
export const HCP_T3_PROVIDER_MUTANT_IDS = ["discoveryOmitsServed", "discoveryAdvertisesUnserved", "listStatusIgnored", "listClientNameIsId", "readOwnNoDirectives", "renewIssuesSecondGrant", "duplicateReexecuted"] as const satisfies readonly HcpProviderMutant[];
export type HcpT3Mutant = HcpAuditMutant | (typeof HCP_T3_PROVIDER_MUTANT_IDS)[number];
export const HCP_T3_MUTANT_IDS: readonly HcpT3Mutant[] = [...HCP_AUDIT_MUTANT_IDS, ...HCP_T3_PROVIDER_MUTANT_IDS];
/** The mutants added for the grant lifecycle (docs/42): probed in test/hcp-lifecycle.test.ts and watched by the BH-HCP scenarios in HCP_BEHAVIOURAL_WATCH. */
export const HCP_LIFECYCLE_MUTANT_IDS = [
  "servesOtherVersion", "noManagementClientCheck", "persistentGrantAtApproval", "createPurposeOptional", "createPurposeNotApproved", "electAnyone", "electRepeatAccepted", "electNotAwaitingSucceeds",
  "relinquishAnyGrant", "relinquishKeepsGrant", "relinquishSendsNotice", "renewAnyIssuer", "renewRevokedIssues", "renewOutlastsGrant", "listAnyCaller", "listCrossClient", "readOwnAnyClient", "repeatRevokeFails", "contextTokenMayRevoke", "readGrantMayWrite",
] as const satisfies readonly HcpProviderMutant[];
export type HcpLifecycleMutant = (typeof HCP_LIFECYCLE_MUTANT_IDS)[number];
export const HCP_PROVIDER_MUTANT_IDS = Object.keys(HCP_PROVIDER_MUTANTS) as HcpProviderMutant[];

/**
 * The mutants each FC-HCP scenario ends `failed` for (docs/40 section 3). The generator writes this into the scenario's citations and test/hcp-oracle.test.ts
 * runs every pair, so the table is checked and cannot drift. Mutants not listed here are caught by the model tests (test/hcp-oracle.test.ts), because no ceremony
 * step probes their rule (for example a wrong sender or an out-of-scope purpose).
 */
export const HCP_CEREMONY_WATCH: Readonly<Record<string, readonly HcpProviderMutant[]>> = {
  // every scenario starts with the held request, so a provider that does not hold fails all six
  "FC-HCP-001": ["grantWithoutHold", "holdAsError"],
  "FC-HCP-002": ["grantWithoutHold", "holdAsError"],
  "FC-HCP-003": ["grantWithoutHold", "holdAsError"],
  "FC-HCP-004": ["grantWithoutHold", "holdAsError", "revokedTokenStillWorks"],
  "FC-HCP-005": ["grantWithoutHold", "holdAsError", "noNotice"],
  "FC-HCP-006": ["grantWithoutHold", "holdAsError", "declinedStillGrants", "declineAsNextStep"],
};

/**
 * The mutants each BH-HCP scenario ends `failed` for (docs/42). The generator writes this into the scenario's citations and test/hcp-behavioural.test.ts runs every
 * pair. A lifecycle mutant not listed here (relinquishAnyGrant, renewOutlastsGrant, listCrossClient) needs a second client or a clock the ceremony harness has not
 * got, so a model probe in test/hcp-lifecycle.test.ts catches it.
 */
export const HCP_BEHAVIOURAL_WATCH: Readonly<Record<string, readonly HcpProviderMutant[]>> = {
  "BH-HCP-001": ["anyoneMayRevoke"], "BH-HCP-002": ["contextTokenMayRevoke"], "BH-HCP-003": ["revokeUnknownSucceeds"], "BH-HCP-004": ["noticeOnRepeat", "repeatRevokeFails"],
  "BH-HCP-005": ["tokenNotBound"], "BH-HCP-006": ["scopeNotEnforced"], "BH-HCP-007": ["permissionMessageVaries"], "BH-HCP-008": ["revokedTokenStillWorks"],
  "BH-HCP-009": ["readGrantMayWrite"], "BH-HCP-010": ["createPurposeNotApproved"], "BH-HCP-011": ["anyoneMayCreate"], "BH-HCP-012": ["createPurposeOptional"],
  "BH-HCP-013": ["resubmitDifferentAccepted"], "BH-HCP-014": ["secondGrantOnResubmit"], "BH-HCP-015": ["relinquishKeepsGrant", "relinquishSendsNotice"], "BH-HCP-016": ["tokenNotBound"],
  "BH-HCP-017": ["renewAnyIssuer"], "BH-HCP-018": ["renewRevokedIssues"], "BH-HCP-019": ["electAnyone", "persistentGrantAtApproval"], "BH-HCP-020": ["electRepeatAccepted", "electNotAwaitingSucceeds"],
  "BH-HCP-021": ["noManagementClientCheck"], "BH-HCP-022": ["servesOtherVersion"], "BH-HCP-023": ["listAnyCaller"], "BH-HCP-024": ["readOwnAnyClient"],
};

/**
 * The mutants each tranche 2 BH-HCP scenario (BH-HCP-025 onward, the entries/* tasks, docs/43) ends `failed` for. The generator writes this into the scenario's citations and
 * test/hcp-behavioural-entries.test.ts runs every pair; a probe per mutant in test/hcp-entries.test.ts shows the mutant breaks its rule on a single request.
 */
export const HCP_BEHAVIOURAL_WATCH_T2: Readonly<Record<string, readonly HcpProviderMutant[]>> = {
  "BH-HCP-025": ["createConfidenceUnchecked"], "BH-HCP-026": ["createPermittedPurposesAccepted"], "BH-HCP-027": ["directivesOmitted", "disclosureLeaksId"], "BH-HCP-028": ["directivesOmitted", "disclosureLeaksId"],
  "BH-HCP-029": ["maxEntriesIgnored"], "BH-HCP-030": ["namingNotExclusive"], "BH-HCP-031": ["contextClientMayNameById"], "BH-HCP-032": ["getPurposeOptional"],
  "BH-HCP-033": ["getPurposeNotApproved", "getMessageVaries"], "BH-HCP-034": ["mcGetReturnsDisclosure", "mcDirectivesNotNull"], "BH-HCP-035": ["reviseNoVersionCheck", "revisePartialMerge", "reviseKeepsVersion"],
  "BH-HCP-036": ["namingNotExclusive", "contextClientMayNameById"], "BH-HCP-037": ["reviseNoWriteScope"], "BH-HCP-038": ["reviseKeepsVersion", "disclosureLeaksId"], "BH-HCP-039": ["revisePurposeOptional"],
  "BH-HCP-040": ["reviseRejectedAllowed"], "BH-HCP-041": ["withdrawKeepsActive", "withdrawHardDeletes", "mcGetActiveOnly", "withdrawnStillDisclosed"], "BH-HCP-042": ["withdrawRepeatFails"],
  "BH-HCP-043": ["withdrawReturnsId", "contextClientMayNameById", "getNotActiveDisclosed"], "BH-HCP-044": ["withdrawNoWriteScope"], "BH-HCP-045": ["withdrawPurposeOptional"],
  "BH-HCP-046": ["confirmAnyone"], "BH-HCP-047": ["hardDeleteAnyone"], "BH-HCP-048": ["restrictAnyone"], "BH-HCP-049": ["setCategoriesAnyone"], "BH-HCP-050": ["confirmNoVersionCheck"],
  "BH-HCP-051": ["restrictNoVersionCheck"], "BH-HCP-052": ["setCategoriesNoVersionCheck"], "BH-HCP-053": ["confirmAppendsNothing"], "BH-HCP-054": ["rejectKeepsActive", "withdrawnStillDisclosed"],
  "BH-HCP-055": ["hardDeleteKeepsEntry", "hardDeleteRepeatSucceeds"], "BH-HCP-056": ["hardDeleteKeepsEntry", "hardDeleteActiveOnly"], "BH-HCP-057": ["restrictIgnored", "restrictEmptyAsNull", "restrictNullKeepsNarrowing"],
  "BH-HCP-058": ["restrictWidensGrant"], "BH-HCP-059": ["setCategoriesAppends", "categoryChangeIgnored"],
};

/**
 * The mutants each tranche 3 BH-HCP scenario (BH-HCP-060 onward, audit/read, disclosures/summary, grants list and read-own read-back, discovery and cross-version, docs/44) ends `failed` for.
 * The generator writes this into the scenario's citations and test/hcp-behavioural-audit.test.ts runs every pair; a probe per mutant in test/hcp-audit.test.ts shows the mutant breaks its rule on a single request.
 */
export const HCP_BEHAVIOURAL_WATCH_T3: Readonly<Record<string, readonly HcpProviderMutant[]>> = {
  "BH-HCP-060": ["auditContextTokenAllowed"], "BH-HCP-061": ["auditAnyone"], "BH-HCP-062": ["auditSkipsGrantIssued"], "BH-HCP-063": ["auditOmitsNulls"], "BH-HCP-064": ["auditSkipsCreated", "auditSkipsRead"],
  "BH-HCP-065": ["auditRetrievalIdMismatch", "auditLogsRef", "auditRecordsQueryText"], "BH-HCP-066": ["auditSkipsRevoked", "auditRepeatRevokeAppends"], "BH-HCP-067": ["auditRelinquishByManager", "auditSkipsRevoked"],
  "BH-HCP-068": ["auditReadAppends"], "BH-HCP-069": ["auditSkipsRevisedWithdrawn"], "BH-HCP-070": ["auditEventTypeIgnored", "auditFilterEmptyIsError"], "BH-HCP-071": ["auditCategoryIgnored", "auditClientIgnored"],
  "BH-HCP-072": ["auditLimitIgnored", "auditNewestFirst", "auditCursorRepeatsPage", "auditLastPageCursorNull", "auditCursorAlwaysPresent"], "BH-HCP-073": ["auditAnyCursor"], "BH-HCP-074": ["auditRangeIgnored"],
  "BH-HCP-075": ["duplicateReexecuted"], "BH-HCP-076": ["summaryContextTokenAllowed"], "BH-HCP-077": ["summaryAnyone"], "BH-HCP-078": ["summaryClientsWithoutDisclosure", "summaryNoticeOnActive", "summaryCountsWrong"],
  "BH-HCP-079": ["summaryNoNotice", "summaryStatusStale", "summaryNoticeNeverAcknowledged", "summaryNotificationStale"], "BH-HCP-080": ["auditSkipsNotified"], "BH-HCP-081": ["summaryFilterIgnored", "summaryAnyCursor"],
  "BH-HCP-082": ["listStatusIgnored", "listClientNameIsId"], "BH-HCP-083": ["listCrossClient"], "BH-HCP-084": ["readOwnNoDirectives", "renewIssuesSecondGrant"], "BH-HCP-085": ["relinquishKeepsGrant"],
  "BH-HCP-086": ["discoveryOmitsServed", "discoveryAdvertisesUnserved"], "BH-HCP-087": ["servesOtherVersion"], "BH-HCP-088": ["summaryVersionNotEchoed"],
};

/**
 * The mutant that ends BH-HCP-188 failed (docs/44): the exact-equal audit range of BH-HCP-074, a CLARIFY row numbered after tranche 7 so no id moves. test/hcp-behavioural-audit.test.ts runs the pair.
 */
export const HCP_BEHAVIOURAL_WATCH_T8: Readonly<Record<string, readonly HcpProviderMutant[]>> = {
  "BH-HCP-188": ["auditRangeExclusive"],
};

/**
 * The mutants each tranche 4 BH-HCP scenario (BH-HCP-089 onward, the governance tasks, docs/45) ends `failed` for. The generator writes this into the scenario's citations and
 * test/hcp-behavioural-governance.test.ts runs every pair; a probe per mutant in test/hcp-governance.test.ts shows the mutant breaks its rule on a single request. A mutant not listed here
 * (mcSetAnyone, mcSetByUnlisted) needs a second administrator or a state the harness cannot reach, so only its model probe catches it.
 */
export const HCP_BEHAVIOURAL_WATCH_T4: Readonly<Record<string, readonly HcpProviderMutant[]>> = {
  "BH-HCP-089": ["directiveSetAnyone", "directiveListAnyone", "directiveRemoveAnyone"], "BH-HCP-090": ["ruleSetAnyone", "ruleListAnyone", "ruleRemoveAnyone"], "BH-HCP-091": ["governanceTokenAuthorizes"],
  "BH-HCP-092": ["directiveNotStored", "directiveSetByWrong", "directiveRemoveKeeps"], "BH-HCP-093": ["ruleNotStored", "ruleEffectNotDeny", "ruleRemoveKeeps"], "BH-HCP-094": ["directiveRemoveUnknownOk"],
  "BH-HCP-095": ["ruleRemoveUnknownOk"], "BH-HCP-096": ["ruleNeitherAccepted"], "BH-HCP-097": ["directiveNotDelivered", "directiveCategoryIgnored"], "BH-HCP-098": ["directiveNotInReadOwn", "directiveRemovedStillDelivered"],
  "BH-HCP-099": ["auditSkipsDirectiveSet", "auditSkipsDirectiveRemoved", "auditSkipsRuleSet", "auditSkipsRuleRemoved"], "BH-HCP-100": ["duplicateReexecuted"],
  "BH-HCP-101": ["csGetAnyone", "csSetAnyone"], "BH-HCP-102": ["csTooManyAccepted", "csUnknownContextAccepted"], "BH-HCP-103": ["csSameSettingChanged"],
  "BH-HCP-104": ["csPreviousOmitted", "csClearKeepsEntries", "csClearedCreateAllowed"], "BH-HCP-105": ["mcGetAnyone", "mcSetAnyone"], "BH-HCP-106": ["mcGetSourceWrong"],
  "BH-HCP-107": ["mcSetIgnoresConfig", "mcMixedMembersAccepted"], "BH-HCP-108": ["mcSameValueChanged", "mcNotEligibleAccepted"], "BH-HCP-109": ["mcLastKeyRemoved", "mcPrimaryNotListedAccepted", "mcCancelNothingAccepted"],
  "BH-HCP-110": ["dlgListAnyone"], "BH-HCP-111": ["dlgEndAnyone", "dlgEndUnknownOk", "dlgSubjectEndsAny"],
  "BH-HCP-112": ["dlgEndKeepsGrants", "dlgEndNoNotice", "dlgNoticeReasonWrong", "dlgEndNoAudit", "dlgEndedReasonWrong", "dlgListIgnoresStatus", "dlgListHidesEnded"],
  "BH-HCP-113": ["auditSkipsConfirmed", "auditSkipsHardDeleted", "auditSkipsRestricted", "auditSkipsRecategorized"], "BH-HCP-114": ["csClearDeletes"], "BH-HCP-115": ["csDuplicatePrefixAccepted", "csFallbackExcludedAccepted"],
};

/**
 * The mutants each tranche 5 BH-HCP scenario (BH-HCP-116 onward, export, import and the chunked transfer, docs/46) ends `failed` for. The generator writes this into the scenario's citations and
 * test/hcp-behavioural-transfer.test.ts runs every pair; a probe per mutant in test/hcp-transfer.test.ts shows the mutant breaks its rule on a single request. A mutant not listed here
 * (putLengthUnchecked, endRepeatFails, exportTooLargeStages, exportTooLargeEvent) needs a manifest the harness cannot lie about, a refusal the specification leaves to the provider, or an export of the provider's size limit (class E), so only its model probe catches it.
 */
export const HCP_BEHAVIOURAL_WATCH_T5: Readonly<Record<string, readonly HcpProviderMutant[]>> = {
  "BH-HCP-116": ["exportAnyone", "exportInitiateAnyone", "importAnyone", "importInitiateAnyone"], "BH-HCP-117": ["transferTokenAuthorizes"],
  "BH-HCP-118": ["exportOmitsDeleted", "exportOptionsOmitted", "exportVersionsUnasked", "exportAuditUnasked"], "BH-HCP-119": ["exportExcludeDeletedIgnored"], "BH-HCP-120": ["exportKeepsErased"],
  "BH-HCP-121": ["exportOmitsRules", "exportOmitsDirectives", "exportOmitsDelegations"], "BH-HCP-122": ["exportVersionsOmitted"], "BH-HCP-123": ["exportAuditOmitted"], "BH-HCP-124": ["exportNoEvent"],
  "BH-HCP-125": ["descriptorCountWrong", "descriptorShaWrong", "chunkDigestWrong", "maxChunkSizeIgnored", "exportEventPerChunk"], "BH-HCP-126": ["getChunkConsumes", "getChunkOutOfRangeServed", "getChunkDigestWrong"],
  "BH-HCP-127": ["unknownBundleDistinct", "wrongKindServed"], "BH-HCP-128": ["endKeepsServing"], "BH-HCP-129": ["hardDeleteKeepsTransfer"],
  "BH-HCP-130": ["authorityNotChecked"], "BH-HCP-131": ["laterTaskSchemaSkipped"], "BH-HCP-132": ["importNoEvent", "importOutcomeCountWrong"], "BH-HCP-133": ["importRewritesProvenance"],
  "BH-HCP-134": ["importDryRunChanges", "importDryRunAudits"], "BH-HCP-135": ["importOverwrites", "importRejectionDiscloses"], "BH-HCP-136": ["importDuplicateNotSkipped"], "BH-HCP-137": ["importReinstatesDeleted"],
  "BH-HCP-138": ["importCategoryMapIgnored", "importNoRecategorizedEvent"], "BH-HCP-139": ["importRulesNotApplied", "importDirectivesNotApplied"], "BH-HCP-140": ["importEstablishesDelegations"], "BH-HCP-141": ["importPartial"],
  "BH-HCP-142": ["importNoEvent", "importDuplicateNotSkipped"], "BH-HCP-143": ["putRepeatFails", "putRemainingWrong", "finalizeResultNotStaged"], "BH-HCP-144": ["finalizeIncompleteRuns", "finalizeDigestBeforeIncomplete"],
  "BH-HCP-145": ["putDigestUnchecked", "putOutOfRangeAccepted"], "BH-HCP-146": ["finalizeShaUnchecked"], "BH-HCP-147": ["manifestNotChecked"], "BH-HCP-148": ["finalizeTwice"], "BH-HCP-149": ["finalizeIgnoresOptions"],
  "BH-HCP-150": ["wrongKindServed"], "BH-HCP-151": ["finalizeRefusalKeepsTransfer"], "BH-HCP-152": ["bindingNotChecked", "endBindingNotChecked", "unknownBundleDistinct"],
};

/** What the provider has to put on an actor's carrier on its own (a consent request to the Management Client, a revocation notice to the client). */
export interface Push { to: string; doc: Doc }
export interface Handled { reply: Doc | null; push: Push[] }
export interface ModelOptions {
  did: string;
  signer: Ed25519Signer;
  /** Public keys of the actors' verification methods (the registry the provider verifies proofs against). */
  resolve: KeyResolver;
  mutants?: readonly string[];
  now?: () => number;
  /** How long a hold lasts before the policy denies (provider policy, GR rule 6). Default ten minutes. */
  holdLifetimeMs?: number;
}

interface Hold {
  thread: string; issuer: string; payload: Doc; createdAt: number;
  state: "pending" | "awaitingElection" | "approved" | "declined" | "granted" | "expired";
  ver: string; grantType: "temporary" | "persistent"; electBy: number;
  /** How the person's election ended (grants/request 0.3 `election`): set once, by an election or by `electBy` passing. */
  election?: "persistent" | "declined" | "none";
  consent: { challenge: string; digest: string; thread: string };
  grantId?: string; respondedAt?: number;
  /** The site whose request the provider fetched (grants/fetch-request): the grant is pushed to it. */
  fetchedFrom?: string;
}
interface Grant { grantId: string; client: string; access: Doc[]; categories: Set<string>; purposes: Set<string>; expiresAt: number | null; grantType: "temporary" | "persistent"; status: "active" | "revoked" | "expired"; tokens: Set<string>; thread: string; delegationId?: string }

const isObj = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (isObj(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]));
  return v;
}
const iso = (ms: number): string => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");
const uuid = (): string => { const h = randomBytes(16).toString("hex"); return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };

export class HcpProviderModel {
  readonly did: string;
  private readonly signer: Ed25519Signer;
  private readonly resolve: KeyResolver;
  private readonly mutants: ReadonlySet<string>;
  private readonly now: () => number;
  private readonly holdLifetimeMs: number;
  private readonly clients = new Set<string>();
  private managementClient: string | null = null;
  private readonly holds = new Map<string, Hold>();
  private readonly grants = new Map<string, Grant>();
  private readonly tokens = new Map<string, string>();
  /** The entry store and the entries/* tasks (hcp-entries.ts). */
  private readonly ent: HcpEntryEngine;
  /** Grants a context entry was disclosed under (the notice is owed for these), with the client it went to. */
  private readonly disclosed = new Map<string, number>();
  private readonly notices = new Map<string, { grantId: string; client: string; acknowledged: boolean; sentAt: number; attempts: number; abandoned: boolean; reason?: string; revokedAt: string }>();
  /** The audit log and the tasks that read it (hcp-audit.ts). */
  private readonly aud: HcpAuditEngine;
  /** The governance tasks (hcp-governance.ts). */
  private readonly gov: HcpGovernanceEngine;
  /** The export, import and chunked transfer tasks (hcp-transfer.ts). */
  private readonly xfr: HcpTransferEngine;
  /** The administrators of the provider unrestricted in scope (the deployment's: the harness's Management Client is one). */
  private readonly adminSet = new Set<string>();
  /** The documents already executed, by id, with the original answer (SPEC 7.2 item 11: a re-delivered document with the same id and content is answered with the original and not executed again). */
  private readonly seen = new Map<string, { doc: string; reply: Doc | null }>();
  private readonly clientNames = new Map<string, string>();
  private readonly grantIssuedAt = new Map<string, number>();
  private seq = 0;
  /** Everything the model received and sent, for tests and for the oracle's transcript. */
  readonly log: { in: Doc[]; out: Doc[] } = { in: [], out: [] };

  constructor(o: ModelOptions) {
    this.did = o.did; this.signer = o.signer; this.resolve = o.resolve;
    this.mutants = new Set(o.mutants ?? []);
    this.now = o.now ?? Date.now;
    this.holdLifetimeMs = o.holdLifetimeMs ?? 600_000;
    this.ent = new HcpEntryEngine({
      has: (id) => this.mutants.has(id), now: () => this.now(), uri: hcpUri, answer: (r, t, p) => this.answer(r, t, p), error: (r, c, m, rt, d) => this.error(r, c, m, rt, d),
      denied: (r, why) => this.denied(r, why), malformed: (r) => this.malformed(r), payloadOk: (r, u) => this.payloadOk(r, u), grantOfToken: (r, t) => this.grantOfToken(r, t),
      isManagementClient: (did) => did === this.managementClient, disclosedUnder: (g, n) => { this.disclosed.set(g, (this.disclosed.get(g) ?? 0) + n); },
      audit: (e) => this.aud.append(e), erased: (id) => this.xfr.onHardDelete(id),
    });
    this.aud = new HcpAuditEngine({
      has: (id) => this.mutants.has(id), now: () => this.now(), uri: hcpUri, providerId: () => this.did, answer: (r, t, p) => this.answer(r, t, p), error: (r, c, m, rt, d) => this.error(r, c, m, rt, d),
      denied: (r, why) => this.denied(r, why), malformed: (r) => this.malformed(r), payloadOk: (r, u) => this.payloadOk(r, u),
      tokenCheck: (r, t) => { const g = this.grantOfToken(r, t); return "grantId" in g ? "grant" : g; }, isManagementClient: (did) => did === this.managementClient,
      grantInfo: (id) => { const g = this.grants.get(id); return g === undefined ? undefined : { client: g.client, clientName: this.clientName(g.client), status: this.grantObject(g).status as "active" | "revoked" | "expired" }; },
      noticeInfo: (id) => { const n = [...this.notices.values()].find((x) => x.grantId === id); return n === undefined ? ((this.disclosed.get(id) ?? 0) > 0 || !this.grants.has(id) ? undefined : { owed: false, acknowledged: false, sentAt: 0 }) : { owed: true, acknowledged: n.acknowledged, sentAt: n.sentAt }; },
    });
    this.gov = new HcpGovernanceEngine({
      has: (id) => this.mutants.has(id), now: () => this.now(), providerId: () => this.did, answer: (r, t, p) => this.answer(r, t, p), error: (r, c, m, rt, d) => this.error(r, c, m, rt, d),
      denied: (r, why) => this.denied(r, why), malformed: (r) => this.malformed(r), payloadOk: (r, u) => this.payloadOk(r, u), uri: hcpUri,
      tokenCheck: (r, t) => { const g = this.grantOfToken(r, t); return "grantId" in g ? "grant" : g; }, config: () => this.managementClient, admins: () => [...this.adminSet],
      audit: (e) => this.aud.append(e), endGrantsUnder: (id, push) => this.endGrantsUnder(id, push),
      envelope: (to, type, thread, payload) => this.envelope(to, type, thread, payload), clients: () => [...this.clients],
    });
    this.gov.wipe = () => this.ent.reset();
    this.shr = new HcpShareEngine({
      has: (id) => this.mutants.has(id), uri: hcpUri, answer: (r, t, p) => this.answer(r, t, p), denied: (r, why) => this.denied(r, why), malformed: (r) => this.malformed(r), payloadOk: (r, u) => this.payloadOk(r, u),
      tokenCheck: (r, t) => this.grantOfToken(r, t) as never, disclosedRefs: (id) => this.refsOf.get(id) ?? new Map(), audit: (e) => this.aud.append(e),
    });
    this.xfr = new HcpTransferEngine({
      has: (id) => this.mutants.has(id), now: () => this.now(), providerId: () => this.did, uri: hcpUri, answer: (r, t, p) => this.answer(r, t, p), error: (r, c, m, rt, d) => this.error(r, c, m, rt, d),
      denied: (r, why) => this.denied(r, why), malformed: (r) => this.malformed(r), payloadOk: (r, u) => this.payloadOk(r, u), tokenCheck: (r, t) => { const g = this.grantOfToken(r, t); return "grantId" in g ? "grant" : g; },
      isManagementClient: (did) => did === this.managementClient, entries: this.ent, gov: this.gov, auditEvents: () => this.aud.exportEvents(), audit: (e) => this.aud.append(e),
    });
  }
  private readonly shr: HcpShareEngine;
  /** The entries disclosed under each grant: grant-scoped ref to the entry's stable id (what the share report is checked against). */
  private readonly refsOf = new Map<string, Map<string, string>>();
  private m(id: HcpProviderMutant): boolean { return this.mutants.has(id); }

  /** The client the provider has registered (GR Errors: an issuer that is not a registered client gets permissionDenied). */
  registerClient(did: string, name = "Oracle Context Client"): void { this.clients.add(did); this.clientNames.set(did, name); }
  private clientName(did: string): string { return this.m("listClientNameIsId") ? did : this.clientNames.get(did) ?? "Oracle Context Client"; }
  /** Enrol the Management Client (not spec text: how the person's app is enrolled is the deployment's, EC/RV question 56 only says an enrolled one is authenticated by its proof). */
  configure(managementClient: string | null, more: { contextSources?: unknown; delegations?: unknown } = {}): Push[] {
    const before = this.managementClient, push: Push[] = [];
    this.managementClient = managementClient; this.gov.configure(more); this.gov.configChanged(before, push);
    return push;
  }
  /** Register an administrator of the provider, unrestricted in scope (deployment: not spec text, MCS Definitions leaves the access policy to the provider). */
  registerAdmin(did: string): void { this.adminSet.add(did); }
  reset(): void { this.clients.clear(); this.managementClient = null; this.holds.clear(); this.grants.clear(); this.tokens.clear(); this.ent.reset(); this.aud.reset(); this.gov.reset(); this.xfr.reset(); this.adminSet.clear(); this.refsOf.clear(); this.seen.clear(); this.disclosed.clear(); this.notices.clear(); this.grantIssuedAt.clear(); this.log.in.length = 0; this.log.out.length = 0; }
  /** Test hooks: the state the model keeps, read without a wire. */
  grantsHeld(): number { return this.grants.size; }
  consentRequestsSent(thread: string): number { return this.log.out.filter((d) => d.type === HCP_URI.consentRequest && d.parentThreadId === thread).length; }
  removalAcknowledged(threadId: string): boolean | undefined { return this.gov.noticeAcknowledged(threadId); }
  noticeAcknowledged(noticeId: string): boolean | undefined { return this.notices.get(noticeId)?.acknowledged; }

  private sign(body: Doc): Doc {
    const doc = signDocument(body, this.signer, { created: this.now(), purpose: "authentication" }) as Doc;
    this.log.out.push(doc);
    return doc;
  }
  private envelope(to: string, type: string, threadId: string, payload: unknown, extra: Doc = {}): Doc {
    return this.sign({ id: uuid(), type, issuer: this.did, recipient: to, issuedAt: iso(this.now()), threadId, ...extra, payload });
  }
  private answer(req: Doc, type: string, payload: unknown): Doc { return this.envelope(String(req.issuer), type, String(req.threadId ?? req.id), payload); }
  private error(req: Doc, code: string, message: string, retryable = false, details?: Doc): Doc { return this.answer(req, HCP_URI.error, { code, message, retryable, ...(details === undefined ? {} : { details }) }); }
  /** permissionDenied: one fixed message whatever the reason (the reason is only for the mutant and for tests reading the cause). */
  private denied(req: Doc, reason: string): Doc {
    return this.error(req, "permissionDenied", this.m("permissionMessageVaries") ? `${FIXED_DENIED_MESSAGE} (${reason})` : FIXED_DENIED_MESSAGE);
  }
  private invalidToken(req: Doc): Doc { return this.error(req, "hcp:invalidToken", INVALID_TOKEN_MESSAGE); }
  private malformed(req: Doc): Doc { return this.error(req, "malformedRequest", "The request is malformed."); }

  /** Handle one document an actor sent to the provider; the answer (or none) and what the provider must itself send to actors. */
  handle(doc: Doc): Handled {
    this.log.in.push(doc);
    const push: Push[] = [];
    const done = (reply: Doc | null): Handled => ({ reply, push });
    if (!isObj(doc) || typeof doc.type !== "string" || typeof doc.issuer !== "string") return done(this.error(isObj(doc) ? doc : {}, "malformedRequest", "The request is malformed."));
    // SPEC 7.2 item 5: a document not addressed to this provider is refused wrongRecipient
    if (doc.recipient !== this.did) return done(this.error(doc, "wrongRecipient", "The document is not addressed to this recipient."));
    // SPEC 4.7 / 7.2 item 10: every hcp/* request here has a REQUIRED proof (GR, EQ, EC, RV proofRequirement; EQ question 53); a missing one is proofRequired, a failing one proofInvalid
    if (!this.m("noProofRequired") || isObj(doc.proof)) {
      if (!isObj(doc.proof)) return done(this.error(doc, "proofRequired", "A proof is required."));
      const verdict = verifyDocumentProof(doc, { nowMs: this.now(), resolve: this.resolve });
      if (!verdict.valid) return done(this.error(doc, "proofInvalid", "The proof does not verify."));
    }
    // framework: a type URI of a task family the provider serves, at a version it does not serve, is unsupportedVersion; a provider never serves another version silently
    const m = TYPE_RE.exec(doc.type);
    const slug = m?.[1] ?? "";
    let ver = m?.[2] ?? "";
    const response = m?.[3] !== undefined;
    if (m !== null && KNOWN_FAMILIES.has(slug) && !HCP_SERVED[slug]!.includes(ver) && !response) {
      if (!this.m("servesOtherVersion")) return done(this.error(doc, "unsupportedVersion", "The task version is not supported."));
      ver = "0.1";
    }
    if (doc.type === `${HCP_URI.grantRevoked}#response`) { this.acknowledge(doc); return done(null); }
    if (doc.type === `${HCP_URI.removalNotice}#response`) { this.gov.acknowledge(doc); return done(null); }
    if (response || String(doc.type).endsWith("#response")) return done(null);
    // SPEC 7.2 item 11 (entries/query 0.1 question 4, entries/create 0.2 Repeated requests): a re-delivered document with the same id and content is answered with the original answer and not executed again
    const text = JSON.stringify(canon(doc));
    const earlier = this.seen.get(String(doc.id));
    if (earlier !== undefined && earlier.doc === text && !this.m("duplicateReexecuted")) return done(earlier.reply);
    const handled = this.dispatch(doc, slug, ver, push);
    if (earlier === undefined) this.seen.set(String(doc.id), { doc: text, reply: handled.reply });
    return handled;
  }

  private dispatch(doc: Doc, slug: string, ver: string, push: Push[]): Handled {
    const done = (reply: Doc | null): Handled => ({ reply, push });
    if (doc.type === HCP_URI.discovery) return done(this.discover(doc));
    switch (slug) {
      case "hcp/export": return done(this.xfr.export(doc));
      case "hcp/export/initiate": return done(this.xfr.exportInitiate(doc));
      case "hcp/import": return done(this.xfr.import(doc, ver));
      case "hcp/import/initiate": return done(this.xfr.importInitiate(doc));
      case "hcp/import/finalize": return done(this.xfr.finalize(doc));
      case "hcp/transfer/get-chunk": return done(this.xfr.getChunk(doc));
      case "hcp/transfer/put-chunk": return done(this.xfr.putChunk(doc));
      case "hcp/transfer/end": return done(this.xfr.end(doc));
      case "hcp/audit/read": return done(this.aud.read(doc, ver));
      case "hcp/disclosures/summary": return done(this.aud.summary(doc, ver));
      case "hcp/grants/request": return this.grantRequest(doc, push, ver);
      case "hcp/entries/create": return done(this.entriesCreate(doc, ver));
      case "hcp/entries/query": return done(this.entriesQuery(doc));
      case "hcp/entries/get": return done(this.ent.get(doc, ver));
      case "hcp/entries/revise": return done(this.ent.revise(doc, ver));
      case "hcp/entries/withdraw": return done(this.ent.withdraw(doc, ver));
      case "hcp/entries/confirm": return done(this.ent.confirm(doc));
      case "hcp/entries/hard-delete": return done(this.ent.hardDelete(doc));
      case "hcp/entries/restrict-purposes": return done(this.ent.restrictPurposes(doc));
      case "hcp/entries/set-categories": return done(this.ent.setCategories(doc));
      case "hcp/directives/set": return done(this.gov.directiveSet(doc));
      case "hcp/directives/list": return done(this.gov.directiveList(doc));
      case "hcp/directives/remove": return done(this.gov.directiveRemove(doc));
      case "hcp/rules/set": return done(this.gov.ruleSet(doc));
      case "hcp/rules/list": return done(this.gov.ruleList(doc));
      case "hcp/rules/remove": return done(this.gov.ruleRemove(doc));
      case "hcp/context-sources/get": return done(this.gov.contextSourcesGet(doc));
      case "hcp/context-sources/set": return done(this.gov.contextSourcesSet(doc));
      case "hcp/management-client/get": return done(this.gov.managementClientGet(doc));
      case "hcp/management-client/set": return done(this.gov.managementClientSet(doc, push));
      case "hcp/delegations/list": return done(this.gov.delegationsList(doc));
      case "hcp/delegations/end": return done(this.gov.delegationsEnd(doc, push));
      case "hcp/shares/report": return done(this.shr.report(doc));
      case "hcp/grants/fetch-request": return this.fetchRequest(doc, push);
      case "hcp/grants/revoke": return this.grantRevoke(doc, push);
      case "hcp/grants/relinquish": return this.grantRelinquish(doc);
      case "hcp/grants/renew": return done(this.grantRenew(doc));
      case "hcp/grants/elect": return done(this.grantElect(doc));
      case "hcp/grants/list": return done(this.grantList(doc));
      case "hcp/grants/read-own": return done(this.grantReadOwn(doc));
      default:
        if (doc.type === HCP_URI.consentDecision) return this.consentDecision(doc, push);
        return done(this.error(doc, "unsupportedType", "The task is not supported."));
    }
  }

  private payloadOk(doc: Doc, uri: string): boolean {
    const task = hcpTaskFor(uri);
    return task !== undefined && isObj(doc.payload) && payloadErrors(task, "request", doc.payload).length === 0;
  }

  /** What the provider sends on its own once time has passed (the notices it retries, docs/47): called when the test clock moves. */
  tick(): Push[] {
    const push: Push[] = [];
    this.gov.tick(push);
    const t = this.now();
    for (const [noticeId, n] of this.notices) {
      if ((n.acknowledged && !this.m("noticeRetriedAfterAck")) || n.abandoned || this.m("noticeNotRetried")) continue;
      // grants/revoked Delivery rules, Retries: a further attempt, with exponential backoff (attempts at 0, 1, 3, 7, 15 ... minutes after the first), at least 5 attempts over at least one hour,
      // each a new document with a fresh id and issuedAt (the time of that attempt) carrying the notice's threadId and payload unchanged; no attempt more than 24 hours after the first
      for (;;) {
        const at = n.sentAt + (2 ** n.attempts - 1) * 60_000;
        if (at > t || n.attempts >= (this.m("noticeRetriesTooFew") ? 4 : 64) || (at - n.sentAt > 86_400_000 && !this.m("noticeRetriedPast24h"))) break;
        n.attempts++;
        push.push({ to: n.client, doc: this.envelope(n.client, HCP_URI.grantRevoked, noticeId, { noticeId: this.m("noticeAttemptNewNoticeId") ? uuid() : noticeId, grantId: n.grantId, revokedAt: n.revokedAt, ...(n.reason === undefined ? {} : { reason: n.reason }) }, { issuedAt: iso(at) }) });
      }
      // grants/revoked Delivery rules, Retries and Audit: delivery not acknowledged 24 hours after the first attempt is abandoned, and revocation.notified is recorded then
      if (!n.acknowledged && t - n.sentAt >= 86_400_000) {
        n.abandoned = true;
        if (!this.m("noticeAbandonNotRecorded")) this.aud.append({ type: "revocation.notified", initiator: { role: "hcp-provider", id: this.did }, client: n.client, grantId: n.grantId, data: { outcome: "abandoned", attempts: n.attempts } });
      }
    }
    return push;
  }

  // ---- hcp/grants/request -------------------------------------------------------------------------------------------------------------------------------
  private grantRequest(req: Doc, push: Push[], ver: string): Handled {
    const out = (reply: Doc): Handled => ({ reply, push });
    const uri = hcpUri("hcp/grants/request", ver);
    // GR Errors: the payload fails the schema -> malformedRequest; an issuer that is not a registered client -> permissionDenied
    if (!this.payloadOk(req, uri)) return out(this.malformed(req));
    if (!this.clients.has(req.issuer)) return out(this.denied(req, "unregistered client"));
    const thread = String(req.threadId);
    const hold = this.holds.get(thread);
    if (hold === undefined) {
      // GR 0.3 rule 8: a provider that cannot choose a Management Client MUST NOT hold the request and refuses it at once (0.1 and 0.2 hold it)
      if (ver === "0.3" && this.managementClient === null && !this.m("noManagementClientCheck")) {
        return out(this.error(req, "hcp/grants/request:managementClientNotConfigured", "No Management Client is configured.", false, { reason: "none", setWith: HCP_URI.mgmtClientSet }));
      }
      // GR rule 1, SPEC 8.6 "a hold is a next step": a request awaiting the person is held and answered with trust-task-next-step, continuation resubmit, expects naming the request's Type URI
      const h = this.newHold(req, thread, ver);
      this.holds.set(thread, h);
      if (this.m("grantWithoutHold")) { h.state = "approved"; return out(this.grantResponse(req, h)); }
      this.askPerson(h, push);
      return out(this.m("holdAsError") ? this.error(req, "taskFailed", "The request is held.") : this.holdReply(req, h));
    }
    // GR rule 3: matched by threadId and issuer; another issuer on a held or approved thread is permissionDenied, held request unaffected
    if (hold.issuer !== req.issuer && !this.m("anyIssuerCollects")) return out(this.denied(req, "other issuer"));
    // GR rule 6: a hold has a lifetime; when it passes the policy denies (SPEC 4.13.3 rule 5)
    if (hold.state === "pending" && this.now() - hold.createdAt > this.holdLifetimeMs && !this.m("holdNeverExpires")) hold.state = "expired";
    // GR rule 6 and Errors: a decline, an expired hold, any later resubmission on an ended thread: permissionDenied, never a next step
    if (hold.state === "declined" || hold.state === "expired") return out(this.m("declineAsNextStep") && hold.state === "declined" ? this.holdReply(req, hold) : this.denied(req, hold.state));
    // GR rule 4 and Errors: a resubmission whose payload differs from the held request is malformedRequest; the held request is unaffected
    if (!same(req.payload, hold.payload) && !this.m("resubmitDifferentAccepted")) return out(this.malformed(req));
    if (hold.state === "pending") {
      if (this.m("reAskPerson")) this.askPerson(hold, push);
      return out(this.m("holdAsError") ? this.error(req, "taskFailed", "The request is held.") : this.holdReply(req, hold)); // GR rule 2: a further next step while the person has not decided
    }
    if (hold.state === "awaitingElection") {
      // GR 0.3 rule 7: the hold continues until the person elects or electBy passes; at electBy the grant is issued temporary and election is none
      if (this.now() <= hold.electBy || this.m("electByHoldsForever")) return out(this.holdReply(req, hold));
      this.issueGrant(hold, "temporary"); hold.election = "none"; hold.state = "approved";
    }
    if (hold.state === "approved") return out(this.grantResponse(req, hold)); // GR Response: the next resubmission after approval gets the response
    // state granted: GR "After approval"
    if (this.now() - (hold.respondedAt ?? 0) > (this.m("postApprovalWindowShort") ? 600_000 : HOUR_MS) && !this.m("noPostApprovalWindow")) return out(this.denied(req, "after the hour"));
    const grant = this.grants.get(hold.grantId ?? "");
    if ((grant === undefined || grant.status !== "active") && !this.m("resubmitAfterRevokeIssuesToken")) return out(this.denied(req, "grant not active"));
    return out(this.grantResponse(req, hold));
  }
  // ---- hcp/grants/fetch-request and hcp/grants/issued (docs/48) -----------------------------------------------------------------------------------------------
  /** The site's offers, by requestId: what the site would hand over when the provider asks (leg B). The model cannot call an actor, so the site registers its signed request here beforehand (deployment, not spec text). */
  private readonly offers = new Map<string, { site: string; request: Doc; handedOver: boolean }>();
  registerOffer(requestId: string, request: Doc, site?: string): void { this.offers.set(requestId, { site: site ?? String(request.issuer), request, handedOver: false }); }
  /** GFR leg A: authorization, the two legs, the checks of the fetched request, then the request is held as the site's own. */
  private fetchRequest(req: Doc, push: Push[]): Handled {
    const out = (reply: Doc): Handled => ({ reply, push });
    const uri = HCP_URI.fetchRequest, p = req.payload;
    const refuse = (code: string, retryable: boolean, details?: Doc): Handled => out(this.error(req, `hcp/grants/fetch-request:${code}`, "The request cannot be fetched.", retryable, details));
    if (!this.payloadOk(req, uri)) return out(this.malformed(req));
    // GFR Errors, Request: leg A without sitePeerDid is malformedRequest
    if (typeof p.sitePeerDid !== "string" && !this.m("fetchSitePeerDidOptional")) return out(this.malformed(req));
    // GFR Authorization leg A: the Management Client in effect, or a candidate where none is in effect; a Context Client never fetches a request
    const candidates = [...this.adminSet];
    const allowed = this.managementClient !== null ? req.issuer === this.managementClient : candidates.includes(String(req.issuer));
    if (!allowed && !this.m("fetchAnyone")) return out(this.denied(req, "not the management client"));
    // GFR Errors, GR 0.3 rule 8: no Management Client in effect and more than one candidate: managementClientNotConfigured (reason ambiguous), nothing is fetched
    if (this.managementClient === null && candidates.length > 1 && !this.m("fetchAmbiguousHeld")) return refuse("managementClientNotConfigured", false, { reason: "ambiguous", setWith: `${HCP_URI.mgmtClientSet}#request` });
    const site = typeof p.sitePeerDid === "string" ? p.sitePeerDid : [...this.offers.values()][0]?.site ?? "";
    // leg B: the provider asks the site for the request under requestId (the request goes to the site's inbox as the site would receive it)
    push.push({ to: site, doc: this.envelope(site, `${HCP_URI.fetchRequest}#request`, uuid(), { requestId: p.requestId, ...(this.m("fetchLegBCarriesSitePeerDid") ? { sitePeerDid: site } : {}) }) });
    const offer = this.offers.get(String(p.requestId));
    // GFR Authorization leg B: the site hands over once, to whichever provider asks first under a requestId it issued; otherwise the provider could not obtain the request (notFetched, retryable)
    if (offer === undefined || offer.site !== site || (offer.handedOver && !this.m("fetchHandedOverTwice"))) return refuse("notFetched", !this.m("fetchNotFetchedNotRetryable"));
    offer.handedOver = true;
    const f = offer.request;
    // GFR Holding the fetched request, items 1 to 3: its proof, type, recipient and payload verify as a request received, and its issuer is sitePeerDid; any failure is invalidRequest and nothing is held
    const m = TYPE_RE.exec(String(f.type));
    const bad = !isObj(f.proof) || (!verifyDocumentProof(f, { nowMs: this.now(), resolve: this.resolve }).valid && !this.m("fetchProofNotChecked")) || m === null || m[1] !== "hcp/grants/request" || !HCP_SERVED["hcp/grants/request"]!.includes(m[2]!)
      || (f.recipient !== this.did && !this.m("fetchRecipientNotChecked")) || (f.issuer !== site && !this.m("fetchIssuerNotChecked")) || !this.payloadOk(f, hcpUri("hcp/grants/request", m[2]!));
    if (bad) return refuse("invalidRequest", false);
    // the request is the site's own: held while the person decides, put to the person through the Management Client, with no next step to the site
    const inner: Push[] = [];
    const held = this.grantRequest(f, inner, m![2]!);
    if (held.reply !== null && held.reply.type === HCP_URI.error) return out(held.reply);
    const hold = this.holds.get(String(f.threadId));
    if (hold !== undefined) hold.fetchedFrom = site;
    push.push(...inner);
    if (this.m("fetchNextStepToSite") && held.reply !== null) push.push({ to: site, doc: held.reply });
    return out(this.answer(req, `${HCP_URI.fetchRequest}#response`, { requestThreadId: f.threadId, ...(this.m("fetchResponseCarriesGrant") ? { grant: { grantId: "withheld" } } : {}) }));
  }
  /** GIS Delivery 1, 2, 5, 6: once the person approved a fetched request the grant goes to the site, whole as the signed response; a decline sends nothing. */
  private pushIssued(hold: Hold, push: Push[]): void {
    const site = hold.fetchedFrom!;
    if (hold.state === "declined" && this.m("issuedOnDecline")) { push.push({ to: site, doc: this.envelope(site, `${HCP_URI.grantIssued}#request`, uuid(), { response: this.envelope(site, `${hcpUri("hcp/grants/request", hold.ver)}#response`, hold.thread, {}) }) }); return; }
    if (hold.state !== "approved" || this.m("issuedNotPushed")) return;
    const asReq = { issuer: hold.issuer, threadId: hold.thread, id: uuid() };
    const response = this.grantResponse(asReq, hold);
    if (this.m("issuedSecondGrant")) this.issueGrant(hold, "temporary");
    const to = this.m("issuedToManagementClient") && this.managementClient !== null ? this.managementClient : site;
    push.push({ to, doc: this.envelope(to, `${HCP_URI.grantIssued}#request`, uuid(), { response }) });
  }
  private newHold(req: Doc, thread: string, ver: string): Hold {
    const challenge = randomBytes(16).toString("hex");
    const t = this.now();
    // GR 0.3 rule 7: electBy is fixed when the request is put to the person, no earlier than the latest time the person can approve
    return { thread, issuer: req.issuer, payload: req.payload, createdAt: t, state: "pending", ver, grantType: req.payload.grantType === "persistent" ? "persistent" : "temporary", electBy: t + this.holdLifetimeMs + HOUR_MS, consent: { challenge, digest: digestMultibase({ taskType: hcpUri("hcp/grants/request", ver), payload: req.payload, challenge }), thread: uuid() } };
  }
  private holdReply(req: Doc, h: Hold): Doc {
    const typeUri = `${hcpUri("hcp/grants/request", h.ver)}#request`;
    const hint: Doc = { retryAfter: 1 };
    if (h.ver === "0.3" && h.grantType === "persistent") hint.electBy = iso(h.electBy);
    return this.answer(req, HCP_URI.nextStep, { expects: [{ typeUri, reason: "The request is with the person, who has not decided yet.", hint }], continuation: "resubmit", inResponseTo: { typeUri, id: req.id } });
  }
  /** The person is asked through the Management Client's task-consent exchange nested in the held thread (GR "The provider asks the person through its own modality": parentThreadId = the held threadId). */
  private askPerson(h: Hold, push: Push[]): void {
    if (this.managementClient === null) return;
    const doc = this.envelope(this.managementClient, HCP_URI.consentRequest, h.consent.thread, { challenge: h.consent.challenge, taskType: hcpUri("hcp/grants/request", h.ver), payloadDigest: h.consent.digest }, { parentThreadId: h.thread });
    push.push({ to: this.managementClient, doc });
  }
  /** Create the grant of a hold (once). */
  private issueGrant(h: Hold, grantType: "temporary" | "persistent"): Grant {
    const t = this.now();
    const access: Doc[] = Array.isArray(h.payload.access) ? h.payload.access : [];
    const expiresIn = typeof h.payload.expiresIn === "number" ? h.payload.expiresIn : 14_400;
    const grant: Grant = {
      grantId: uuid(), client: h.issuer, access, thread: h.thread, status: "active", grantType, expiresAt: grantType === "persistent" ? null : t + expiresIn * 1000, tokens: new Set(),
      categories: new Set(access.flatMap((a) => (Array.isArray(a.categories) ? a.categories : []))),
      purposes: new Set(access.flatMap((a) => (Array.isArray(a.purposes) ? a.purposes.map((p: Doc) => p.code) : []))),
    };
    const under = this.gov.delegationForNewGrant();
    if (under !== undefined) grant.delegationId = under;
    this.grants.set(grant.grantId, grant);
    this.grantIssuedAt.set(grant.grantId, t);
    h.grantId = grant.grantId;
    // GR Side effects (0.1:33): approval creates a grant and appends a grant.issued audit event, naming the held request's thread (audit/read question 63)
    this.aud.append({ type: "grant.issued", initiator: { role: "management-client", id: this.managementClient ?? "management-client" }, client: grant.client, grantId: grant.grantId, categories: [...grant.categories], data: { requestThreadId: h.thread, grantType } });
    return grant;
  }
  /** The grant as the response and the list carry it (the shared Grant shape). */
  private grantObject(grant: Grant): Doc {
    const status = grant.status === "revoked" ? "revoked" : grant.status === "expired" ? "expired" : grant.expiresAt !== null && this.now() >= grant.expiresAt && !this.m("expiredStatusActive") ? "expired" : "active";
    return {
      grantId: grant.grantId, subject: { id: "hcp-sub-oracle" }, authorizingPrincipal: { id: "hcp-sub-oracle" }, client: { id: grant.client, name: this.clientName(grant.client), operator: { id: "operator.example", name: "Oracle operator" } },
      access: grant.access, scopes: [...grant.categories].map((c) => `hcp:${c}:read`), grantType: grant.grantType, issuedAt: iso(this.grantIssuedAt.get(grant.grantId) ?? this.now()), ...(grant.expiresAt === null ? {} : { expiresAt: iso(grant.expiresAt) }), status,
    };
  }
  /** The response: the grant as approved and a freshly issued token (GR Response; After approval: the same grant, a new token, never a second grant). */
  private grantResponse(req: Doc, h: Hold): Doc {
    const t = this.now();
    let grant = h.grantId === undefined ? undefined : this.grants.get(h.grantId);
    if (grant === undefined || this.m("secondGrantOnResubmit")) grant = this.issueGrant(h, "temporary");
    const token = this.newToken(grant);
    if (h.state !== "granted") { h.state = "granted"; h.respondedAt = t; }
    return this.answer(req, `${hcpUri("hcp/grants/request", h.ver)}#response`, {
      accessToken: token, tokenExpiresAt: iso(this.tokenExpiry(grant)), grant: this.grantObject(grant),
      ...(h.ver === "0.3" && h.grantType === "persistent" ? { election: h.election ?? (grant.grantType === "persistent" ? "persistent" : "declined") } : {}),
    });
  }
  private newToken(grant: Grant): string {
    const token = `hcp_at_${randomBytes(8).toString("hex")}_${++this.seq}`;
    grant.tokens.add(token);
    this.tokens.set(token, grant.grantId);
    return token;
  }
  /** A token never outlasts the grant's expiresAt nor the 24 hour maximum (grants/renew; grants/request Response). */
  private tokenExpiry(grant: Grant): number {
    const cap = this.now() + 86_400_000;
    return grant.expiresAt === null ? cap : Math.min(grant.expiresAt, cap);
  }

  // ---- the person's decision (not spec text: the suite's choreography; the binding rule is SPEC 4.13.3 rule 2) --------------------------------------------
  private consentDecision(req: Doc, push: Push[]): Handled {
    const out = (reply: Doc): Handled => ({ reply, push });
    // SPEC 4.13.3 rule 2: a decision is accepted only if it identifies the held exchange and its verified issuer is a party the referral named (the Management Client)
    if (req.issuer !== this.managementClient && !this.m("decisionFromAnyone")) return out(this.denied(req, "not the management client"));
    const p = isObj(req.payload) ? req.payload : {};
    const hold = [...this.holds.values()].find((h) => h.consent.challenge === p.challenge && h.consent.digest === p.payloadDigest);
    if (hold === undefined || hold.state !== "pending") return out(this.denied(req, "no such referral"));
    // SPEC 4.13.3 rule 2 / 8.6: a decline is evidence the policy evaluates again; the policy denies, so nothing is granted
    hold.state = p.decision === "approve" || this.m("declinedStillGrants") ? "approved" : "declined";
    // GR 0.3 rule 7 / grants/elect: where the request asked for persistent access, approval does not end the hold and no grant exists until the person elects (0.3 only)
    if (hold.state === "approved" && hold.ver === "0.3" && hold.grantType === "persistent") {
      if (this.m("persistentGrantAtApproval")) { this.issueGrant(hold, "temporary"); hold.election = "declined"; } else hold.state = "awaitingElection";
    }
    if (hold.fetchedFrom !== undefined) this.pushIssued(hold, push);
    return out(this.answer(req, `${HCP_URI.consentDecision}#response`, { status: p.decision === "approve" ? "granted" : "denied", payloadDigest: hold.consent.digest }));
  }

  // ---- tokens -----------------------------------------------------------------------------------------------------------------------------------------------
  /** The grant a presented token evidences, or the refusal: EQ Authorization (valid token, checked on every request, HCP 6.2.2), RV Immediate (revoked -> hcp:invalidToken, question 2), EQ token binding (question 22). */
  private grantOfToken(req: Doc, token: unknown): Grant | Doc {
    const id = typeof token === "string" ? this.tokens.get(token) : undefined;
    const grant = id === undefined ? undefined : this.grants.get(id);
    if (grant === undefined) return this.m("unknownTokenAccepted") ? this.anyGrant(req) ?? this.invalidToken(req) : this.invalidToken(req);
    if (grant.status !== "active" && !this.m("revokedTokenStillWorks")) return this.invalidToken(req);
    if (grant.expiresAt !== null && this.now() >= grant.expiresAt && !this.m("expiredTokenAccepted")) return this.invalidToken(req);
    if (grant.client !== req.issuer && !this.m("tokenNotBound")) return this.denied(req, "token issued to another client");
    return grant;
  }
  private anyGrant(req: Doc): Grant | undefined { void req; return [...this.grants.values()][0]; }

  // ---- hcp/entries/create -----------------------------------------------------------------------------------------------------------------------------------
  private entriesCreate(req: Doc, ver: string): Doc {
    // EC Request: the schema is exact and the payload is schema-valid; anything else is malformedRequest. 0.2 REQUIRES `purpose` (EC 0.2 Request)
    const uri = hcpUri("hcp/entries/create", ver);
    const checked = ver === "0.2" && req.payload?.purpose === undefined && this.m("createPurposeOptional") ? { ...req, payload: { ...req.payload, purpose: "https://purposes.example/any" } } : req;
    if (!this.payloadOk(checked, uri) || req.payload.schema !== "https://hcp.example/spec/entry/2.0") return this.malformed(req);
    const cats: string[] = req.payload.classification?.categories ?? [];
    // CRT Request (HCP 5.2.3): confidence is REQUIRED and non-null when declarationType is model-inferred, and null or absent otherwise; a write that breaks this is malformedRequest (the schema does not check it)
    const declared = req.payload.assertion?.declarationType, conf = req.payload.assertion?.confidence;
    if ((declared === "model-inferred") === (conf === undefined || conf === null) && !(declared !== "model-inferred" && this.m("createConfidenceUnchecked"))) return this.malformed(req);
    // CRT Request, question 7: classification.permittedPurposes is not a create member (only a governance operation sets it); a create carrying it is malformedRequest
    if (req.payload.classification?.permittedPurposes !== undefined && !this.m("createPermittedPurposesAccepted")) return this.malformed(req);
    if (req.payload.accessToken === undefined) {
      // EC Authorization (question 56): with no token the sender is authenticated by its proof as an enrolled Management Client; any other issuer is permissionDenied
      if (req.issuer !== this.managementClient && !this.m("anyoneMayCreate")) return this.denied(req, "not the management client");
    } else {
      const g = this.grantOfToken(req, req.payload.accessToken);
      if (!("grantId" in g)) return g;
      // EC 0.2 Authorization (HCP 6.1.5.2): the purpose must be one the covering grant approves
      if (ver === "0.2" && !g.purposes.has(req.payload.purpose) && !this.m("createPurposeNotApproved")) return this.denied(req, "purpose not approved");
      // EC Authorization: each category must be one the grant authorizes the caller to write; the grants here authorize read only
      const writes = g.access.filter((a: Doc) => Array.isArray(a.actions) && a.actions.includes("write")).flatMap((a: Doc) => a.categories ?? []);
      if (!cats.every((c) => writes.includes(c)) && !this.m("readGrantMayWrite")) return this.denied(req, "category not writable");
    }
    // CSS Changing the setting, rule 6: with an empty setting there is nowhere to put an entry; entries/create is refused with permissionDenied
    if (this.gov.cleared() && !this.m("csClearedCreateAllowed")) return this.denied(req, "no context source");
    const issued = req.payload.accessToken === undefined ? null : this.tokens.get(req.payload.accessToken) ?? null;
    const e = this.ent.insert(req.payload, String(req.issuer), issued, this.now());
    const grant = issued === null ? undefined : this.grants.get(issued);
    // CRT Side effects (0.2:37): a new entry is stored and the provider appends a context.created audit event, naming the entry by its id
    this.aud.append({ type: "context.created", initiator: grant === undefined ? { role: "management-client", id: String(req.issuer) } : { role: "context-client", id: grant.client }, ...(grant === undefined ? {} : { client: grant.client, grantId: grant.grantId }), entryId: e.id, categories: [...cats], purpose: ver === "0.2" ? req.payload.purpose ?? null : null });
    // CRT Response: a Disclosure carrying the entry's new ref for a Context Client, otherwise the whole Entry
    return this.answer(req, `${hcpUri("hcp/entries/create", ver)}#response`, { entry: grant === undefined ? this.ent.wholeEntry(e) : this.ent.disclosure(e, grant) });
  }

  // ---- hcp/entries/query -----------------------------------------------------------------------------------------------------------------------------------
  private entriesQuery(req: Doc): Doc {
    if (!this.payloadOk(req, HCP_URI.entriesQuery)) return this.malformed(req);
    const g = this.grantOfToken(req, req.payload.accessToken);
    if (!("grantId" in g)) return g;
    // EQ Authorization / HCP 5.2.1: the requested categories and purpose must be within the grant; outside it (or an entry that does not exist) is permissionDenied, one fixed message
    const asked: string[] | undefined = req.payload.categories;
    if (!this.m("scopeNotEnforced")) {
      if (!g.purposes.has(req.payload.purpose)) return this.denied(req, "purpose outside the grant");
      if (asked !== undefined && !asked.every((c) => g.categories.has(c))) return this.denied(req, "category outside the grant");
    }
    const searched = asked ?? [...g.categories];
    // EQ Response: at most the lesser of maxEntries (default 5) and 20, each a Disclosure that withholds id, subject and record; relevance method is the provider's (a lexical match here, declared in minimization.method)
    const t = this.now();
    // QRY Response: each entry a Disclosure (hcp-entries.ts); directives is always present for a Context Client, empty when none applies (question 42)
    let disclosed: { entryId: string; version: number; useUntil: string; ref: string }[] = [];
    // CSS Changing the setting, rules 2 and 6: a context that is not a source stops being entries, so a query returns none
    const entries = this.gov.cleared() && !this.m("csClearKeepsEntries") ? [] : this.ent.query(g as EntryGrant, req.payload.purpose, searched, String(req.payload.query), req.payload.maxEntries, (d) => { disclosed = d; });
    const known = this.refsOf.get(g.grantId) ?? new Map<string, string>();
    for (const d of disclosed) if (d.ref !== undefined) known.set(d.ref, d.entryId);
    this.refsOf.set(g.grantId, known);
    const retrievalId = uuid();
    // QRY Side effects (0.1:39) and Repeated requests (0.1:340): the provider appends a context.read audit event for every query, with the retrieval's id and every entry disclosed, by id; never the query text (ARD Rules carried from HCP)
    this.aud.append({ type: "context.read", initiator: { role: "context-client", id: (g as Grant).client }, client: (g as Grant).client, grantId: (g as Grant).grantId, categories: searched, purpose: req.payload.purpose, retrievalId, disclosed, data: { maxEntries: req.payload.maxEntries ?? 5 }, queryText: String(req.payload.query) });
    return this.answer(req, `${HCP_URI.entriesQuery}#response`, {
      entries,
      retrievalId, minimization: { method: "lexical" }, categoriesSearched: searched, ...(this.m("directivesOmitted") ? {} : { directives: this.gov.directivesFor(entries.flatMap((e: Doc) => e.classification?.categories ?? [])) }), respondedAt: iso(t),
    });
  }

  // ---- trust-task-discovery (census X-17): the provider advertises the tasks it serves, by exact Type URI -----------------------------------------------------------------
  /** trust-task-discovery 0.4 (payload.schema.json, Request and Response): `patterns` are slug globs ORed, absent or empty means every task; `supportedTypes` lists bare Type URIs, one per task version served. */
  private discover(req: Doc): Doc {
    const patterns: string[] = isObj(req.payload) && Array.isArray(req.payload.patterns) && req.payload.patterns.length > 0 ? req.payload.patterns : ["*"];
    const fits = (slug: string): boolean => patterns.some((p) => p === "*" || (p.endsWith("/*") ? slug.startsWith(p.slice(0, -1)) : p === slug));
    const types = Object.entries(HCP_SERVED).filter(([slug]) => fits(slug)).flatMap(([slug, vs]) => vs.filter((v) => !(this.m("discoveryOmitsServed") && v === vs.at(-1) && vs.length > 1)).map((v) => hcpUri(slug, v)));
    // an unserved version advertised: the next version of the audit, list and summary families, which the provider answers with unsupportedVersion
    if (this.m("discoveryAdvertisesUnserved")) types.push(...[["hcp/audit/read", "0.2"], ["hcp/grants/list", "0.2"], ["hcp/disclosures/summary", "0.3"]].filter(([slug]) => fits(slug!)).map(([slug, v]) => hcpUri(slug!, v!)));
    return this.answer(req, `${HCP_URI.discovery}#response`, { supportedTypes: types });
  }

  // ---- hcp/grants/revoke and hcp/grants/revoked ------------------------------------------------------------------------------------------------------------
  private grantRevoke(req: Doc, push: Push[]): Handled {
    const out = (reply: Doc): Handled => ({ reply, push });
    if (!this.payloadOk(req, HCP_URI.grantRevoke)) return out(this.malformed(req));
    if (req.payload.accessToken !== undefined) {
      // RV Authorization: this task carries revocation by a Management Client only; a Context Client token is refused with permissionDenied whichever grant it names
      const g = this.grantOfToken(req, req.payload.accessToken);
      if (!("grantId" in g) || !this.m("contextTokenMayRevoke")) return out("grantId" in g ? this.denied(req, "context client token") : g);
    } else if (req.issuer !== this.managementClient && !this.m("anyoneMayRevoke")) {
      // RV Authorization (HCP 6.1.9, question 56): only the enrolled Management Client may revoke; any other caller is permissionDenied
      return out(this.denied(req, "not the management client"));
    }
    const grant = this.grants.get(req.payload.grantId);
    // RV Repeated requests (question 15): an unknown grantId is permissionDenied
    if (grant === undefined) return out(this.m("revokeUnknownSucceeds") ? this.answer(req, `${HCP_URI.grantRevoke}#response`, {}) : this.denied(req, "unknown grant"));
    if (grant.status === "revoked") {
      // RV Repeated requests: an already-revoked grant succeeds idempotently, with no second notice and no second grant.revoked audit event
      if (this.m("noticeOnRepeat")) this.notify(grant, push);
      if (this.m("auditRepeatRevokeAppends")) this.auditRevoked(grant, { role: "management-client", id: String(req.issuer) });
      return out(this.m("repeatRevokeFails") ? this.denied(req, "already revoked") : this.answer(req, `${HCP_URI.grantRevoke}#response`, {}));
    }
    // RV Repeated requests: revoking an expired grant succeeds with the empty response; the status stays expired and no notice is sent
    if (grant.expiresAt !== null && this.now() >= grant.expiresAt && !this.m("revokeExpiredRevokes")) return out(this.m("revokeExpiredFails") ? this.denied(req, "expired grant") : this.answer(req, `${HCP_URI.grantRevoke}#response`, {}));
    grant.status = "revoked"; // RV Immediate: from here no request under the grant succeeds (checked in grantOfToken on every request)
    // RV Side effects (0.1:49) and Revocation rules: the provider appends a grant.revoked audit event (HCP 6.2.2), the person's record that access ended
    this.auditRevoked(grant, { role: "management-client", id: String(req.issuer) });
    // RV Revocation rules, "Notice where a client holds context"; RN Delivery rules, "When a notice is sent": only if the client was disclosed entries under the grant
    if (this.m("noticeWithoutDisclosure") || ((this.disclosed.get(grant.grantId) ?? 0) > 0 && !this.m("noNotice"))) this.notify(grant, push);
    return out(this.answer(req, `${HCP_URI.grantRevoke}#response`, {})); // RV Response: the empty object; the notice is independent of it
  }
  // ---- hcp/grants/relinquish, renew, elect, list, read-own (grants/*/0.1, docs/42) ----------------------------------------------------------------------
  /** grants/relinquish Authorization: the client relinquishes only the grant its token was issued under; a revocation, so the token fails afterwards and no notice goes to the relinquisher. */
  private grantRelinquish(req: Doc): Handled {
    const out = (reply: Doc): Handled => ({ reply, push: [] });
    if (!this.payloadOk(req, HCP_URI.grantRelinquish)) return out(this.malformed(req));
    const g = this.grantOfToken(req, req.payload.accessToken);
    if (!("grantId" in g)) return out(g);
    if (g.grantId !== req.payload.grantId && !this.m("relinquishAnyGrant")) return out(this.denied(req, "not the grant of the token"));
    const target = this.grants.get(req.payload.grantId);
    if (target === undefined) return out(this.denied(req, "unknown grant"));
    const push: Push[] = [];
    if (!this.m("relinquishKeepsGrant")) { target.status = "revoked"; this.auditRevoked(target, { role: "context-client", id: target.client }); } // RLQ Rules carried from HCP, A revocation: a grant.revoked audit event naming the client as initiator
    if (this.m("relinquishSendsNotice")) this.notify(target, push);
    return { reply: this.answer(req, `${HCP_URI.grantRelinquish}#response`, {}), push };
  }
  /** grants/renew Authorization: the credential is the request's proof; only the client the grant was issued to renews it. Errors in the order of "When a grant can be renewed". */
  private grantRenew(req: Doc): Doc {
    if (!this.payloadOk(req, HCP_URI.grantRenew)) return this.malformed(req);
    const grant = this.grants.get(req.payload.grantId);
    if ((grant === undefined || grant.client !== req.issuer) && !(this.m("renewAnyIssuer") && grant !== undefined)) return this.denied(req, "not the client of the grant");
    let g = grant!;
    if (g.status === "revoked" && !this.m("renewRevokedIssues")) return this.error(req, "hcp/grants/renew:grantRevoked", "The grant was revoked.");
    if (g.status === "active" && g.expiresAt !== null && this.now() >= g.expiresAt && !this.m("renewExpiredIssues")) return this.error(req, "hcp/grants/renew:grantExpired", "The grant has expired.");
    // grants/renew Rules: a renewal gets a new token under the same grant, nothing else changes
    if (this.m("renewIssuesSecondGrant")) { const second: Grant = { ...g, grantId: uuid(), tokens: new Set() }; this.grants.set(second.grantId, second); this.grantIssuedAt.set(second.grantId, this.now()); g = second; }
    const token = this.newToken(g);
    const until = g.expiresAt ?? this.now() + 30 * 86_400_000;
    const exp = this.m("renewOutlastsGrant") ? until + 86_400_000 : this.tokenExpiry(g);
    return this.answer(req, `${HCP_URI.grantRenew}#response`, { accessToken: token, tokenExpiresAt: iso(exp), renewableUntil: iso(until) });
  }
  /** grants/elect: the Management Client's election for a request awaiting it (grants/request 0.3 rule 7). */
  private grantElect(req: Doc): Doc {
    if (!this.payloadOk(req, HCP_URI.grantElect)) return this.malformed(req);
    if (req.payload.accessToken !== undefined) { const g = this.grantOfToken(req, req.payload.accessToken); return "grantId" in g ? this.denied(req, "context client token") : g; }
    if (req.issuer !== this.managementClient && !this.m("electAnyone")) return this.denied(req, "not the management client");
    const hold = this.holds.get(req.payload.requestThreadId);
    const notAwaiting = (): Doc => this.error(req, "hcp/grants/elect:notAwaiting", "No request is awaiting an election.");
    if (hold === undefined || hold.ver !== "0.3" || hold.grantType !== "persistent") return this.m("electNotAwaitingSucceeds") ? this.answer(req, `${HCP_URI.grantElect}#response`, { grantId: "urn:uuid:00000000-0000-4000-8000-000000000000", grantType: req.payload.grantType, expiresAt: null }) : notAwaiting();
    // grants/elect Errors: the provider already issued the grant temporary because electBy passed (election none): the election is electionClosed, not alreadyElected, and names that grant
    if (hold.election === "none" && hold.grantId !== undefined && !this.m("electAfterClosedSucceeds")) return this.error(req, "hcp/grants/elect:electionClosed", "The election came too late.", false, { grantId: hold.grantId });
    if (hold.election !== undefined || hold.state === "granted" || (hold.state === "approved" && hold.grantId !== undefined)) {
      const gr = hold.grantId === undefined ? undefined : this.grants.get(hold.grantId);
      if (this.m("electRepeatAccepted") && gr !== undefined) return this.answer(req, `${HCP_URI.grantElect}#response`, { grantId: gr.grantId, grantType: gr.grantType, expiresAt: gr.expiresAt === null ? null : iso(gr.expiresAt) });
      return this.error(req, "hcp/grants/elect:alreadyElected", "An election was already made.", false, { grantId: gr?.grantId, grantType: gr?.grantType });
    }
    if (hold.state !== "awaitingElection") return notAwaiting();
    if ((this.m("electClosesEarly") ? this.now() > hold.electBy - HOUR_MS : this.now() > hold.electBy) && !this.m("electAfterClosedSucceeds")) {
      const gr = this.issueGrant(hold, "temporary"); hold.election = "none"; hold.state = "approved";
      return this.error(req, "hcp/grants/elect:electionClosed", "The election came too late.", false, { grantId: gr.grantId });
    }
    const gr = this.issueGrant(hold, req.payload.grantType);
    hold.election = req.payload.grantType === "persistent" ? "persistent" : "declined"; hold.state = "approved";
    return this.answer(req, `${HCP_URI.grantElect}#response`, { grantId: gr.grantId, grantType: gr.grantType, expiresAt: gr.expiresAt === null ? null : iso(gr.expiresAt) });
  }
  /** grants/list: the Management Client lists the person's grants (default: active ones); a Context Client token lists only its own grant; anyone else is permissionDenied. */
  private grantList(req: Doc): Doc {
    if (!this.payloadOk(req, HCP_URI.grantList)) return this.malformed(req);
    // grants/list Request: this provider issues no cursor, so any cursor is not one it issued (malformedRequest)
    if (req.payload.cursor !== undefined) return this.malformed(req);
    let grants: Grant[];
    if (req.payload.accessToken !== undefined) {
      const g = this.grantOfToken(req, req.payload.accessToken);
      if (!("grantId" in g)) return g;
      grants = this.m("listCrossClient") ? [...this.grants.values()] : [g as Grant];
    } else if (req.issuer === this.managementClient || this.m("listAnyCaller")) grants = [...this.grants.values()];
    else return this.denied(req, "neither the management client nor a token holder");
    const want = typeof req.payload.status === "string" ? req.payload.status : "active";
    const limit = typeof req.payload.limit === "number" ? req.payload.limit : 1000;
    // grants/list Request: status lists only grants with that status; absent means active (HCP 9.4.6)
    const shown = grants.map((g) => this.grantObject(g)).filter((g) => g.status === want || this.m("listStatusIgnored")).slice(0, limit);
    return this.answer(req, `${HCP_URI.grantList}#response`, { grants: shown });
  }
  /** grants/read-own: the grant the token was issued under, with the client's directives (empty when none). */
  private grantReadOwn(req: Doc): Doc {
    if (!this.payloadOk(req, HCP_URI.grantReadOwn)) return this.malformed(req);
    const g = this.grantOfToken(req, req.payload.accessToken);
    if (!("grantId" in g)) return this.m("readOwnAnyClient") && g.type === HCP_URI.error && g.payload.code === "permissionDenied" ? this.readOwnOf(req, req.payload.accessToken) : g;
    return this.answer(req, `${HCP_URI.grantReadOwn}#response`, { grant: this.grantObject(g as Grant), ...(this.m("readOwnNoDirectives") ? {} : { directives: this.gov.directivesFor([...(g as Grant).categories], true) }) });
  }
  private readOwnOf(req: Doc, token: string): Doc {
    const g = this.grants.get(this.tokens.get(token) ?? "")!;
    return this.answer(req, `${HCP_URI.grantReadOwn}#response`, { grant: this.grantObject(g), directives: [] });
  }
  private auditRevoked(grant: Grant, initiator: AuditInput["initiator"]): void {
    this.aud.append({ type: "grant.revoked", initiator, client: grant.client, grantId: grant.grantId, categories: [...grant.categories] });
  }
  /** RN Request: noticeId, grantId, revokedAt, addressed to the client (the provider's own carrier push). */
  /** DLE Rules carried from HCP: every grant under an ended delegation ends at that moment (status expired), grant.expired is appended with data.reason delegation-ended, and each client that holds context is sent the notice with reason delegation-ended (question 17). */
  private endGrantsUnder(delegationId: string, push: Push[]): void {
    for (const g of this.grants.values()) {
      if (g.delegationId !== delegationId || g.status !== "active") continue;
      g.status = "expired";
      this.aud.append({ type: "grant.expired", initiator: { role: "hcp-provider", id: this.did }, client: g.client, grantId: g.grantId, categories: [...g.categories], data: { reason: "delegation-ended" } });
      if ((this.disclosed.get(g.grantId) ?? 0) > 0 && !this.m("dlgEndNoNotice")) this.notify(g, push, this.m("dlgNoticeReasonWrong") ? undefined : "delegation-ended");
    }
  }
  private notify(grant: Grant, push: Push[], reason?: string): void {
    const noticeId = uuid();
    this.notices.set(noticeId, { grantId: grant.grantId, client: grant.client, acknowledged: false, sentAt: this.now(), attempts: 1, abandoned: false, revokedAt: iso(this.now()), ...(reason === undefined ? {} : { reason }) });
    push.push({ to: grant.client, doc: this.envelope(grant.client, HCP_URI.grantRevoked, noticeId, { noticeId, grantId: grant.grantId, revokedAt: iso(this.now()), ...(reason === undefined ? {} : { reason }) }) });
  }
  /** RN Response: the client's acknowledgement is the empty response and is not answered. Only the notified client's acknowledgement counts (RN: the client acknowledges). */
  private acknowledge(doc: Doc): void {
    const n = this.notices.get(String(doc.threadId));
    if (n === undefined || n.client !== doc.issuer) return;
    // RVD Delivery rules, Audit: the provider records revocation.notified on the first acknowledgement
    if (!n.acknowledged) this.aud.append({ type: "revocation.notified", initiator: { role: "hcp-provider", id: this.did }, client: n.client, grantId: n.grantId, data: { outcome: "delivered", attempts: n.attempts } });
    n.acknowledged = true;
  }
}
