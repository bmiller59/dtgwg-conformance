// SPDX-License-Identifier: Apache-2.0
// Class C rows of the HCP census (docs/41 section 4.1): the approver vectors and the other client-side reaction vectors added to RX-HCP (ids 020 and up), and
// the token-leak check of EM-HCP. None of these tests needs keyring: they prove each vector can fail (every pointer it asserts, flipped in a stand-in adapter,
// fails a firm vector and is recorded on a CLARIFY one), that the honesty rules hold, and that the emit check catches a leaked token.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { join } from "node:path";
import type { Capabilities } from "../src/adapter/contract.ts";
import { ReferenceAdapter } from "../src/adapters/reference/reference.ts";
import { SCENARIOS } from "../src/adapters/keyring/reactions.ts";
import { buildHcpReact } from "../src/hcp/build-react.ts";
import { tokenLeaks } from "../src/hcp/emit.ts";
import { runSuite } from "../src/runner/suite.ts";
import { loadSuite } from "../src/vectors/load.ts";
import { FIXTURES, VECTORS } from "./helpers.ts";

const { file } = buildHcpReact();
const NEW = file.vectors.filter((v) => Number(v.id.slice(-3)) > 19);

function setPointer(root: Record<string, any>, ptr: string, value: unknown): void {
  const keys = ptr.split("/").slice(1);
  let o = root;
  for (const k of keys.slice(0, -1)) o = (o[k] ??= {});
  o[keys[keys.length - 1]!] = value;
}

describe("RX-HCP class C vectors: what they claim", () => {
  it("adds the approver, ladder, import-guard, directive and next-step vectors after the 19 reaction vectors", () => {
    assert.equal(file.vectors.length, 40);
    assert.equal(NEW.length, 21);
    assert.ok(SCENARIOS.includes("approve" as never));
  });
  it("every new vector that is not firm names the class of its CLARIFY in vectors-src/clarify-classes.json", async () => {
    const classes = JSON.parse((await import("node:fs")).readFileSync(join(import.meta.dirname, "..", "vectors-src", "clarify-classes.json"), "utf8")).vectors as Record<string, { class: string }>;
    for (const v of NEW) assert.equal(classes[v.id] !== undefined, v.clarify !== null, v.id);
  });
  it("the one firm approver vector rests on specification text: no decision is sent until the person acts", () => {
    const firm = NEW.filter((v) => v.clarify === null);
    assert.deepEqual(firm.map((v) => v.title), ["no decision is sent until the person acts"]);
    assert.ok(firm[0]!.spec.some((l) => /grants\/request\/0\.3\/spec\.md:129/.test(l)));
  });
  it("the approver vectors that read a duty off the provider are classed as the suite's reading, never as a rule the text states", () => {
    for (const v of NEW.filter((x) => x.title.startsWith("the approve view tells"))) {
      assert.match(v.clarify ?? "", /puts on the provider|MUST that the text/, v.id);
      assert.ok(v.spec.some((l) => l.startsWith("Not spec text")), v.id);
    }
  });
});

describe("RX-HCP class C vectors: each can fail (stand-in adapter, not an oracle of keyring)", () => {
  const suite = loadSuite(join(VECTORS, "hcp-emit"));
  const stand = (flip?: { id: string; pointer: string; value: unknown }) => {
    class Stub extends ReferenceAdapter {
      override async capabilities(): Promise<Capabilities> {
        const c = await super.capabilities();
        return { ...c, optional: [...c.optional, "react.vta"] };
      }
      override async observe(q: Parameters<ReferenceAdapter["observe"]>[0]) { return q.query === "handled" || q.query === "stored" ? { value: 0 } : super.observe(q); }
      override async trigger(action: string, args: Record<string, unknown> = {}) {
        if (action !== "react") return super.trigger(action, args);
        const v = file.vectors.find((x) => JSON.stringify(x.steps[0]!.trigger!.args) === JSON.stringify(args))!;
        const out: Record<string, unknown> = {};
        for (const [p, val] of Object.entries(v.steps[0]!.expect!.pointer!)) setPointer(out, p, val);
        if (flip !== undefined && flip.id === v.id) setPointer(out, flip.pointer, flip.value);
        return { documents: [JSON.stringify({ scenario: args.scenario, ...out })] };
      }
    }
    return new Stub({ plain: false });
  };
  const run = async (a: ReferenceAdapter) => (await runSuite({ adapter: a, suite, tier: 1, today: "2026-12-20", fixtureRoot: FIXTURES })).results;
  it("with the asserted outcomes every new vector is PASS (firm) or CLARIFY", async () => {
    const r = await run(stand());
    for (const v of NEW) assert.equal(r.find((x) => x.id === v.id)!.status, v.clarify === null ? "PASS" : "CLARIFY", v.id);
  });
  it("flipping any one asserted value is detected: FAIL on a firm vector, a recorded failure on a CLARIFY one", async () => {
    for (const v of NEW) {
      for (const ptr of Object.keys(v.steps[0]!.expect!.pointer!)) {
        const r = await run(stand({ id: v.id, pointer: ptr, value: "__flipped__" }));
        const x = r.find((y) => y.id === v.id)!;
        assert.equal(x.status, v.clarify === null ? "FAIL" : "CLARIFY", `${v.id} ${ptr}`);
        assert.match(JSON.stringify(x), new RegExp(`pointer ${ptr.replace(/\//g, "\\/")}`), `${v.id} ${ptr}`);
      }
    }
  });
});

describe("EM-HCP token rule (grants/revoke 0.1:120): an emitted document carries no token outside the payload's accessToken", () => {
  const doc = (over: Record<string, unknown> = {}) => ({ id: "urn:uuid:1", type: "t", issuer: "did:key:z6Mk", recipient: "did:web:p", threadId: "urn:uuid:1", payload: { grantId: "g" }, ...over });
  it("a document with no token, or a token only as the payload's accessToken, is clean", () => {
    assert.deepEqual(tokenLeaks(doc()), []);
    assert.deepEqual(tokenLeaks(doc({ payload: { accessToken: "secret-token-value" } })), []);
    assert.deepEqual(tokenLeaks(doc({ ext: { "https://example.test/x": { note: "hello" } } })), []);
  });
  it("a token member in ext, at any depth, is caught", () => {
    assert.match(tokenLeaks(doc({ ext: { "https://example.test/x": { accessToken: "a" } } })).join(), /carried in ext/);
    assert.match(tokenLeaks(doc({ ext: { token: "a" } })).join(), /carried in ext/);
  });
  it("a token copied into another member of the document is caught", () => {
    assert.match(tokenLeaks(doc({ payload: { accessToken: "secret-token-value" }, ext: { note: "secret-token-value" } })).join(), /copied outside/);
    assert.match(tokenLeaks(doc({ payload: { accessToken: "secret-token-value" }, threadId: "secret-token-value" })).join(), /copied outside/);
  });
});
