// SPDX-License-Identifier: Apache-2.0
// keyring adapter launcher: the command behind `--adapter stdio:...`. It starts tessero-keyring's jest with the host (keyring-host.jest.ts),
// waits for the host's HTTP adapter server and serves the suite's stdio JSON-RPC contract through the composing adapter (adapter.ts).
//
//   KR_ROOT=<export of the keyring ref, dependencies installed> KR_NODE=<node 20.19.2> \
//   npm run suite -- --adapter 'stdio:node --experimental-strip-types src/adapters/keyring/launcher.ts' --out <dir>
//
// Environment: KR_ROOT (required: an EXPORT of the tessero-keyring ref with `yarn install` done; read only, never written), KR_NODE (the node that
// runs jest; keyring needs 20.19.2, default `node`), KR_COMMIT and KR_REF (recorded in the run; default: git in KR_ROOT, else unknown),
// KR_JEST_CACHE (default <os tmpdir>/kr-adapter/jest-cache), KR_HOST_TIMEOUT_MS (start-up bound, default 600000), KR_EMIT_DEBUG (a file for the
// builder errors the capture swallows). The suite and the host must run on the same machine.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rpcAdapterFromSpec } from "../../adapter/client.ts";
import { serveStdio } from "../../adapter/server.ts";
import { KeyringAdapter } from "./adapter.ts";

const here = dirname(fileURLToPath(import.meta.url));

export interface LaunchPlan {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
}

/** The command that runs the host under keyring's jest (pure, so it can be tested without starting anything). */
export function launchPlan(krRoot: string, portFile: string, jestCache: string, node = "node", hereDir = here, tmp = process.env.TMPDIR ?? join(tmpdir(), "kr-adapter")): LaunchPlan {
  const forwarded = ["KR_COMMIT", "KR_REF", "KR_EMIT_DEBUG"].filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k] as string]);
  return {
    command: "nice",
    args: ["-n", "10", node, join(krRoot, "node_modules/jest/bin/jest.js"), "--config", join(hereDir, "jest.config.cjs"), "--runInBand", "--watchman=false", "--forceExit", "--silent"],
    env: { KR_ROOT: krRoot, KR_HOST_PORT_FILE: portFile, KR_JEST_CACHE: jestCache, TMPDIR: tmp, TZ: "GMT", ...Object.fromEntries(forwarded) },
    cwd: join(krRoot, "packages/core"),
  };
}

async function waitForPort(portFile: string, timeoutMs: number, alive: () => boolean): Promise<number> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (!alive()) throw new Error("the jest host exited before it was listening (see its output above)");
    if (existsSync(portFile)) {
      const t = readFileSync(portFile, "utf8").trim();
      if (/^\d+$/.test(t)) return Number(t);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`the jest host did not start within ${timeoutMs} ms`);
}

async function main(): Promise<void> {
  process.umask(0o002);
  if (process.env.KR_ROOT === undefined) throw new Error("KR_ROOT is not set (an export of the tessero-keyring ref with its dependencies installed)");
  const krRoot = resolve(process.env.KR_ROOT);
  const jestCache = process.env.KR_JEST_CACHE ?? join(tmpdir(), "kr-adapter", "jest-cache");
  mkdirSync(jestCache, { recursive: true });
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "kr-host-"));
  const portFile = join(dir, "port");
  const plan = launchPlan(krRoot, portFile, jestCache, process.env.KR_NODE ?? "node");
  const child = spawn(plan.command, plan.args, { cwd: plan.cwd, env: { ...process.env, ...plan.env }, stdio: ["ignore", "inherit", "inherit"] });
  let exited = false;
  child.on("exit", () => (exited = true));
  const stop = async (): Promise<void> => {
    if (!exited) {
      try {
        const port = existsSync(portFile) ? readFileSync(portFile, "utf8").trim() : "";
        if (port !== "") await fetch(`http://127.0.0.1:${port}/shutdown`, { method: "POST", body: "{}" }).catch(() => undefined);
      } finally {
        setTimeout(() => child.kill("SIGTERM"), 3000).unref();
      }
    }
    rmSync(dir, { recursive: true, force: true });
  };
  try {
    const port = await waitForPort(portFile, Number(process.env.KR_HOST_TIMEOUT_MS ?? 600000), () => !exited);
    const upstream = rpcAdapterFromSpec(`http:http://127.0.0.1:${port}/`, { timeoutMs: 300000 });
    await serveStdio(new KeyringAdapter(upstream), process.stdin, process.stdout);
  } finally {
    await stop();
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    () => process.exit(0),
    (err: unknown) => {
      console.error((err as Error).message);
      process.exit(2);
    },
  );
}
