// SPDX-License-Identifier: Apache-2.0
// The wait the VTI in-process adapter takes when the VTA rate-limits its operator snapshot (a fast run of vectors).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { retryAfterMs } from "../src/adapters/vti-inprocess/adapter.ts";

describe("retryAfterMs", () => {
  it("reads retryAfterSecs from a rate-limited answer", () => {
    assert.equal(retryAfterMs('{"error":"rate_limited","retryAfterSecs":2}'), 2100);
  });
  it("defaults to one second and caps at ten", () => {
    assert.equal(retryAfterMs("not json"), 1100);
    assert.equal(retryAfterMs('{"retryAfterSecs":0}'), 1100);
    assert.equal(retryAfterMs('{"retryAfterSecs":999}'), 10100);
  });
});
