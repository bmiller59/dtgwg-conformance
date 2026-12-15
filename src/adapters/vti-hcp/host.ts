// SPDX-License-Identifier: Apache-2.0
// Start, share and talk to the in-process VTA host of the HCP row (the Rust host of src/adapters/vti-inprocess/rust, built with the `hcp`
// feature and run with VTI_INPROCESS_TRANSPORTS=1). One host per process, shared by every participant of a ceremony run and killed when the
// process ends. The host only carries bytes (it never signs a Trust Task document): this module is the whole of the adapter's contact with it.
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";

export interface Ctl {
  (path: string, body?: unknown, timeoutMs?: number): Promise<Record<string, unknown>>;
}

/** A control function over the host's `/ctl/<path>` routes (JSON in, JSON out; an `error` member or a non-JSON answer throws). */
export function ctlOf(controlUrl: string): Ctl {
  const base = controlUrl.replace(/\/+$/, "");
  return async (path, body = {}, timeoutMs = 90_000) => {
    const res = await fetch(`${base}/ctl/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    let out: unknown;
    try { out = JSON.parse(text); } catch { out = undefined; }
    if (typeof out !== "object" || out === null || Array.isArray(out)) throw new Error(`host ${path}: HTTP ${res.status} ${text.slice(0, 200)}`);
    const o = out as Record<string, unknown>;
    if (typeof o.error === "string") throw new Error(`host ${path}: ${o.error}`);
    return o;
  };
}

let shared: Promise<string> | undefined;
let child: ChildProcess | undefined;

/** The control address of the host: `VTI_HCP_CONTROL_URL` (a host already running), else the binary named by `VTI_INPROCESS_BIN`, started once per process. */
export function hostUrl(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  if (env.VTI_HCP_CONTROL_URL !== undefined && env.VTI_HCP_CONTROL_URL !== "") return Promise.resolve(env.VTI_HCP_CONTROL_URL);
  if (shared !== undefined) return shared;
  const bin = env.VTI_INPROCESS_BIN;
  if (bin === undefined || bin === "") return Promise.reject(new Error("VTI_INPROCESS_BIN must name a host binary built with the hcp feature (or VTI_HCP_CONTROL_URL a host that is running); see the header of src/adapters/vti-hcp/adapter.ts"));
  shared = new Promise<string>((ok, fail) => {
    const c = spawn(bin, [], { stdio: ["ignore", "pipe", "inherit"], env: { ...env, VTI_INPROCESS_TRANSPORTS: "1" } });
    child = c;
    const timer = setTimeout(() => fail(new Error("the host did not report its control address in time")), Number(env.VTI_HOST_TIMEOUT_MS ?? 120_000));
    let buf = "";
    c.stdout.on("data", (d: Buffer) => {
      buf += d.toString();
      const line = buf.split("\n").find((l) => l.startsWith("{"));
      if (line !== undefined) { clearTimeout(timer); ok(String((JSON.parse(line) as { control: string }).control)); }
    });
    c.on("exit", () => { clearTimeout(timer); fail(new Error("the host exited before it was ready")); });
  });
  process.once("exit", () => { child?.kill("SIGTERM"); });
  return shared;
}
