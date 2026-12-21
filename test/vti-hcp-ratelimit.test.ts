// SPDX-License-Identifier: Apache-2.0
// The HCP provider row waits out a rate-limited snapshot by moving the host's manual operation-budget clock (it never moves on its own).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { VtiHcpProvider } from "../src/adapters/vti-hcp/adapter.ts";

class Probe extends VtiHcpProvider {
  wait(body: string): Promise<void> { return this.waitRateLimit(body); }
}

describe("VtiHcpProvider rate-limit wait", () => {
  it("advances the host clock by the stated retry time, rounded up", async () => {
    const seen: { path: string; body: unknown }[] = [];
    const p = new Probe({ controlUrl: "http://127.0.0.1:1", version: "test" }, async (path, body) => { seen.push({ path, body }); return {}; });
    await p.wait('{"error":"rate_limited","retryAfterSecs":1}');
    assert.deepEqual(seen, [{ path: "hcp/clock", body: { advanceSecs: 2 } }]);
  });
});
