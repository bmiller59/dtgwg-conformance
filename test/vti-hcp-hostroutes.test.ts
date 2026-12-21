// SPDX-License-Identifier: Apache-2.0
// The HCP row's optional capabilities that depend on what the host really does (docs/47): `hcpHeldContext` is offered because the host holds a VTA
// context for every context a setting names; `hcpTestClock` is not, because VTI reads the wall clock directly. No host binary is needed: the host's
// routes are read as source (they are exercised by a real run, results/runs/2026-12-21-vti-hcp-hostroutes-*).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { VtiHcpProvider } from "../src/adapters/vti-hcp/adapter.ts";
import type { Ctl } from "../src/adapters/vti-hcp/host.ts";

const ctl: Ctl = async () => ({});
/** A stand-in for the host: `/ctl/info`, `/ctl/token`, and the VTA's `/trust-tasks` answering discovery with no types (the calls `capabilities()` makes). */
const host = createServer((req, res) => {
  const origin = `http://127.0.0.1:${(host.address() as AddressInfo).port}`;
  const url = req.url ?? "";
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(url === "/ctl/info" ? { baseUrl: origin, vtaDid: "did:example:vta" } : url === "/ctl/token" ? { token: "t" } : url === "/trust-tasks" ? { payload: { supportedTypes: [] } } : {}));
});
let controlUrl = "";
const rust = (f: string): string => readFileSync(new URL(`../src/adapters/vti-inprocess/rust/src/${f}`, import.meta.url), "utf8");

describe("HCP row: optional capabilities that follow the host", () => {
  before(async () => { await new Promise<void>((ok) => host.listen(0, "127.0.0.1", ok)); controlUrl = `http://127.0.0.1:${(host.address() as AddressInfo).port}`; });
  after(() => { host.close(); });
  it("the ceremony provider offers hcpHeldContext and never hcpTestClock", async () => {
    const c = await new VtiHcpProvider({ controlUrl, version: "test", hcpCeremony: true }, ctl).capabilities();
    assert.ok(c.optional.includes("hcpHeldContext"));
    assert.ok(!c.optional.includes("hcpTestClock"));
  });
  it("a provider without the ceremony host does not offer hcpHeldContext (no route behind it)", async () => {
    const c = await new VtiHcpProvider({ controlUrl, version: "test" }, ctl).capabilities();
    assert.ok(!c.optional.includes("hcpHeldContext"));
  });
  it("the host route that backs it exists, creates the context through VTI's own call, and configure holds the contexts a setting names before it stores it", () => {
    assert.match(rust("main.rs"), /\.route\("\/ctl\/hcp\/context", post\(hcp::context\)\)/);
    const hcp = rust("hcp.rs");
    assert.match(hcp, /vta_service::contexts::create_context\(&ctx\.contexts_ks/);
    assert.ok(hcp.indexOf("hold_context(ctx, &src.context_id)") < hcp.indexOf("put_context_sources(&rec)"));
  });
  it("the host does not fake time: no clock override of the provider appears in it", () => {
    for (const f of ["main.rs", "hcp.rs"]) assert.doesNotMatch(rust(f), /libfaketime|FAKETIME|clock_settime|set_now\(/, f);
  });
});
