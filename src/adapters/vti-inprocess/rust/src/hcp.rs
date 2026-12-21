// SPDX-License-Identifier: Apache-2.0
// HCP carrier control routes of the in-process host (cargo feature `hcp`, transports mode). Lifted from VTI's own end-to-end test
// (`vta-service/tests/it/hcp_demo.rs`) and `MockVta`'s helpers (`register_mediator_account`, `grant_super_admin`, `seed_did_document`,
// `configure_messaging`).
//
// The host only CARRIES BYTES. The adapter builds and signs every Trust Task document; nothing here signs, re-stamps or decides. An
// actor is a carrier identity: a DID with a mediator account and an open session (an agent is a `did:webvh` over TSP, Keyring a `did:key`
// over DIDComm). The Ed25519 private key of an actor is `[seed; 32]`, so the adapter can sign with it.
use super::{Host, Shared, bad};
use affinidi_tdk::did_resolver::DIDCacheClient;
use affinidi_tdk::secrets_resolver::secrets::Secret;
use axum::{Json, extract::State};
use serde_json::{Value, json};
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use vta_sdk::didcomm_session::DIDCommSession;
use vta_sdk::session::TspSession;
use vta_sdk::session_hub::SessionHub;
use vta_service::trust_tasks::operation_budget::BudgetClock;

const DIDCOMM_ENVELOPE: &str = "https://trusttasks.org/binding/didcomm/0.1/envelope";

static CLOCK: OnceLock<BudgetClock> = OnceLock::new();
static MEDIATOR_URL: OnceLock<String> = OnceLock::new();

/// The operation budget's clock: manual, so it moves only when `/ctl/hcp/clock` moves it (one per host, kept across reset and restart).
pub fn clock() -> &'static BudgetClock {
    CLOCK.get_or_init(BudgetClock::manual)
}

pub fn set_mediator_url(url: String) {
    let _ = MEDIATOR_URL.set(url);
}

/// The `[messaging]` section a deployed VTA on this mediator has (`MockVta::configure_messaging`).
pub async fn configure_messaging(ctx: &vta_service::test_support::TestAppContext, id: &vta_service::test_support::VtaTransportIdentity) {
    ctx.state.config.write().await.messaging = Some(vti_common::config::MessagingConfig {
        mediator_url: MEDIATOR_URL.get().cloned().unwrap_or_default(),
        mediator_did: id.mediator_did.clone(),
        mediator_host: None,
        setup_acl: false,
        drain_inbox_on_start: false,
    });
}

enum Sess {
    Agent(TspSession),
    Keyring(DIDCommSession),
}

pub struct Actor {
    name: String,
    did: String,
    vm: String,
    public_key_multibase: String,
    kind: &'static str,
    seed: u8,
    sess: Sess,
    /// Every document received so far, in arrival order. Also the lock that serialises polling of the session.
    received: tokio::sync::Mutex<Vec<Value>>,
}

#[derive(Default)]
pub struct Hcp {
    hub: Option<Arc<SessionHub>>,
    resolver: Option<DIDCacheClient>,
    actors: Vec<Arc<Actor>>,
}

impl Hcp {
    /// Drop the sessions and the hub cleanly (an abandoned socket keeps reconnecting).
    pub async fn close(&mut self) {
        for a in self.actors.drain(..) {
            match &a.sess {
                Sess::Agent(s) => s.shutdown().await,
                Sess::Keyring(s) => s.shutdown().await,
            }
        }
        if let Some(hub) = self.hub.take() {
            hub.shutdown().await;
        }
        self.resolver = None;
    }

    fn find(&self, key: &str) -> Option<Arc<Actor>> {
        self.actors.iter().find(|a| a.name == key || a.did == key).cloned()
    }
}

fn ed25519(seed: u8) -> Secret {
    Secret::generate_ed25519(None, Some(&[seed; 32]))
}

fn public_multibase(seed: u8) -> String {
    ed25519(seed).get_public_keymultibase().expect("an Ed25519 public multibase")
}

/// The agent client's `did:webvh`, on a test domain (hcp_demo.rs `webvh`).
fn webvh(seed: u8) -> String {
    format!("did:webvh:QmZwdGm4Ux8bPEZ9kXqvTvKDZbyxGhAp3cVFgrmaxBe{seed:03}:agent.example")
}

