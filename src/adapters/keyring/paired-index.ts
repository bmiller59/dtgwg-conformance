// SPDX-License-Identifier: Apache-2.0
// `--participant 'K=module:src/adapters/keyring/paired-index.ts'` (the ceremony runner): the paired keyring Management Client (paired.ts). It starts keyring's jest
// host through the launcher (stdio, same machine; environment as in launcher.ts: KR_ROOT, KR_NODE, ...) and shares the in-process VTA host of the HCP row
// (VTI_INPROCESS_BIN or VTI_HCP_CONTROL_URL, src/adapters/vti-hcp/host.ts) with the other participants of the run.
import { rpcAdapterFromSpec } from "../../adapter/client.ts";
import type { Adapter } from "../../adapter/contract.ts";
import { ctlOf, hostUrl } from "../vti-hcp/host.ts";
import { versionText } from "../vti-hcp/index.ts";
import { createPairedAdapter } from "./paired.ts";

export async function createAdapter(_opts: Record<string, string> = {}): Promise<Adapter> {
  const controlUrl = await hostUrl();
  const upstream = rpcAdapterFromSpec("stdio:node --experimental-strip-types --disable-warning=ExperimentalWarning src/adapters/keyring/launcher.ts", { timeoutMs: 300000 });
  // the launcher already serves the composing KeyringAdapter over stdio; `upstream` is that adapter
  return createPairedAdapter({ krHost: upstream, ctl: ctlOf(controlUrl), version: versionText() });
}
