// SPDX-License-Identifier: Apache-2.0
// The suite-side adapter of the keyring row: it forwards to the jest host (keyring-host.jest.ts) and composes the declaration (capabilities.ts)
// from what the host emitted and the HCP specifications the suite vendors. Every method except `emit` and `capabilities` is refused or inert:
// this adapter measures what keyring's own code emits, nothing it serves.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Adapter, Capabilities, EmitParams, EmitResult, ObserveQuery, ObserveResult, ProvisionedRole, SendParams, SendResult } from "../../adapter/contract.ts";
import { HCP_DIR, loadHcpTasks } from "../../hcp/catalog.ts";
import { keyringCapabilities } from "./capabilities.ts";

/** The task-force commit of the vendored HCP specifications. */
export const tfCommitOfVendoredHcp = (): string => (JSON.parse(readFileSync(join(HCP_DIR, "PROVENANCE.json"), "utf8")) as { commit: string }).commit;

export class KeyringAdapter implements Adapter {
  readonly upstream: Adapter;
  constructor(upstream: Adapter) {
    this.upstream = upstream;
  }
  async capabilities(): Promise<Capabilities> {
    const host = (await this.upstream.capabilities()) as unknown as { emits?: string[]; commit?: string; ref?: string };
    return keyringCapabilities({ commit: host.commit ?? "unknown", ref: host.ref ?? "unknown", emits: host.emits ?? [], hcpTypes: loadHcpTasks().map((t) => t.typeUri), tfCommit: tfCommitOfVendoredHcp() });
  }
  async emit(p: EmitParams): Promise<EmitResult> {
    return this.upstream.emit!(p);
  }
  private refused(): never {
    throw new Error("the keyring adapter captures the documents keyring builds; it serves nothing");
  }
  async provision(roles: string[]): Promise<Record<string, ProvisionedRole>> {
    return this.upstream.provision(roles);
  }
  async trust(): Promise<void> {}
  async setClock(): Promise<void> { this.refused(); }
  async advance(): Promise<void> { this.refused(); }
  async send(_p: SendParams): Promise<SendResult> { return this.refused(); }
  async trigger(action: string, args: Record<string, unknown>): Promise<{ documents: string[] }> {
    if (action !== "react") return this.refused();
    return this.upstream.trigger(action, args);
  }
  async observe(q: ObserveQuery): Promise<ObserveResult> { return this.upstream.observe(q); }
  async restart(): Promise<void> { this.refused(); }
  async reset(): Promise<void> {}
  async snapshot(): Promise<string> { return "none"; }
  async diff(): Promise<{ changed: boolean }> { return { changed: false }; }
  async verifyProof(): Promise<never> { return this.refused(); }
}
