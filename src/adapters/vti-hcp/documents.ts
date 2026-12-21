// SPDX-License-Identifier: Apache-2.0
// The Trust Task documents the harness's two HCP actors send (the Context Client and the Management Client): type URIs, payloads, and the
// signing. The documents are built and signed here, in TypeScript, with the suite's own proof code (src/crypto/proof.ts); the host only carries them.
import { randomUUID } from "node:crypto";
import { ed25519Signer, ed25519SignerAs, seedOf } from "../../crypto/didkey.ts";
import type { Ed25519Signer } from "../../crypto/didkey.ts";
import { signDocument } from "../../crypto/proof.ts";

const S = "https://trusttasks.org/spec/";
export const T = {
  grantsRequest: `${S}hcp/grants/request/0.1`,
  grantsRevoke: `${S}hcp/grants/revoke/0.1`,
  grantsRevoked: `${S}hcp/grants/revoked/0.1`,
  grantsList: `${S}hcp/grants/list/0.1`,
  entriesCreate: `${S}hcp/entries/create/0.1`,
  entriesQuery: `${S}hcp/entries/query/0.1`,
  grantsRelinquish: `${S}hcp/grants/relinquish/0.1`,
  grantsRenew: `${S}hcp/grants/renew/0.1`,
  grantsElect: `${S}hcp/grants/elect/0.1`,
  grantsReadOwn: `${S}hcp/grants/read-own/0.1`,
  consentRequest: `${S}task-consent/request/0.1`,
  consentDecision: `${S}task-consent/decision/0.2`,
  nextStep: `${S}trust-task-next-step/0.1`,
  error: `${S}trust-task-error/0.6`,
} as const;

/** Fixed seeds of the harness actors (the same values VTI's own end-to-end test uses; keys are Ed25519 `[seed; 32]`, test keys only). */
export const SEEDS = { client: 0xa1, manager: 0x4b } as const;
export const PURPOSE = "https://registry.trustoverip.org/dtg/purpose/task-execution/1";
export const OTHER_PURPOSE = "https://registry.trustoverip.org/dtg/purpose/personalisation/1";

export interface Identity { did: string; verificationMethod: string; signer: Ed25519Signer }

/** The signer for an identity the host registered: a did:key signs as itself, any other DID names its `key-0` method (the host's `did:webvh` test identity). */
export function signerFor(seed: number, did: string, verificationMethod: string): Ed25519Signer {
  const own = ed25519Signer(seedOf(seed));
  if (own.did === did) return own;
  const fragment = verificationMethod.startsWith(`${did}#`) ? verificationMethod.slice(did.length + 1) : "key-0";
  return ed25519SignerAs(seedOf(seed), did, fragment);
}

const nowSeconds = (): string => new Date(Math.floor(Date.now() / 1000) * 1000).toISOString().replace(".000Z", "Z");

export interface BuildOptions { type: string; recipient: string; payload: unknown; threadId?: string; purpose?: "authentication" | "assertionMethod"; parentThreadId?: string }

/** A signed Trust Task document from `signer` (default thread: the document's own id). */
export function buildDocument(signer: Ed25519Signer, o: BuildOptions): Record<string, unknown> & { id: string; threadId: string } {
  const id = `urn:uuid:${randomUUID()}`;
  const threadId = o.threadId ?? id;
  const body = { id, type: o.type, issuer: signer.did, recipient: o.recipient, issuedAt: nowSeconds(), threadId, ...(o.parentThreadId === undefined ? {} : { parentThreadId: o.parentThreadId }), payload: o.payload };
  return signDocument(body, signer, { created: Date.now(), purpose: o.purpose ?? "authentication" }) as Record<string, unknown> & { id: string; threadId: string };
}

/** The grant request of the demo: read access to one category for one purpose. */
export function grantRequestPayload(purpose: string = PURPOSE, grantType?: "temporary" | "persistent", write = false): Record<string, unknown> {
  return { access: [{ type: "https://hcp.example/spec/authorization/context-access", actions: write ? ["read", "write"] : ["read"], categories: ["preferences"], purposes: [{ code: purpose, description: "Book travel the way you like it" }] }], ...(grantType === undefined ? {} : { grantType }) };
}
/** The Type URI of a task of the family at a version (the actors send older and newer versions where a scenario asks, docs/42). */
export const taskUri = (slug: string, version: string): string => `${S}${slug}/${version}`;

export function entryPayload(value: string, o: { token?: string; purpose?: string; category?: string; subject?: string } = {}): Record<string, unknown> {
  return {
    ...(o.token === undefined ? {} : { accessToken: o.token }),
    ...(o.purpose === undefined ? {} : { purpose: o.purpose }),
    schema: "https://hcp.example/spec/entry/2.0",
    subject: { id: o.subject ?? "urn:uuid:5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6a80" },
    content: { profile: "https://hcp.example/spec/content/text", value },
    assertion: { declarationType: "person-declared" },
    classification: { categories: [o.category ?? "preferences"] },
    record: { provenance: { source: "person-input" } },
  };
}

export const queryPayload = (accessToken: string, purpose: string = PURPOSE, query = "seat"): Record<string, unknown> => ({ accessToken, purpose, query });
