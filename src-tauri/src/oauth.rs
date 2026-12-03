//! Sign in with ChatGPT for a local open-source app, not Codex's OAuth client.
//!
//! Nothing here touches `settings.json` or `auth.json`: the caller persists the
//! returned [`Account`] through [`crate::accounts::AccountsStore`].

use crate::accounts::{Account, PlanGrant};
use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode, decode_header, jwk::JwkSet};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[derive(Debug)]
pub struct Reconnect;

impl std::fmt::Display for Reconnect {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("ChatGPT no aceptó la sesión. En Ajustes → Conexión, elegí «Reconectar ChatGPT».")
    }
}

impl std::error::Error for Reconnect {}

pub const ISSUER: &str = "https://auth.openai.com";
const REGISTER: &str = "dynamic_agent_client";
pub const API_BASE: &str = "https://api.openai.com/v1";
/// How we name ourselves to OpenAI. Never another client's name.
pub const ORIGINATOR: &str = "eureka";
pub const SCOPE: &str = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const PLAN: &str = "chatgpt.tokens.use.direct";

#[derive(Clone, Serialize, Deserialize)]
pub struct Registration {
    pub client_id: String,
    pub subject: String,
    pub email: Option<String>,
}

#[derive(Serialize, Deserialize)]
pub struct Registry {
    pub host: String,
    pub accounts: Vec<Registration>,
}

impl Registry {
    pub fn load(dir: &Path) -> Result<Self> {
        match std::fs::read(dir.join("chatgpt-install.json")) {
            Ok(data) => Ok(serde_json::from_slice(&data)?),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let r = Self { host: uuid::Uuid::new_v4().urn().to_string(), accounts: vec![] };
                r.save(dir)?;
                Ok(r)
            }
            Err(e) => Err(e.into()),
        }
    }
    pub fn save(&self, dir: &Path) -> Result<()> {
        std::fs::create_dir_all(dir)?;
        let tmp = dir.join("chatgpt-install.json.tmp");
        std::fs::write(&tmp, serde_json::to_vec(self)?)?;
        Ok(std::fs::rename(tmp, dir.join("chatgpt-install.json"))?)
    }
}

/// How long the browser window has to come back before we give up.
const CALLBACK_TIMEOUT: Duration = Duration::from_secs(300);
/// A page that asks for a favicon, or a retry, is not the callback: keep waiting.
const MAX_CONNECTIONS: usize = 16;

/// The provider id an account of this kind is stored under.
pub const PROVIDER_ID: &str = "openai";

pub struct Pkce {
    pub verifier: String,
    pub challenge: String,
}

/// 43 characters of the unreserved set, and their S256 challenge.
pub fn pkce() -> Pkce {
    let verifier = random_chars(43);
    let challenge = b64url(&Sha256::digest(verifier.as_bytes()));
    Pkce { verifier, challenge }
}

/// Register only on first use. Returning grants retain the issued client ID.
fn authorize_url(pkce: &Pkce, state: &str, nonce: &str, redirect: &str, host: &str, saved: Option<&Registration>) -> String {
    let mut params = vec![
        ("response_type", "code"),
        ("client_id", saved.map_or(REGISTER, |r| r.client_id.as_str())),
        ("redirect_uri", redirect),
        ("scope", SCOPE),
        ("code_challenge", pkce.challenge.as_str()),
        ("code_challenge_method", "S256"),
        ("ext_agent_host_id", host),
        ("resource", API_BASE),
        ("nonce", nonce),
        ("state", state),
    ];
    if saved.is_none() { params.push(("agent_name_hint", "Eureka")); }
    if let Some(email) = saved.and_then(|r| r.email.as_deref()) { params.push(("login_hint", email)); }
    format!("{ISSUER}/api/accounts/authorize?{}", form_body(&params))
}

