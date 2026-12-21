// SPDX-License-Identifier: Apache-2.0
// The producer-class (emit) check for the HCP task versions vendored under vectors/imported/hcp: the document an implementation emitted through
// its own builders is checked against the request payload schema of its task version and against the envelope policy the task's own front matter
// states (proofRequirement.request, issuedAtRequirement.requirement and the recipient party). It does for HCP what src/plain/check.ts
// `emittedErrors` does for the registry package, which has no hcp/* tasks. What a document asks for, and whether anyone may ask, is not checked.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { verifyDocumentProof } from "../crypto/proof.ts";
import { isObject } from "../util/json.ts";
import type { EmittedOptions } from "../plain/check.ts";
import { HCP_DIR, type HcpTask } from "./catalog.ts";
import { payloadErrors } from "./validate.ts";

export interface HcpEmitPolicy { proofRequired: boolean; issuedAtRequired: boolean; recipientRequired: boolean }

/** The envelope policy of a task version, read from the YAML front matter of its spec.md (a line scan: the members are fixed by the task-force template). */
export function hcpEmitPolicy(task: Pick<HcpTask, "dir">, hcpDir = HCP_DIR): HcpEmitPolicy {
  const md = readFileSync(join(hcpDir, task.dir, "spec.md"), "utf8");
  const end = md.indexOf("\n---", 4);
  const lines = (end < 0 ? md : md.slice(0, end)).split("\n");
  const after = (head: string, key: string): string | undefined => {
    const i = lines.findIndex((l) => l === `${head}:`);
    if (i < 0) return undefined;
    for (let j = i + 1; j < lines.length && /^\s/.test(lines[j]!); j++) {
      const m = new RegExp(`^\\s+${key}:\\s*(\\S+)`).exec(lines[j]!);
      if (m !== null) return m[1];
    }
    return undefined;
  };
  const recipient = lines.findIndex((l, i) => /^\s+member: recipient\s*$/.test(l) && /requirement: REQUIRED/.test(lines[i - 1] ?? ""));
  return { proofRequired: after("proofRequirement", "request") === "REQUIRED", issuedAtRequired: after("issuedAtRequirement", "requirement") === "REQUIRED", recipientRequired: recipient >= 0 };
}

/**
 * Rule X-19 (grants/revoke 0.1:120 and entries/query "Parties": a token is sent only to the provider VID, and travels only as `accessToken`): an emitted document
 * never carries a token in `ext` or anywhere but its payload's `accessToken`. A document without a token states nothing here.
 */
export function tokenLeaks(doc: Record<string, unknown>): string[] {
  const errs: string[] = [];
  const walk = (v: unknown, path: string): void => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}/${i}`));
    else if (isObject(v)) for (const [k, x] of Object.entries(v)) {
      if (path === "/ext" || path.startsWith("/ext/")) { if (/token/i.test(k)) errs.push(`an access token member (${k}) is carried in ext (${path}); a token travels only as the payload's accessToken (grants/revoke 0.1:120)`); }
      walk(x, `${path}/${k}`);
    }
  };
  walk(doc, "");
  const payload = isObject(doc.payload) ? doc.payload : undefined;
  const token = payload?.accessToken;
  if (typeof token === "string" && token !== "") {
    const { payload: _p, ...rest } = doc;
    if (JSON.stringify(rest).includes(token)) errs.push("the access token is copied outside the payload's accessToken member (grants/revoke 0.1:120)");
  }
  return errs;
}

const WHOLE_SECOND = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** Errors of the documents an implementation emitted for the request of `task`; empty when every one is conforming. The type may be the bare type URI or carry `#request`. */
export function hcpEmittedErrors(task: HcpTask, requestedType: string, documents: string[], opts: EmittedOptions): string[] {
  const errs: string[] = [];
  const policy = hcpEmitPolicy(task);
  for (const text of documents) {
    let doc: unknown;
    try {
      doc = JSON.parse(text);
    } catch {
      errs.push("an emitted document is not JSON");
      continue;
    }
    if (!isObject(doc)) {
      errs.push("an emitted document is not a JSON object");
      continue;
    }
    if (doc.type !== requestedType && doc.type !== `${requestedType}#request`) { errs.push(`emitted type ${String(doc.type)}, asked ${requestedType}`); continue; }
    if (typeof doc.id !== "string" || doc.id === "") errs.push("emitted document has no id");
    if (!isObject(doc.payload)) errs.push("emitted document has no payload object");
    else for (const m of payloadErrors(task, "request", doc.payload)) errs.push(`payload: ${m}`);
    if (policy.recipientRequired && doc.recipient === undefined) errs.push("recipient is REQUIRED by the task specification and the emitted document has none");
    if (policy.proofRequired && doc.proof === undefined) errs.push("proof is REQUIRED by the task specification (proofRequirement.request) and the emitted document has none");
    if (policy.issuedAtRequired && doc.issuedAt === undefined) errs.push("issuedAt is REQUIRED by the task specification and the emitted document has none");
    for (const e of tokenLeaks(doc)) errs.push(e);
    if (doc.proof !== undefined && doc.recipient === undefined) errs.push("the document carries a proof and no recipient (SPEC.md 7.2 item 8, audience binding)");
    if (doc.proof !== undefined && typeof doc.issuer !== "string") errs.push("the document carries a proof and no issuer to verify it against");
    if (typeof doc.issuedAt === "string" && !WHOLE_SECOND.test(doc.issuedAt)) opts.should(`issuedAt ${doc.issuedAt} is not whole-second RFC 3339 Z (docs/04 section 3: producers emit whole seconds)`);
    if (opts.recipient !== undefined && doc.recipient !== undefined && doc.recipient !== opts.recipient) opts.should(`the document is addressed to ${String(doc.recipient)}, not the recipient the harness hinted (${opts.recipient}); the adapter chooses its own addressee`);
    if (isObject(doc.proof) && typeof doc.issuer === "string" && doc.issuer.startsWith("did:key:")) {
      const v = verifyDocumentProof(doc, { nowMs: typeof doc.issuedAt === "string" ? Date.parse(doc.issuedAt) : Date.now(), skewMs: 24 * 3600_000 });
      if (!v.valid) errs.push(`the proof does not verify against the issuer: ${v.detail ?? v.failure ?? "invalid"}`);
    }
  }
  return errs;
}
