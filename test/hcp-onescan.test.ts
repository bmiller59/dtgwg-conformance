// SPDX-License-Identifier: Apache-2.0
// The share-report rules of the reference HCP provider (docs/48, hcp/shares/report 0.1): the share allowed and recorded, the share refused and still recorded, the checks of domain, purpose, onwardSharing
// and entry, and the token. Every probe passes on the oracle and fails on the mutant that breaks its rule (HCP_SHARE_MUTANT_IDS). Never a statement about a platform.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HCP_SHARE_MUTANTS, HCP_SHARE_MUTANT_IDS } from "../src/adapters/reference/hcp-onescan.ts";
import type { HcpShareMutant } from "../src/adapters/reference/hcp-onescan.ts";
import { HCP_URI, hcpUri } from "../src/adapters/reference/hcp-provider.ts";
import { ACCESS, PURPOSE, World, code } from "./hcp-world.ts";
import type { Doc } from "./hcp-world.ts";

const SHR = hcpUri("hcp/shares/report", "0.1");
const WITH_SHARING = (o: Doc = { domains: ["restaurants.example"] }): Doc[] => [{ ...ACCESS[0], onwardSharing: o }];
/** A grant (with the access given), one entry disclosed under it; the refs the query returned. */
async function granted(w: World, access: Doc[]): Promise<{ token: string; grantId: string; refs: string[] }> {
  const { thread } = await w.request(w.client, { access });
  await w.decide(thread, "approve");
  const reply = (await w.resubmit(thread, w.client, { access }))!;
  const token = reply.payload.accessToken as string;
  await w.create();
  const q = (await w.query(token))!;
  return { token, grantId: reply.payload.grant.grantId, refs: (q.payload.entries as Doc[]).map((e) => e.ref as string) };
}
const report = (w: World, token: string, refs: string[], o: { domain?: string; purpose?: string; as?: { did: string; sign: any } } = {}): Promise<Doc | null> =>
  w.send(w.doc(o.as ?? w.client, SHR, { recipient: { domain: o.domain ?? "restaurants.example", name: "Example Bistro" }, refs, purpose: o.purpose ?? PURPOSE, sharedAt: "2026-12-12T09:55:00Z", accessToken: token }));
const shared = async (w: World): Promise<Doc[]> => ((await w.send(w.doc(w.manager, hcpUri("hcp/audit/read", "0.1"), { eventType: "context.shared", limit: 100 })))!.payload.events as Doc[]);

const PROBES: Record<HcpShareMutant, (w: World) => Promise<void>> = {
  async shareNotRecordedWhenRefused(w) { const g = await granted(w, ACCESS); await report(w, g.token, g.refs); assert.equal((await shared(w)).length, 1); },
  async shareRefusedRecordedPermitted(w) { const g = await granted(w, ACCESS); await report(w, g.token, g.refs); assert.equal((await shared(w))[0]!.data.permitted, false); },
  async shareNotRecordedWhenAllowed(w) { const g = await granted(w, WITH_SHARING()); await report(w, g.token, g.refs); assert.equal((await shared(w)).length, 1); },
  async shareRefusedAnswersOk(w) { const g = await granted(w, ACCESS); assert.equal(code(await report(w, g.token, g.refs)), "permissionDenied"); },
  async shareNeedsNoOnwardSharing(w) { const g = await granted(w, ACCESS); assert.equal(code(await report(w, g.token, g.refs)), "permissionDenied"); },
  async shareDomainNotChecked(w) { const g = await granted(w, WITH_SHARING()); assert.equal(code(await report(w, g.token, g.refs, { domain: "elsewhere.example" })), "permissionDenied"); },
  async sharePurposeNotChecked(w) { const g = await granted(w, WITH_SHARING()); assert.equal(code(await report(w, g.token, g.refs, { purpose: "https://purposes.example/marketing" })), "permissionDenied"); },
  async shareUnknownRefAllowed(w) { const g = await granted(w, WITH_SHARING()); assert.equal(code(await report(w, g.token, ["ref-never-disclosed"])), "permissionDenied"); },
  async shareEventNamesRef(w) { const g = await granted(w, WITH_SHARING()); await report(w, g.token, g.refs); assert.ok(!g.refs.includes((await shared(w))[0]!.data.entries[0]), "the log names the id"); },
  async shareReportedBy(w) { const g = await granted(w, WITH_SHARING()); await report(w, g.token, g.refs); assert.equal((await shared(w))[0]!.participants.initiator.role, "context-client"); },
};

describe("the reference HCP provider's share-report rules (docs/48)", () => {
  it("every share mutant has a probe", () => { assert.deepEqual(Object.keys(PROBES).sort(), [...HCP_SHARE_MUTANT_IDS].sort()); });
  for (const m of HCP_SHARE_MUTANT_IDS) {
    it(`${m}: the oracle satisfies the probe`, async () => { await PROBES[m](await World.make()); });
    it(`${m}: the mutant fails the probe (${HCP_SHARE_MUTANTS[m].slice(0, 60)}...)`, async () => { await assert.rejects(async () => PROBES[m](await World.make([m])), m); });
  }
  it("an allowed share is answered with the empty object and recorded once; a re-delivered document is not recorded twice", async () => {
    const w = await World.make(); const g = await granted(w, WITH_SHARING());
    const d = w.doc(w.client, SHR, { recipient: { domain: "restaurants.example", name: "Example Bistro" }, refs: g.refs, purpose: PURPOSE, sharedAt: "2026-12-12T09:55:00Z", accessToken: g.token });
    const r = (await w.send(d))!; assert.equal(r.type, `${SHR}#response`); assert.deepEqual(r.payload, {});
    await w.send(d); assert.equal((await shared(w)).length, 1); assert.equal((await shared(w))[0]!.data.permitted, true);
  });
  it("a token another client holds, and a token of a revoked grant, are refused before anything is recorded", async () => {
    const w = await World.make(); const g = await granted(w, WITH_SHARING());
    assert.equal(code(await report(w, g.token, g.refs, { as: w.other })), "permissionDenied");
    await w.revoke(g.grantId); assert.equal(code(await report(w, g.token, g.refs)), "hcp:invalidToken");
    assert.equal((await shared(w)).length, 0); void HCP_URI;
  });
});
