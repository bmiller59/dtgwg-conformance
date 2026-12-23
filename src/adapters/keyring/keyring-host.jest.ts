// SPDX-License-Identifier: Apache-2.0
/**
 * @jest-environment node
 *
 * keyring adapter host. This file is a jest "test" only because openvti-keyring's code is TypeScript with React Native and Credo imports that
 * run only under its own jest/babel setup. It starts an HTTP JSON-RPC server (the suite's adapter contract, docs/04 section 4) inside that
 * jest process and serves it until the launcher (launcher.ts) asks it to stop. Do not run it directly; run the launcher.
 *
 * What is keyring's own: the HCP management port, its call sites and `VtaClient` (build, sign, version ladders). What is a stand-in (class D):
 * the capture session, the identity (a fixed Ed25519 key behind a stand-in KMS), the scripted VTA answers and discovery list (emitters.ts).
 *
 * @ts-nocheck is deliberate: keyring's modules are loaded by absolute path at run time and are not part of this repository's type graph.
 */
// @ts-nocheck
import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dispatch } from "../../adapter/contract.ts";
import { MAX_BODY_BYTES } from "../../adapter/server.ts";
import { didKeyFromEd25519, ed25519Signer, seedOf } from "../../crypto/didkey.ts";
import { makeEmitter } from "./emitters.ts";
import { makeReactor } from "./reactions.ts";

const KR_ROOT = process.env.KR_ROOT;
const CORE = `${KR_ROOT}/packages/core`;
const TT = `${CORE}/src/modules/trust-tasks`;
const PORT_FILE = process.env.KR_HOST_PORT_FILE;
jest.setTimeout(6 * 60 * 60 * 1000);

// The module classes must be the copies keyring's own files resolve (core's own @credo-ts), or the DI tokens differ.
const credoCore = require(require.resolve("@credo-ts/core", { paths: [CORE] }));
const { DidKey, Kms, TypedArrayEncoder } = credoCore;
const credoOfProofs = require(require.resolve("@credo-ts/core", { paths: [`${KR_ROOT}/packages/trust-tasks`] }));

const signer = ed25519Signer(seedOf(0x4b));
const did = didKeyFromEd25519(signer.publicKey);
const keyIds = new Set([TypedArrayEncoder.toBase58(signer.publicKey), did.slice("did:key:".length)]);

async function resolveDidDocument(d: string) {
  if (!d.startsWith("did:key:")) throw new Error(`the host resolves only did:key (${d})`);
  return DidKey.fromDid(d).didDocument;
}
/** The agent keyring's `signDocumentProof` needs: a DID resolver, the DID record lookup and a KMS holding the one key (class D). */
function makeAgent() {
  const kms = { sign: async (o: { keyId: string; data: Uint8Array }) => { if (!keyIds.has(o.keyId)) throw new Error(`the host KMS holds no key ${o.keyId}`); return { signature: signer.sign(o.data) }; } };
  const singletons = new Map<unknown, unknown>([[Kms.KeyManagementApi, kms], [credoOfProofs.Kms.KeyManagementApi, kms]]);
  const dependencyManager = { resolve: (t: unknown) => { if (singletons.has(t)) return singletons.get(t); throw new Error(`host container cannot resolve ${String(t)}`); } };
  const logger = { info() {}, warn() {}, debug() {}, error() {}, trace() {} };
  return { config: { logger }, dependencyManager, context: { dependencyManager }, dids: { resolveDidDocument, getCreatedDids: async () => [] } };
}
const agent = makeAgent();

const git = (dir: string, ...a: string[]) => { try { return execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim(); } catch { return "unknown"; } };
const hostCtx = { core: CORE, tt: TT, agent: () => agent, did, require, credo: credoCore };
const emitter = makeEmitter(hostCtx);
const reactor = makeReactor(hostCtx);

const refused = () => { throw new Error("the keyring adapter captures the documents keyring builds; it serves nothing"); };
const adapter = {
  // The suite-side wrapper (adapter.ts) composes the full declaration; the host reports what only it can know: what it emitted and the commit.
  capabilities: async () => ({ emits: await emitter.types(), commit: process.env.KR_COMMIT ?? git(KR_ROOT, "rev-parse", "--short=9", "HEAD"), ref: process.env.KR_REF ?? "unknown" }),
  provision: async (roles: string[]) => Object.fromEntries(roles.map((r) => [r, { vid: did, transportAddress: "in-process", keyCustody: "iut" }])),
  trust: async () => undefined,
  setClock: refused, advance: refused, send: refused, restart: refused,
  // `react`: run one reaction flow of keyring's own code against a scripted VTA (reactions.ts); the result is a JSON value, not a Trust Task document.
  trigger: async (action: string, args: Record<string, unknown>) => {
    if (action !== "react") return refused();
    return { documents: [JSON.stringify(await reactor.run(args as never))] };
  },
  observe: async (q: { query: string }) => { if (q.query === "emitReport") return { value: emitter.report() }; if (q.query === "handled" || q.query === "stored") return { value: 0 }; /* this adapter holds and handles nothing */ return refused(); },
  reset: async () => undefined,
  snapshot: async () => "none",
  diff: async () => ({ changed: false }),
  verifyProof: refused,
  emit: async (p: { type: string }) => ({ documents: (await emitter.emit(p.type)).docs.map((d: unknown) => JSON.stringify(d)) }),
};

function readBody(req: import("node:http").IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => { size += c.length; if (size > MAX_BODY_BYTES) reject(new Error("too large")); else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

test("serve the adapter contract until stopped", async () => {
  jest.restoreAllMocks();
  jest.spyOn(Date, "now").mockRestore?.(); // jestSetup pins Date.now(); the documents must read one real clock
  let stop: () => void = () => undefined;
  const stopped = new Promise<void>((r) => (stop = r));
  let chain: Promise<void> = Promise.resolve();
  const server = createServer((req, res) => {
    chain = chain.then(async () => {
      try {
        const body = await readBody(req);
        if (req.url === "/shutdown") { res.writeHead(200).end("bye"); stop(); return; }
        const out = await dispatch(adapter as never, JSON.parse(body));
        const text = JSON.stringify(out);
        res.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(text) }).end(text);
      } catch {
        if (!res.headersSent) res.writeHead(400).end("bad request");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  if (PORT_FILE) writeFileSync(PORT_FILE, String(port));
  await stopped;
  server.close();
});