/// The `did:webvh`'s document: one Ed25519 key for its proofs, an X25519 key for the notice's encryption, and TSP and DIDComm services at
/// the mediator (hcp_demo.rs `webvh_document`).
fn webvh_document(seed: u8, mediator_did: &str) -> Value {
    let did = webvh(seed);
    let x = Secret::generate_x25519(None, Some(&[seed ^ 0x5A; 32])).expect("an X25519 secret");
    json!({
        "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"],
        "id": did,
        "verificationMethod": [
            {"id": format!("{did}#key-0"), "type": "Multikey", "controller": did, "publicKeyMultibase": public_multibase(seed)},
            {"id": format!("{did}#key-1"), "type": "Multikey", "controller": did, "publicKeyMultibase": x.get_public_keymultibase().expect("an X25519 public multibase")},
        ],
        "authentication": [format!("{did}#key-0")],
        "assertionMethod": [format!("{did}#key-0")],
        "keyAgreement": [format!("{did}#key-1")],
        "service": [
            {"id": format!("{did}#tsp"), "type": "TSPTransport", "serviceEndpoint": mediator_did},
            {"id": format!("{did}#didcomm"), "type": "DIDCommMessaging", "serviceEndpoint": [{"uri": mediator_did, "accept": ["didcomm/v2"]}]},
        ],
    })
}

/// The agent's secrets, matching the keys `webvh_document` publishes.
fn webvh_secrets(seed: u8) -> Vec<Secret> {
    let did = webvh(seed);
    vec![
        Secret::generate_ed25519(Some(&format!("{did}#key-0")), Some(&[seed; 32])),
        Secret::generate_x25519(Some(&format!("{did}#key-1")), Some(&[seed ^ 0x5A; 32])).expect("an X25519 secret"),
    ]
}

fn describe(a: &Actor) -> Value {
    json!({"name": a.name, "did": a.did, "verificationMethod": a.vm, "publicKeyMultibase": a.public_key_multibase, "kind": a.kind})
}

pub async fn actor(State(h): State<Shared>, Json(req): Json<Value>) -> Json<Value> {
    let (Some(name), Some(kind)) = (req["name"].as_str(), req["kind"].as_str()) else { return bad("name and kind are required") };
    if kind != "agent" && kind != "keyring" {
        return bad("kind must be agent or keyring");
    }
    let Some(seed) = req["seed"].as_u64().filter(|s| (1..=255).contains(s)) else { return bad("seed must be 1..255") };
    let seed = seed as u8;
    let mut g = h.lock().await;
    if let Some(a) = g.hcp.find(name) {
        if a.kind != kind || a.seed != seed {
            return bad(format!("actor {name} exists with another kind or seed"));
        }
        return Json(describe(&a));
    }
    let Host { env, vta, hcp, .. } = &mut *g;
    match open_actor_parts(env, vta, hcp, name, kind, seed).await {
        Ok(a) => {
            let d = describe(&a);
            hcp.actors.push(a);
            Json(d)
        }
        Err(e) => bad(e),
    }
}