/// Waits for the callback in the browser, then exchanges the code.
/// `open` is called with the URL so this module stays free of Tauri.
pub async fn connect(host: &str, saved: Option<&Registration>, background: bool, open: impl FnOnce(&str) -> Result<()>) -> Result<Account> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let redirect = format!("http://127.0.0.1:{}/auth/callback", listener.local_addr()?.port());
    let pkce = pkce();
    let state = random_chars(32);
    let nonce = random_chars(43);
    let url = authorize_url(&pkce, &state, &nonce, &redirect, host, saved);
    open(&url)?;
    let (code, returned) = wait_for_code(listener, &state).await?;
    let id = issued_id(saved.map(|r| r.client_id.as_str()), returned.as_deref())?;
    let tokens = exchange(&code, &pkce.verifier, id, &redirect).await?;
    let jwt = tokens.id_token.as_deref().context("Falta la identidad de OpenAI.")?;
    let keys: JwkSet = http()?.get(format!("{ISSUER}/.well-known/jwks.json")).send().await?.error_for_status()?.json().await?;
    let claims = identity(jwt, &keys, id, &nonce)?;
    anyhow::ensure!(saved.is_none_or(|r| r.subject == claims.sub), "La cuenta autorizada no es la que elegiste.");
    tokens.into_account(id, claims, background)
}

fn issued_id<'a>(saved: Option<&'a str>, returned: Option<&'a str>) -> Result<&'a str> {
    if let (Some(a), Some(b)) = (saved, returned) { anyhow::ensure!(a == b, "El registro de la cuenta cambió."); }
    returned.or(saved).filter(|s| !s.is_empty() && *s != REGISTER && s.len() <= 256).context("OpenAI no devolvió un registro de Eureka.")
}

#[derive(Deserialize)]
struct Claims { sub: String, nonce: String, email: Option<String> }

fn identity(jwt: &str, keys: &JwkSet, id: &str, nonce: &str) -> Result<Claims> {
    let h = decode_header(jwt)?;
    anyhow::ensure!(h.alg == Algorithm::RS256, "Firma de identidad no admitida.");
    let key = keys.find(h.kid.as_deref().context("Falta el identificador de firma.")?).context("Firma de OpenAI desconocida.")?;
    let mut rules = Validation::new(Algorithm::RS256);
    rules.leeway = 0;
    rules.validate_nbf = true;
    rules.set_issuer(&[ISSUER]);
    rules.set_audience(&[id]);
    rules.set_required_spec_claims(&["exp", "sub", "aud", "iss"]);
    let c = decode::<Claims>(jwt, &DecodingKey::from_jwk(key)?, &rules)?.claims;
    anyhow::ensure!(!c.sub.is_empty() && c.nonce == nonce, "La identidad no corresponde a esta autorización.");
    Ok(c)
}
/// Accepts connections until one of them is the real callback (right path,
/// right state). Anything else gets a 404 and the loop continues.
async fn wait_for_code(listener: TcpListener, state: &str) -> Result<(String, Option<String>)> {
    let waiting = async {
        for _ in 0..MAX_CONNECTIONS {
            let (mut socket, _) = listener.accept().await.context("no se pudo aceptar la conexión del navegador")?;
            let mut buf = vec![0u8; 8192];
            let read = socket.read(&mut buf).await.unwrap_or(0);
            let request = String::from_utf8_lossy(&buf[..read]);
            let query = request.lines().next().and_then(callback_query);
            let reply = match &query {
                Some(q) => match (q.get("error").or_else(|| q.get("error_description")), q.get("code"), q.get("state")) {
                    (Some(e), ..) => (400, format!("<h2>No se pudo conectar</h2><p>{}</p>", escape(e))),
                    (None, Some(_), Some(s)) if s == state => (200, PAGE_OK.to_string()),
                    (None, Some(_), _) => (400, "<h2>Respuesta inválida</h2><p>El estado no coincide. Probá de nuevo.</p>".into()),
                    (None, None, _) => (400, "<h2>Respuesta inválida</h2><p>Faltó el código.</p>".into()),
                },
                None => (404, "<h2>No encontrado</h2>".into()),
            };
            let body = format!("<!doctype html><meta charset=utf-8><title>Eureka</title>{}</html>", reply.1);
            let response = format!("HTTP/1.1 {} {}\r\ncontent-type: text/html; charset=utf-8\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{}", reply.0, status_text(reply.0), body.len(), body);
            let _ = socket.write_all(response.as_bytes()).await;
            let _ = socket.shutdown().await;
            let Some(q) = query else { continue };
            if q.get("state").is_none_or(|s| s != state) { continue; }
            if q.contains_key("error") || q.contains_key("error_description") {
                let message = q.get("error_description").or_else(|| q.get("error")).cloned().unwrap_or_default();
                bail!("OpenAI canceló el inicio de sesión: {message}");
            }
            if let Some(code) = q.get("code").filter(|_| q.get("state").is_some_and(|s| s == state)) {
                return Ok((code.clone(), q.get("client_id").cloned()));
            }
        }
        bail!("El navegador no volvió a Eureka. Probá de nuevo.")
    };
    tokio::time::timeout(CALLBACK_TIMEOUT, waiting).await.map_err(|_| anyhow!("Pasaron cinco minutos sin respuesta del navegador. Probá de nuevo."))?
}

