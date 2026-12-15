// SPDX-License-Identifier: Apache-2.0
// Group HCP-REST (vectors/hcp/hcp-rest.json): the one behavioural vector of the HCP set that needs no provider state, a plain `send` over the HTTPS door.
// An `hcp/*` document that arrives over HTTPS, where the transport authenticates no sender the provider could bind a token to, is refused with
// `permissionDenied`. The refusal is VTI's own rule (VTI hcp.md: `hcp/*` is accepted only over TSP or DIDComm); no HCP task text states it, so the vector is a CLARIFY
// (spec-silent) and says so: it records documented VTI behaviour, it does not assert a specification rule.
import type { Vector, VectorFile } from "../vectors/types.ts";
import { hcpSource } from "./source.ts";

const TYPE = "https://trusttasks.org/spec/hcp/grants/revoke/0.1";
export const REST_CLARIFY = "no HCP task text says how a provider answers an hcp/* document that arrives over a carrier with no sender binding (HTTPS); the refusal is VTI's own rule (VTI hcp.md), recorded as the platform's documented behaviour, not as a specification rule";

export function buildHcpRest(): VectorFile {
  const source = hcpSource("hcp/grants/revoke", "0.1");
  const specPath = "specs/hcp/grants/revoke/0.1/spec.md";
  const v: Vector = {
    id: "HCP-REST-001",
    title: "hcp/grants/revoke 0.1 sent over the HTTPS door is refused with permissionDenied and revokes nothing (hcp/* is carried over TSP or DIDComm only)",
    tier: 1,
    spec: [
      `${specPath}:89-95 (the revocation's authority is the Management Client's; the proof establishes which client sent it)`,
      `${specPath}:177 (not authorized is permissionDenied)`,
      "VTI hcp.md: hcp/* is accepted only over TSP or DIDComm, where the carrier binds the sender; over REST every hcp/* document is refused (not spec text, see clarify)",
    ],
    clarify: REST_CLARIFY,
    requires: ["binding:https", TYPE],
    source,
    steps: [{
      send: { document: { id: "$id(h1)", type: TYPE, issuer: "$A", recipient: "$iut", issuedAt: "$now+0s", payload: { grantId: "urn:uuid:5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6a80" } } },
      expect: { disposition: "error", code: "permissionDenied", noSideEffect: true },
    }],
  } as Vector;
  return { format: "tt-conformance-vectors/0.1", group: "HCP-REST", family: "hcp", clock: { start: "2026-11-12T10:00:00Z" }, vectors: [v] };
}
