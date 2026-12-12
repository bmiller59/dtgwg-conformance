// SPDX-License-Identifier: Apache-2.0
// `--adapter module:src/adapters/vti-hcp/index.ts[?role=P|C|K&ceremony=1]` loads this (in-process; configuration from the environment, see adapter.ts).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Adapter } from "../../adapter/contract.ts";
import { createHcpAdapter } from "./adapter.ts";
import { ctlOf, hostUrl } from "./host.ts";

export { HCP_NAME, HcpActor, VtiHcpProvider } from "./adapter.ts";

/** Version text: the VTI commit and vta-service version when VTI_ROOT names the export the host was built from; VTI_HCP_VERSION overrides. */
export function versionText(env: NodeJS.ProcessEnv = process.env): string {
  if (env.VTI_HCP_VERSION !== undefined && env.VTI_HCP_VERSION !== "") return env.VTI_HCP_VERSION;
  const root = env.VTI_ROOT;
  if (root === undefined || root === "") return "VTI version not recorded (set VTI_HCP_VERSION or VTI_ROOT)";
  let commit = "unknown", crate = "unknown";
  try { commit = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { /* an export without history */ }
  try { crate = /^version\s*=\s*"([^"]+)"/m.exec(readFileSync(join(root, "vta-service/Cargo.toml"), "utf8"))?.[1] ?? "unknown"; } catch { /* ignore */ }
  return `vta-service ${crate} @ VTI ${commit}`;
}

export async function createAdapter(opts: Record<string, string> = {}): Promise<Adapter> {
  const controlUrl = await hostUrl();
  return createHcpAdapter({ role: opts.role ?? "P", ceremony: opts.ceremony === "1", controlUrl, ctl: ctlOf(controlUrl), version: versionText() });
}