const PAGE_OK: &str = "<h2>Volvé a Eureka</h2><p>La app está verificando la autorización.</p>";

fn status_text(code: u16) -> &'static str {
    match code {
        200 => "OK",
        400 => "Bad Request",
        _ => "Not Found",
    }
}

/// `GET /auth/callback?code=…&state=… HTTP/1.1` → the query, or None if the
/// request is not our callback path.
pub fn callback_query(request_line: &str) -> Option<HashMap<String, String>> {
    let target = request_line.split_whitespace().nth(1)?;
    let (path, query) = target.split_once('?')?;
    if path != "/auth/callback" || !request_line.starts_with("GET ") {
        return None;
    }
    Some(
        query
            .split('&')
            .filter(|pair| !pair.is_empty())
            .map(|pair| {
                let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
                (pct_decode(k), pct_decode(v))
            })
            .collect(),
    )
}

#[derive(Debug, Deserialize)]
struct Tokens {
    scope: Option<String>,
    access_token: String,
    /// A refresh answer may leave this out (RFC 6749 §6): the old one stays valid.
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    id_token: Option<String>,
    #[serde(default)]
    expires_in: Option<i64>,
}

impl Tokens {
    fn into_account(self, id: &str, claims: Claims, background: bool) -> Result<Account> {
        let scopes = self.scope.unwrap_or_default();
        require_plan(&scopes)?;
        let refresh = self.refresh_token.ok_or_else(|| anyhow!("OpenAI no devolvió el token de renovación. Probá de nuevo."))?;
        Ok(Account {
            kind: "chatgpt-siwc".into(),
            grant: Some(PlanGrant { subject: claims.sub, scopes, background }),
            account_id: id.into(),
            email: claims.email,
            access: self.access_token,
            refresh,
            expires: expires_at(self.expires_in),
            originator: ORIGINATOR.to_string(),
            base_url: API_BASE.to_string(),
        })
    }
}

fn expires_at(expires_in: Option<i64>) -> i64 {
    chrono::Utc::now().timestamp_millis().saturating_add(expires_in.unwrap_or(3600).max(0).saturating_mul(1000))
}

fn require_plan(scopes: &str) -> Result<()> {
    anyhow::ensure!(scopes.split_whitespace().any(|s| s == PLAN), "No autorizaste el uso del plan de ChatGPT. No se enviaron consultas.");
    Ok(())
}

async fn exchange(code: &str, verifier: &str, id: &str, redirect: &str) -> Result<Tokens> {
    let params = [
        ("grant_type", "authorization_code"),
        ("code", code),
        ("redirect_uri", redirect),
        ("client_id", id),
        ("resource", API_BASE),
        ("code_verifier", verifier),
    ];
    post_tokens(&params).await
}

/// A fresh access token. `account_id` and `email` survive even when the
/// refresh answer omits the id token.
pub async fn refresh(account: &Account) -> Result<Account> {
    if account.grant.is_none() { return Err(Reconnect.into()); }
    let params = [("grant_type", "refresh_token"), ("refresh_token", account.refresh.as_str()), ("client_id", account.account_id.as_str()), ("resource", API_BASE)];
    let tokens = post_tokens(&params).await?;
    let mut next = account.clone();
    if let Some(scopes) = tokens.scope {
        require_plan(&scopes).map_err(|_| Reconnect)?;
        next.grant.as_mut().unwrap().scopes = scopes;
    }
    next.access = tokens.access_token;
    next.refresh = tokens.refresh_token.unwrap_or_else(|| account.refresh.clone());
    next.expires = expires_at(tokens.expires_in);
    Ok(next)
}

