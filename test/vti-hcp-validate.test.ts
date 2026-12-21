// SPDX-License-Identifier: Apache-2.0
// The HCP row's `validatePayload` (group HCP, docs/39): the adapter hands the payload to the host, whose route calls VTI's own schema index and checker.
// No host binary is needed here: a stand-in control function answers, so what is tested is the adapter's mapping (the schema key, the verdict, the
// refusal to invent a verdict for a type VTI holds no schema for). The Rust route itself is exercised by a real run (docs/40 section 4).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { VtiHcpProvider, payloadCheckRequest } from "../src/adapters/vti-hcp/adapter.ts";
import type { Ctl } from "../src/adapters/vti-hcp/host.ts";

const T = "https://trusttasks.org/spec/hcp/entries/create/0.1";

describe("HCP row: validatePayload through the host's own validator", () => {
  it("a request type (suffix or bare) is asked under the bare Type URI, a response under #response, and the envelope is not sent", () => {
    assert.deepEqual(payloadCheckRequest({ type: `${T}#request`, payload: { a: 1 }, id: "x" }), { type: T, payload: { a: 1 } });
    assert.deepEqual(payloadCheckRequest({ type: T, payload: 5 }), { type: T, payload: 5 });
    assert.deepEqual(payloadCheckRequest({ type: `${T}#response`, payload: {} }), { type: `${T}#response`, payload: {} });
    assert.throws(() => payloadCheckRequest({ payload: {} }), /no `type`/);
  });
  const provider = (answer: Record<string, unknown>, seen: unknown[] = []): VtiHcpProvider => {
    const ctl: Ctl = async (path, body) => { seen.push([path, body]); return answer; };
    return new VtiHcpProvider({ controlUrl: "http://127.0.0.1:1", version: "test" }, ctl);
  };
  it("returns the host's verdict and reason, calling hcp/validate-payload", async () => {
    const seen: unknown[] = [];
    const bad = await provider({ known: true, valid: false, reason: "missing property" }, seen).validatePayload({ document: { type: `${T}#request`, payload: {} } });
    assert.deepEqual(bad, { valid: false, reason: "missing property" });
    assert.deepEqual(seen, [["hcp/validate-payload", { type: T, payload: {} }]]);
    assert.deepEqual(await provider({ known: true, valid: true }).validatePayload({ document: { type: T, payload: {} } }), { valid: true });
  });
  it("a type VTI holds no schema for is an error, never a verdict", async () => {
    await assert.rejects(() => provider({ known: false }).validatePayload({ document: { type: `${T}#request`, payload: {} } }), /holds no payload schema/);
  });
});