/// Open the actor's mediator account, session and (agent) DID document everywhere it is resolved.
async fn open_actor_parts(env: &Option<super::Env>, vta: &Option<super::Served>, hcp: &mut Hcp, name: &str, kind: &str, seed: u8) -> Result<Arc<Actor>, String> {
    let env = env.as_ref().ok_or("the HCP carrier needs VTI_INPROCESS_TRANSPORTS=1")?;
    let vta = vta.as_ref().ok_or("no VTA running")?;
    let ctx = vta.ctx();
    let vta_did = ctx.vta_did.clone();
    let mediator_did = env.identity.mediator_did.clone();
    let pk = public_multibase(seed);
    if kind == "keyring" {
        let did = format!("did:key:{pk}");
        // A mediator account and a super-admin ACL entry, as the demo gives Keyring.
        let _ = env.mediator.register_local_did(&did).await;
        vta_service::test_support::seed_acl_entry(&ctx.acl_ks, &did, vta_service::acl::Role::Admin, Vec::new()).await;
        let private = ed25519(seed).get_private_keymultibase().map_err(|e| e.to_string())?;
        let s = DIDCommSession::connect(&did, &private, &vta_did, &mediator_did).await.map_err(|e| format!("Keyring's DIDComm socket: {e}"));
        let s = s?;
        let vm = format!("{did}#{pk}");
        return Ok(Arc::new(Actor { name: name.into(), did, vm, public_key_multibase: pk, kind: "keyring", seed, sess: Sess::Keyring(s), received: Default::default() }));
    }
    let did = webvh(seed);
    let doc: affinidi_tdk::did_common::Document = serde_json::from_value(webvh_document(seed, &mediator_did)).map_err(|e| format!("the agent's DID document: {e}"))?;
    // The VTA's cache (shared by its messaging stack) and the embedded mediator's resolver.
    if let Some(mut r) = ctx.state.did_resolver.clone() {
        r.add_did_document(&did, doc.clone()).await;
    }
    env.mediator.seed_did_document(did.clone(), doc.clone()).await;
    let _ = env.mediator.register_local_did(&did).await;
    // The agents' own resolver, shared by one hub: no host serves a test `did:webvh`.
    if hcp.hub.is_none() {
        let resolver = DIDCacheClient::new(vta_sdk::resolver::build_did_cache_config(None)).await.map_err(|e| format!("a DID resolver: {e}"))?;
        let tdk = affinidi_tdk::common::config::TDKConfig::builder().with_did_resolver(resolver.clone()).build().map_err(|e| format!("a TDK config: {e}"))?;
        let atm = affinidi_tdk::messaging::config::ATMConfig::builder().build().map_err(|e| format!("an ATM config: {e}"))?;
        let hub = SessionHub::with_configs(tdk, atm).await.map_err(|e| format!("the agents' session hub: {e}"));
        hcp.hub = Some(hub?);
        hcp.resolver = Some(resolver);
    }
    if let Some(mut r) = hcp.resolver.clone() {
        r.add_did_document(&did, doc).await;
    }
    let hub = hcp.hub.clone().ok_or("no session hub")?;
    let socket = TspSession::connect_with_secrets_on(&hub, &did, webvh_secrets(seed), &mediator_did).await.map_err(|e| format!("the agent opens its TSP socket: {e}"));
    let socket = socket?;
    // TSP section 7.2.2: no application message before the relationship.
    let related = socket.relate(&vta_did).await.map_err(|e| format!("the agent relates to the VTA: {e}"));
    related?;
    let vm = format!("{did}#key-0");
    Ok(Arc::new(Actor { name: name.into(), did, vm, public_key_multibase: pk, kind: "agent", seed, sess: Sess::Agent(socket), received: Default::default() }))
}

/// The person's HCP context (hcp-memory-one-store.md section 4.1) as Keyring sets it with `hcp/context-sources/set`: the demo's default
/// (one `general` source; the stored record's own field names).
fn default_sources() -> Value {
    json!([{"contextId": "general", "prefixes": [], "defaultCategory": "general_preferences"}])
}

/// Make the VTA hold a context of this id, as a deployed VTA does once its setup has created one (`vta_service::contexts::create_context`, the call
/// `setup::from_toml` makes; the record lands in the VTA's own `contexts_ks`, the store `hcp/context-sources/set`'s unknownContext check reads).
/// Idempotent: a context already held is left as it is. Returns whether this call created it.
async fn hold_context(ctx: &vta_service::test_support::TestAppContext, id: &str) -> Result<bool, String> {
    if vta_service::contexts::get_context(&ctx.contexts_ks, id).await.map_err(|e| format!("contexts: {e}"))?.is_some() {
        return Ok(false);
    }
    vta_service::contexts::create_context(&ctx.contexts_ks, id, id).await.map_err(|e| format!("create context {id}: {e}"))?;
    Ok(true)
}

/// `POST /ctl/hcp/context {id}`: the VTA holds a context of that id (the optional capability `hcpHeldContext`). Creates nothing else.
pub async fn context(State(h): State<Shared>, Json(req): Json<Value>) -> Json<Value> {
    let Some(id) = req["id"].as_str().filter(|s| !s.is_empty()) else { return bad("id is required") };
    let g = h.lock().await;
    let Some(v) = g.vta.as_ref() else { return bad("no VTA running") };
    match hold_context(v.ctx(), id).await {
        Ok(created) => Json(json!({"id": id, "held": true, "created": created})),
        Err(e) => bad(e),
    }
}