async fn post_tokens(params: &[(&str, &str)]) -> Result<Tokens> {
    let resp = http()?
        .post(format!("{ISSUER}/api/accounts/oauth/token"))
        .header("content-type", "application/x-www-form-urlencoded")
        .body(form_body(params))
        .send()
        .await
        .context("no se pudo conectar con OpenAI")?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        if params.contains(&("grant_type", "refresh_token")) && refresh_rejected(status, &body) {
            return Err(Reconnect.into());
        }
        bail!("OpenAI rechazó el inicio de sesión ({status}): {}", error_hint(&body));
    }
    resp.json().await.context("OpenAI devolvió una respuesta inesperada")
}

fn http() -> Result<reqwest::Client> {
    Ok(reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(20)).build()?)
}

pub async fn revoke(a: &Account) -> bool {
    if a.grant.is_none() { return false; }
    let Ok(client) = http() else { return false };
    for attempt in 0..2 {
        let result = client.post(format!("{ISSUER}/api/accounts/oauth/revoke")).header("Content-Type", "application/x-www-form-urlencoded")
            .body(form_body(&[("token", &a.refresh), ("token_type_hint", "refresh_token"), ("client_id", &a.account_id)])).send().await;
        match result {
            Ok(r) if r.status() == reqwest::StatusCode::OK => return true,
            Ok(r) if !r.status().is_server_error() => return false,
            _ if attempt == 0 => tokio::time::sleep(Duration::from_millis(500)).await,
            _ => (),
        }
    }
    false
}

fn refresh_rejected(status: reqwest::StatusCode, body: &str) -> bool {
    if status == reqwest::StatusCode::UNAUTHORIZED {
        return true;
    }
    let json = serde_json::from_str::<serde_json::Value>(body).unwrap_or_default();
    status == reqwest::StatusCode::BAD_REQUEST && json.get("error").and_then(|v| v.as_str()) == Some("invalid_grant")
}

/// Turns the OAuth error body into something a learner can act on.
pub fn error_hint(body: &str) -> String {
    let v: serde_json::Value = serde_json::from_str(body).unwrap_or(serde_json::Value::Null);
    let detail = v.get("error_description").and_then(|x| x.as_str()).or_else(|| v.get("error").and_then(|x| x.as_str())).unwrap_or("respuesta sin detalle");
    match detail {
        "invalid_grant" => "el código venció o ya se usó. Probá de nuevo.".into(),
        other => other.to_string(),
    }
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

fn form_body(params: &[(&str, &str)]) -> String {
    params.iter().map(|(k, v)| format!("{}={}", pct_encode(k), pct_encode(v))).collect::<Vec<_>>().join("&")
}

/// Percent-encoding for the query and the form body. Space is `%20`, which both
/// the authorize endpoint and the token endpoint accept.
pub fn pct_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn pct_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok());
                match hex {
                    Some(b) => {
                        out.push(b);
                        i += 3;
                    }
                    None => {
                        out.push(b'%');
                        i += 1;
                    }
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";

/// Unreserved characters, drawn from UUIDv4 (122 random bits each).
pub fn random_chars(n: usize) -> String {
    let mut out = String::with_capacity(n);
    while out.len() < n {
        out.extend(uuid::Uuid::new_v4().as_bytes().iter().map(|b| CHARS[*b as usize % CHARS.len()] as char));
    }
    out.truncate(n);
    out
}

pub fn b64url(bytes: &[u8]) -> String {
    const TABLE: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = u32::from(b[0]) << 16 | u32::from(b[1]) << 8 | u32::from(b[2]);
        out.push(TABLE[(n >> 18) as usize & 63] as char);
        out.push(TABLE[(n >> 12) as usize & 63] as char);
        if chunk.len() > 1 {
            out.push(TABLE[(n >> 6) as usize & 63] as char);
        }
        if chunk.len() > 2 {
            out.push(TABLE[n as usize & 63] as char);
        }
    }
    out
}

