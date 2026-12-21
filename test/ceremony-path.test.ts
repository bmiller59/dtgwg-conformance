// SPDX-License-Identifier: Apache-2.0
// The payload path of the ceremony runner (src/ceremony/path.ts): dotted members, array indexes, selecting an array element by a member's value, and the includes test.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { arrayIncludes, pathSegments, readPath } from "../src/ceremony/path.ts";

const doc = { events: [{ eventType: "grant.issued", grantId: "g1", participants: { initiator: { role: "management-client" } } }, { eventType: "context.read", grantId: "g1" }, { eventType: "context.read", grantId: "g2" }], supportedTypes: ["https://x/a/0.1", { type: "https://x/b/0.2" }] };

describe("ceremony payload paths", () => {
  it("splits on dots outside square brackets", () => assert.deepEqual(pathSegments("events.[eventType=grant.issued].grantId"), ["events", "[eventType=grant.issued]", "grantId"]));
  it("reads dotted members and array indexes as before", () => {
    assert.equal(readPath(doc, "events.0.eventType"), "grant.issued");
    assert.equal(readPath(doc, "events.0.participants.initiator.role"), "management-client");
    assert.equal(readPath(doc, "events.9.eventType"), undefined);
    assert.equal(readPath(doc, "nothing.here"), undefined);
    assert.equal(readPath(doc, "events.-1.grantId"), "g2");
    assert.equal(readPath(doc, "events.-9.grantId"), undefined);
  });
  it("selects the first element whose member has the value, or all of them", () => {
    assert.equal(readPath(doc, "events.[eventType=context.read].grantId"), "g1");
    assert.deepEqual(readPath(doc, "events.[*eventType=context.read]"), [doc.events[1], doc.events[2]]);
    assert.equal((readPath(doc, "events.[*eventType=context.read]") as unknown[]).length, 2);
    assert.equal(readPath(doc, "events.[eventType=rule.set].grantId"), undefined);
    assert.deepEqual(readPath(doc, "events.[*eventType=rule.set]"), []);
    assert.equal(readPath(doc, "supportedTypes.[eventType=x]"), undefined);
  });
  it("includes finds a string element or an object element by its type", () => {
    assert.ok(arrayIncludes(doc.supportedTypes, "https://x/a/0.1"));
    assert.ok(arrayIncludes(doc.supportedTypes, "https://x/b/0.2"));
    assert.ok(!arrayIncludes(doc.supportedTypes, "https://x/b/0.3"));
    assert.ok(!arrayIncludes("not an array", "x"));
  });
});