pub async fn configure(State(h): State<Shared>, Json(req): Json<Value>) -> Json<Value> {
    let g = h.lock().await;
    let Some(v) = g.vta.as_ref() else { return bad("no VTA running") };
    let ctx = v.ctx();
    let mut manager: Option<String> = None;
    match &req["managementClient"] {
        Value::String(s) => {
            let did = g.hcp.find(s).map(|a| a.did.clone()).unwrap_or_else(|| s.clone());
            ctx.state.config.write().await.hcp.management_client = Some(did.clone());
            manager = Some(did);
        }
        Value::Bool(false) => ctx.state.config.write().await.hcp.management_client = None,
        _ => {}
    }
    let mut sources = 0;
    if !req["contextSources"].is_null() {
        let list = if req["contextSources"] == json!(true) { default_sources() } else { req["contextSources"].clone() };
        let parsed: Vec<vta_hcp::context_sources::ContextSource> = match serde_json::from_value(list) {
            Ok(p) => p,
            Err(e) => return bad(format!("contextSources: {e}")),
        };
        sources = parsed.len();
        // A person's setting names contexts the VTA already holds: the deployment has created them, so the host does too (before the
        // setting is stored, so the VTA never holds a setting naming a context it lacks).
        for src in &parsed {
            if let Err(e) = hold_context(ctx, &src.context_id).await {
                return bad(e);
            }
        }
        let set_by = match manager {
            Some(m) => m,
            None => ctx.state.config.read().await.hcp.management_client.clone().unwrap_or_else(|| ctx.vta_did.clone()),
        };
        let rec = vta_hcp::context_sources::ContextSourcesRecord { sources: parsed, set_by, set_at: std::time::SystemTime::now(), request: None };
        if let Err(e) = ctx.state.hcp.stores.put_context_sources(&rec).await {
            return bad(format!("context sources: {e:?}"));
        }
    }
    let management_client = ctx.state.config.read().await.hcp.management_client.clone();
    Json(json!({"managementClient": management_client, "contextSources": sources}))
}

async fn actor_for(h: &Shared, req: &Value) -> Result<Arc<Actor>, String> {
    let key = req["as"].as_str().ok_or("as (an actor name or DID) is required")?;
    h.lock().await.hcp.find(key).ok_or_else(|| format!("no actor {key}"))
}

pub async fn send(State(h): State<Shared>, Json(req): Json<Value>) -> Json<Value> {
    let a = match actor_for(&h, &req).await {
        Ok(a) => a,
        Err(e) => return bad(e),
    };
    let doc = req["doc"].clone();
    if !doc.is_object() {
        return bad("doc (a Trust Task document object) is required");
    }
    let timeout = req["replyTimeoutSecs"].as_u64().unwrap_or(30);
    // No lock is held while the document is in flight: the host's other routes stay usable.
    let (vta_did, mediator_did) = {
        let g = h.lock().await;
        match (g.vta.as_ref(), g.env.as_ref()) {
            (Some(v), Some(e)) => (v.ctx().vta_did.clone(), e.identity.mediator_did.clone()),
            _ => return bad("no VTA running"),
        }
    };
    match &a.sess {
        Sess::Agent(socket) => {
            // The bytes as given: not re-signed, not re-stamped.
            let body = match serde_json::to_vec(&doc) {
                Ok(b) => b,
                Err(e) => return bad(e.to_string()),
            };
            if doc["type"].as_str().is_some_and(|t| t.ends_with("#response")) {
                // An answer is not answered: send it, then hold the socket for a while and report whatever arrives.
                let sent = socket.send_document(&vta_did, &mediator_did, &body).await.map_err(|e| e.to_string());
                if let Err(e) = sent {
                    return bad(format!("send: {e}"));
                }
                let mut held = Vec::new();
                let deadline = tokio::time::Instant::now() + Duration::from_secs(3);
                while tokio::time::Instant::now() < deadline {
                    let raw = socket.receive_next(1).await.map_err(|e| e.to_string());
                    match raw {
                        Ok(Some(raw)) => held.push(serde_json::from_str::<Value>(&raw).unwrap_or(Value::String(raw))),
                        Ok(None) => {}
                        Err(e) => return bad(format!("the agent's socket: {e}")),
                    }
                }
                return Json(json!({"reply": null, "held": held}));
            }
            let reply = socket.request(&vta_did, &mediator_did, &body, Duration::from_secs(timeout)).await.map_err(|e| e.to_string());
            match reply {
                Ok(raw) => match serde_json::from_str::<Value>(&raw) {
                    Ok(v) => Json(json!({"reply": v})),
                    Err(e) => bad(format!("the reply is not JSON: {e}")),
                },
                Err(e) => bad(format!("no answer: {e}")),
            }
        }
        Sess::Keyring(s) => match s.send_and_wait_trust_task(DIDCOMM_ENVELOPE, doc, timeout).await {
            Ok(reply) => Json(json!({"reply": reply})),
            Err(e) => bad(format!("no answer: {e}")),
        },
    }
}

