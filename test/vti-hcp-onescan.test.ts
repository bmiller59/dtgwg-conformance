// SPDX-License-Identifier: Apache-2.0
// The documents the harness actors build for the single-scan families (docs/48): an onward-sharing request in a grant request and a share report. The builders only write what the scenario names.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BEHAVIOURAL_KINDS } from "../src/adapters/vti-hcp/adapter.ts";
import { grantRequestPayload, shareReportPayload } from "../src/adapters/vti-hcp/documents.ts";

describe("the harness documents of docs/48", () => {
  it("a grant request carries onwardSharing only where the scenario names it", () => {
    assert.equal(("onwardSharing" in (grantRequestPayload().access as any[])[0]), false);
    assert.deepEqual((grantRequestPayload(undefined, undefined, false, { domains: ["restaurants.example"] }).access as any[])[0].onwardSharing, { domains: ["restaurants.example"] });
  });
  it("a share report names the recipient organization, the refs, the purpose, the time and the token, and nothing else", () => {
    const p = shareReportPayload({ token: "t", refs: ["r1"], domain: "a.example" });
    assert.deepEqual(Object.keys(p).sort(), ["accessToken", "purpose", "recipient", "refs", "sharedAt"]);
    assert.deepEqual(p.recipient, { domain: "a.example", name: "Example Bistro" });
    assert.ok(BEHAVIOURAL_KINDS.includes("shares-report" as never));
  });
});
describe("the harness actors of docs/48: the removal notice, the fetch and the pushed grant", () => {
  it("the actors can build the kinds the scenarios name, and the scanned code's requestId meets the fetch-request schema", async () => {
    for (const k of ["removal-ack", "fetch-request", "site-offer", "issued-ack"]) assert.ok(BEHAVIOURAL_KINDS.includes(k as never), k);
    const { FETCH_REQUEST_ID } = await import("../src/adapters/vti-hcp/documents.ts");
    assert.match(FETCH_REQUEST_ID, /^[A-Za-z0-9_-]{22,256}$/);
  });
});