#[cfg(test)]
fn b64url_decode(s: &str) -> Option<Vec<u8>> {
    let mut bits = 0u32;
    let mut have = 0u32;
    let mut out = Vec::with_capacity(s.len() * 3 / 4);
    for c in s.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'-' | b'+' => 62,
            b'_' | b'/' => 63,
            b'=' => break,
            _ => return None,
        };
        bits = (bits << 6) | u32::from(v);
        have += 6;
        if have >= 8 {
            have -= 8;
            out.push((bits >> have) as u8);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn authorize_url_carries_the_registered_flow_and_nothing_else() {
        let p = Pkce { verifier: "v".into(), challenge: "CHAL".into() };
        let url = authorize_url(&p, "ST", "NONCE", "http://127.0.0.1:55555/auth/callback", "host", None);
        for expected in [
            "client_id=dynamic_agent_client",
            "redirect_uri=http%3A%2F%2F127.0.0.1%3A55555%2Fauth%2Fcallback",
            "code_challenge=CHAL",
            "code_challenge_method=S256",
            "state=ST",
            "agent_name_hint=Eureka",
            "ext_agent_host_id=host",
            "nonce=NONCE",
            "chatgpt.tokens.use.direct",
        ] {
            assert!(url.contains(expected), "falta {expected} en {url}");
        }
        assert!(url.contains("resource=https%3A%2F%2Fapi.openai.com%2Fv1"));
        assert!(url.starts_with("https://auth.openai.com/api/accounts/authorize?"));
    }

    #[test]
    fn pkce_verifier_is_43_unreserved_chars() {
        let p = pkce();
        assert_eq!(p.verifier.len(), 43);
        assert!(p.verifier.bytes().all(|b| CHARS.contains(&b)));
        // RFC 7636 example: S256 of a known verifier.
        let known = Pkce { verifier: "abc".into(), challenge: b64url(&Sha256::digest(b"abc")) };
        assert_eq!(known.challenge, "ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0");
    }

    #[test]
    fn base64url_roundtrips_and_drops_padding() {
        for raw in [b"".as_slice(), b"a", b"ab", b"abc", b"\xff\x00\xfe"] {
            let encoded = b64url(raw);
            assert!(!encoded.contains('='));
            assert_eq!(b64url_decode(&encoded).as_deref(), Some(raw));
        }
    }

    #[test]
    fn returning_registration_cannot_be_swapped_or_dynamic() {
        assert!(issued_id(Some("a"), Some("b")).is_err());
        assert!(issued_id(None, None).is_err());
        assert!(issued_id(None, Some(REGISTER)).is_err());
        assert_eq!(issued_id(Some("a"), None).unwrap(), "a");
    }

    #[test]
    fn callback_query_ignores_other_paths() {
        assert!(callback_query("GET /favicon.ico HTTP/1.1").is_none());
        assert!(callback_query("GET /auth/callback HTTP/1.1").is_none());
        let q = callback_query("GET /auth/callback?code=abc%2F1&state=xyz HTTP/1.1").unwrap();
        assert_eq!(q.get("code").map(String::as_str), Some("abc/1"));
        assert_eq!(q.get("state").map(String::as_str), Some("xyz"));
    }

    #[test]
    fn identity_alone_is_not_a_plan_grant() {
        assert!(require_plan("openid email profile").is_err());
        assert!(require_plan("chatgpt.tokens.use.directly").is_err());
        assert!(require_plan(SCOPE).is_ok());
    }

    #[test]
    fn signed_identity_is_bound_to_nonce_and_registration() {
        // Public fixture from a disposable RSA key, not an OpenAI credential.
        let n = "szISXDlwa0I98ebxBAgq5LW2mG3QfWZVZN7ic_MFBSo7PRWPMIqsdRke33apL4o5xqaG-MFdt43taE_RYu4kDZKRzoMy9RwYsl47t6rbdJx6OjB6GGMcswhHz-T-zYedwmwpX4dGYs2feEqLPaXs1hUcn_--uaMZeL9M1GixR0WXstYjyCEry8w66cBD1txpgROvLE4wcdBtcaePG5q12dsK68sEPJTmjMf_R_6jlWW33A0W2Ev33X8-9J1_b08doP2hhaVfgt5gXtA7YbB9aGPIsQ8kBFhzzgCOVrxMeX27bsatmm3eNOBXX3e892RXhNcjmj8qCuiA6bbO61zVXQ";
        let keys = serde_json::from_value(serde_json::json!({"keys":[{"kty":"RSA","kid":"test","n":n,"e":"AQAB"}]})).unwrap();
        let jwt = "eyJhbGciOiJSUzI1NiIsImtpZCI6InRlc3QifQ.eyJzdWIiOiJzdHVkZW50Iiwibm9uY2UiOiJleHBlY3RlZCIsImF1ZCI6ImV1cmVrYS10ZXN0IiwiaXNzIjoiaHR0cHM6Ly9hdXRoLm9wZW5haS5jb20iLCJleHAiOjQxMDI0NDQ4MDB9.XS5OlcVusonWhGEPg8Yf4oRQuwIWHmm69I4HVVAn2jspLxAO7h_VpW_CFmP4irZjn5zF5fv29jGBah59UT2XIHXmxUq5Z9Gb4Dv3dOlTKTpx2ZHyWszukyX3pyBWSk11HgX2ZS5EG98BLV08slO5OmLuvEXWNddefBsj44xfoEv9OdFLmTGNVs6SeFars7z2a0vVVekCGK6_4rWXfH7p2Er-NsB16fKq5I3IO2lZa1dajRf9yVWfykeGtFSNoY6fBsIKccSFmfK3LRIBKUVjgJMkczTfbndb6I_ijtkGZPDmf3J8LW5pKaWo8sGwZsmCKzwAWVFLpYIWFtxEt0CE5g";
        assert_eq!(identity(jwt,&keys,"eureka-test","expected").unwrap().sub,"student");
        assert!(identity(jwt,&keys,"other","expected").is_err());
        assert!(identity(jwt,&keys,"eureka-test","replayed").is_err());
        assert!(identity(&jwt.replace("XS5Ol","AS5Ol"),&keys,"eureka-test","expected").is_err());
    }

    #[test]
    fn a_refresh_answer_without_a_new_refresh_token_still_parses() {
        let t: Tokens = serde_json::from_str(r#"{"access_token":"a","expires_in":3600}"#).unwrap();
        assert!(t.refresh_token.is_none());
        let full: Tokens = serde_json::from_str(r#"{"access_token":"a","refresh_token":"r"}"#).unwrap();
        assert_eq!(full.refresh_token.as_deref(), Some("r"));
    }

    #[test]
    fn only_rejected_refresh_credentials_require_sign_in() {
        use reqwest::StatusCode as S;
        assert!(refresh_rejected(S::UNAUTHORIZED, ""));
        assert!(refresh_rejected(S::BAD_REQUEST, r#"{"error":"invalid_grant"}"#));
        assert!(!refresh_rejected(S::TOO_MANY_REQUESTS, ""));
        assert!(!refresh_rejected(S::BAD_REQUEST, r#"{"error":"invalid_request"}"#));
        assert!(!refresh_rejected(S::BAD_GATEWAY, "invalid_grant"));
    }

    #[test]
    fn error_hint_explains_a_used_code() {
        assert!(error_hint(r#"{"error":"invalid_grant"}"#).contains("venció"));
        assert_eq!(error_hint(r#"{"error_description":"boom"}"#), "boom");
        assert_eq!(error_hint("<html>"), "respuesta sin detalle");
    }

    #[test]
    fn percent_encoding_keeps_the_unreserved_set() {
        assert_eq!(pct_encode("a-b_c.d~e f/g"), "a-b_c.d~e%20f%2Fg");
        assert_eq!(pct_decode("a%20b%2Fc+d"), "a b/c d");
        assert_eq!(pct_decode("100%"), "100%");
    }
}