pub async fn inbox(State(h): State<Shared>, Json(req): Json<Value>) -> Json<Value> {
    let a = match actor_for(&h, &req).await {
        Ok(a) => a,
        Err(e) => return bad(e),
    };
    let wait = req["waitSecs"].as_u64().unwrap_or(0).min(30);
    // The VTA's push engine delivers queued pushes (the revocation notice, the consent request) from its sweep loop, which a server runs on a timer and this host does not: run one sweep before reading, as VTI's own push probe does.
    let st = { let g = h.lock().await; g.vta.as_ref().map(|v| v.ctx().state.clone()) };
    if let Some(st) = st {
        let _ = vta_service::messaging::push::sweep(&st).await;
    }
    let mut buf = a.received.lock().await;
    let deadline = tokio::time::Instant::now() + Duration::from_secs(wait);
    let mut received = 0;
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        let t = remaining.as_secs_f64().ceil() as u64;
        let raw = match &a.sess {
            Sess::Agent(s) => s.receive_next(t.min(2)).await.map_err(|e| e.to_string()),
            Sess::Keyring(s) => s.receive_next(t.min(2)).await.map_err(|e| e.to_string()),
        };
        match raw {
            Ok(Some(raw)) => {
                let v = serde_json::from_str::<Value>(&raw).unwrap_or(Value::String(raw));
                // A DIDComm message carries the document as its body.
                // The mediator's own protocol messages (status, delivery) carry no Trust Task type and are not documents.
                let doc = if matches!(a.sess, Sess::Keyring(_)) { v["body"].clone() } else { v };
                if doc["type"].is_string() {
                    buf.push(doc);
                    received += 1;
                }
            }
            Ok(None) if remaining.is_zero() => break,
            Ok(None) => {}
            Err(e) => return bad(format!("the actor's socket: {e}")),
        }
    }
    Json(json!({"documents": *buf, "received": received}))
}

pub async fn clock_advance(Json(req): Json<Value>) -> Json<Value> {
    let Some(secs) = req["advanceSecs"].as_u64() else { return bad("advanceSecs is required") };
    clock().advance(Duration::from_secs(secs));
    Json(json!({"advancedSecs": secs}))
}

pub async fn state(State(h): State<Shared>) -> Json<Value> {
    let g = h.lock().await;
    let Some(v) = g.vta.as_ref() else { return bad("no VTA running") };
    let ctx = v.ctx();
    let grants = match ctx.state.hcp.stores.grants().await {
        Ok(r) => r.len(),
        Err(e) => return bad(format!("grants: {e:?}")),
    };
    let rows = match ctx.state.trust_task_pushes_ks.prefix_iter_raw(b"push:".to_vec()).await {
        Ok(r) => r,
        Err(e) => return bad(e.to_string()),
    };
    let notices: Vec<Value> = rows
        .into_iter()
        .filter_map(|(_, bytes)| serde_json::from_slice::<Value>(&bytes).ok())
        .map(|r| r["document"].clone())
        .filter(|d| d["type"] == vta_sdk::trust_tasks::TASK_HCP_GRANTS_REVOKED_0_1)
        .collect();
    Json(json!({"grants": grants, "notices": notices}))
}

/// Payload validation by VTI's own code: the schema `vti_specs::schema_index::schema_for` holds for the Type URI (request under the bare URI,
/// response under `#response`) checked with `vta_sdk::schema_cache::check`, the two calls the VTA's dispatch gate (`validate_payload` in
/// vta-service/src/trust_tasks/mod.rs) makes. Nothing of the suite's validator is used. `known: false` means VTI holds no schema for the URI.
pub async fn validate_payload(Json(req): Json<Value>) -> Json<Value> {
    let Some(type_uri) = req.get("type").and_then(Value::as_str) else { return bad("validate-payload: `type` is not a string") };
    let payload = req.get("payload").cloned().unwrap_or(Value::Null);
    let Some(schema) = vti_specs::schema_index::schema_for(type_uri) else { return Json(json!({ "known": false })) };
    match vta_sdk::schema_cache::check(schema, &payload) {
        Ok(()) => Json(json!({ "known": true, "valid": true })),
        Err(e) => Json(json!({ "known": true, "valid": false, "reason": e.to_string() })),
    }
}
