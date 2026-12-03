//! Detection never runs a CLI. Probing and the gated study pilot are separate commands.
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    env,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncBufRead, AsyncBufReadExt, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader},
    process::Command,
};

#[derive(Serialize)]
pub struct Status {
    antigravity: bool,
    hermes: bool,
    pilot: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ChatAgent {
    Antigravity,
    Codex,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentModel {
    pub id: String,
    pub name: String,
}

#[derive(Serialize)]
pub struct ModelCatalog {
    models: Vec<AgentModel>,
    current: Option<String>,
}

impl ModelCatalog {
    fn from_session(session: &Value) -> Self {
        let advertised = &session["models"];
        let models = advertised["availableModels"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|m| {
                let id = m["modelId"].as_str()?.trim();
                let name = m["name"].as_str()?.trim();
                (!id.is_empty() && id.len() <= 160 && !name.is_empty() && name.len() <= 200).then(
                    || AgentModel {
                        id: id.into(),
                        name: name.into(),
                    },
                )
            })
            .collect();
        Self {
            models,
            current: advertised["currentModelId"].as_str().map(str::to_owned),
        }
    }
}

#[derive(Serialize)]
pub struct InstalledAgent {
    id: &'static str,
    label: &'static str,
    installed: bool,
    selectable: bool,
    reason: &'static str,
}

fn in_path(name: &str, extensions: &[&str]) -> Option<PathBuf> {
    env::split_paths(&env::var_os("PATH")?)
        .filter(|dir| dir.is_absolute())
        .flat_map(|dir| {
            extensions
                .iter()
                .map(move |ext| dir.join(format!("{name}{ext}")))
        })
        .find(|path| path.is_file())
}

fn codex_exe() -> Option<PathBuf> {
    in_path("codex", &[".exe"]).or_else(|| {
        let dir = PathBuf::from(env::var_os("APPDATA")?).join("npm/node_modules/@openai/codex");
        ["node_modules/@openai/codex-win32-x64/vendor", "vendor"]
            .iter()
            .map(|base| {
                dir.join(base)
                    .join("x86_64-pc-windows-msvc/codex/codex.exe")
            })
            .find(|p| p.is_absolute() && p.is_file())
    })
}

#[tauri::command]
pub fn installed_chat_agents() -> Vec<InstalledAgent> {
    let extensions: &[&str] = if cfg!(windows) {
        &[".exe", ".cmd", ".ps1"]
    } else {
        &[""]
    };
    [
        (
            "antigravity",
            "Antigravity",
            "agy",
            official_agy().is_some(),
            "Requiere el piloto de Antigravity para Windows.",
        ),
        (
            "codex",
            "Codex CLI",
            "codex",
            codex_exe().is_some(),
            "Requiere el ejecutable oficial de Codex para Windows.",
        ),
        (
            "claude",
            "Claude Code",
            "claude",
            false,
            "Uso de la suscripción en Eureka pendiente de autorización.",
        ),
        (
            "devin",
            "Devin CLI",
            "devin",
            false,
            "Integración educativa pendiente de autorización.",
        ),
        (
            "hermes",
            "Hermes Agent",
            "hermes",
            false,
            "Falta validar un perfil con modelo local y herramientas aisladas.",
        ),
        (
            "openclaw",
            "OpenClaw",
            "openclaw",
            false,
            "Adaptador aún no validado.",
        ),
    ]
    .into_iter()
    .map(|(id, label, cmd, native, reason)| {
        let installed = native || in_path(cmd, extensions).is_some();
        let selectable = native
            && match id {
                "antigravity" => pilot_enabled(),
                "codex" => cfg!(all(windows, debug_assertions)),
                _ => false,
            };
        InstalledAgent {
            id,
            label,
            installed,
            selectable,
            reason,
        }
    })
    .collect()
}

#[tauri::command]
pub async fn select_chat_agent(
    state: tauri::State<'_, crate::AppState>,
    agent: Option<ChatAgent>,
    adult: bool,
) -> Result<(), String> {
    if let Some(agent) = agent {
        if agent == ChatAgent::Antigravity && !adult {
            return Err("Antigravity requiere tener 18 años o más.".into());
        }
        tokio::task::spawn_blocking(move || agent.executable())
            .await
            .map_err(|_| "No pude verificar el agente.")??;
    }
    state
        .settings
        .select_chat_agent(agent)
        .map_err(|e| e.to_string())
}

impl ChatAgent {
    fn executable(self) -> Result<PathBuf, String> {
        match self {
            Self::Antigravity if pilot_enabled() => verified_exe(),
            Self::Codex if cfg!(all(windows, debug_assertions)) => verified(
                codex_exe().ok_or("No encontré el ejecutable nativo de Codex CLI.")?,
                "ca2ad541683b3743e62bc3fb8b4d226bb4b88b555314e902a9851b45dd5fcaf7",
                "El adaptador de Windows está validado para la CLI oficial Codex 0.173.0.",
            ),
            _ => Err("Este agente no está habilitado en esta versión de Eureka.".into()),
        }
    }
}

fn official_agy() -> Option<PathBuf> {
    let (root, path) = if cfg!(windows) {
        ("LOCALAPPDATA", "agy/bin/agy.exe")
    } else {
        ("HOME", ".local/bin/agy")
    };
    let exe = PathBuf::from(env::var_os(root)?).join(path);
    (exe.is_absolute() && exe.is_file()).then_some(exe)
}

#[tauri::command]
pub fn external_agent_status() -> Status {
    let name = if cfg!(windows) {
        "hermes.exe"
    } else {
        "hermes"
    };
    let hermes = env::var_os("PATH")
        .is_some_and(|p| env::split_paths(&p).any(|d| d.is_absolute() && d.join(name).is_file()));
    Status {
        antigravity: official_agy().is_some(),
        hermes,
        pilot: pilot_enabled(),
    }
}

// Never enable a real prompt merely because a process answered initialize.
// Antigravity ships only on native Windows, behind the age confirmation and the
// pinned official CLI build. The other agents stay disabled until their terms
// and adapters are validated.
fn pilot_enabled() -> bool {
    cfg!(windows)
}

const AGY_WINDOWS_SHA256: &str = "8e631bf61272f62311feae6e02bb4981e086b1186a460d05c9e11959090a5fe3";

fn verified_exe() -> Result<PathBuf, String> {
    let exe = official_agy().ok_or("No encontré la CLI oficial de Antigravity.")?;
    verified(
        exe,
        AGY_WINDOWS_SHA256,
        "Esta versión de Antigravity todavía no fue validada para el laboratorio.",
    )
}

fn verified(exe: PathBuf, expected: &str, unsupported: &str) -> Result<PathBuf, String> {
    let mut f = std::fs::File::open(&exe).map_err(|_| "No pude verificar Antigravity.")?;
    let mut hash = Sha256::new();
    let mut buf = vec![0; 256 * 1024];
    loop {
        let n = std::io::Read::read(&mut f, &mut buf)
            .map_err(|_| "No pude verificar la instalación.")?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
    }
    let hex: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if !cfg!(windows) || hex != expected {
        return Err(unsupported.into());
    }
    Ok(exe)
}

fn isolated_command(exe: &Path, home: &Path, work: &Path) -> Command {
    let mut cmd = Command::new(exe);
    cmd.current_dir(work)
        .env_clear()
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    for key in ["SystemRoot", "WINDIR", "SystemDrive"] {
        if let Some(val) = env::var_os(key) {
            cmd.env(key, val);
        }
    }
    for key in [
        "HOME",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "TMP",
        "TEMP",
        "TMPDIR",
        "XDG_CONFIG_HOME",
        "XDG_CACHE_HOME",
        "XDG_DATA_HOME",
    ] {
        cmd.env(key, home);
    }
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd
}

fn handshake() -> Value {
    json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{
        "protocolVersion":1, "clientCapabilities":{},
        "clientInfo":{"name":"eureka","title":"Eureka","version":env!("CARGO_PKG_VERSION")}
    }})
}

fn version(frame: &[u8]) -> Option<String> {
    let v: Value = serde_json::from_slice(frame).ok()?;
    if v["jsonrpc"] != "2.0"
        || v.get("method").is_some()
        || v.get("error").is_some()
        || v["id"] != 1
        || v.pointer("/result/protocolVersion")?.as_u64()? != 1
        || v.pointer("/result/agentInfo/name")? != "Antigravity ACP Server"
    {
        return None;
    }
    let version = v.pointer("/result/agentInfo/version")?.as_str()?;
    (!version.is_empty()
        && version.len() <= 40
        && version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".+-".contains(&b)))
    .then(|| version.into())
}

#[tauri::command]
pub async fn probe_antigravity() -> Result<String, String> {
    static ONE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = ONE
        .try_lock()
        .map_err(|_| "Ya hay una comprobación en curso.")?;
    let exe = tokio::task::spawn_blocking(verified_exe)
        .await
        .map_err(|_| "No se pudo verificar Antigravity.")??;
    let profile = tempfile::Builder::new()
        .prefix("eureka-acp-check-")
        .tempdir()
        .map_err(|_| "No pude crear el perfil de prueba.")?;
    let mut cmd = isolated_command(&exe, profile.path(), profile.path());
    cmd.args([
        "acp",
        "--disable-telemetry",
        "--include-default-customizations=false",
    ]);
    let mut child = cmd
        .spawn()
        .map_err(|_| "No pude iniciar Antigravity CLI.")?;
    #[cfg(windows)]
    let _tree = process_tree(&child).map_err(|_| "No se pudo aislar la comprobación.")?;
    let result = tokio::time::timeout(Duration::from_secs(8), async {
        let mut stdin = child.stdin.take().ok_or("No se abrió el canal ACP.")?;
        stdin
            .write_all(format!("{}\n", handshake()).as_bytes())
            .await
            .map_err(|_| "No se pudo comprobar ACP.")?;
        drop(stdin);
        let mut frame = Vec::new();
        BufReader::new(
            child
                .stdout
                .take()
                .ok_or("Falta la respuesta ACP.")?
                .take(65536),
        )
        .read_until(b'\n', &mut frame)
        .await
        .map_err(|_| "No se pudo leer la respuesta ACP.")?;
        version(&frame).ok_or("Antigravity no confirmó una versión compatible de ACP.")
    })
    .await;
    let _ = child.kill().await;
    result
        .map_err(|_| "Antigravity no respondió a tiempo.")?
        .map_err(String::from)
}

const TEXT_AGENT: &str = "---\nname: eureka-study\ndescription: Answer one study question.\nmainAgent: true\nsubagent: false\ntools: [send_message]\ninheritMcp: false\ninheritCustomizations: false\ncommandExecutionPolicy: \"off\"\n---\nRespond to the learner in their language, using only the text they shared.\n";

fn prepare(home: &Path) -> std::io::Result<PathBuf> {
    let settings = home.join(".gemini/antigravity-cli");
    let agent = home.join(".gemini/config/agents/eureka-study");
    let work = home.join("study");
    for p in [&settings, &agent, &work] {
        std::fs::create_dir_all(p)?;
    }
    std::fs::write(agent.join("agent.md"), TEXT_AGENT)?;
    let deny: Vec<_> = [
        "read_file",
        "write_file",
        "read_url",
        "execute_url",
        "command",
        "unsandboxed",
        "mcp",
    ]
    .map(|a| format!("{a}(*)"))
    .into();
    std::fs::write(
        settings.join("settings.json"),
        json!({"toolPermission":"strict","permissions":{"deny":deny}}).to_string(),
    )?;
    Ok(work)
}

async fn send(w: &mut (impl AsyncWrite + Unpin), v: Value) -> Result<(), String> {
    w.write_all(format!("{v}\n").as_bytes())
        .await
        .map_err(|_| "Se cerró el canal con el agente.".into())
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ConsultProgress {
    OpeningSession,
    Waiting,
    Text { delta: String },
}

async fn answer(
    r: &mut (impl AsyncBufRead + Unpin),
    w: &mut (impl AsyncWrite + Unpin),
    id: u8,
    session: Option<&str>,
    text: &mut String,
    progress: &mut impl FnMut(ConsultProgress),
) -> Result<Value, String> {
    for _ in 0..1024 {
        let mut frame = Vec::new();
        (&mut *r)
            .take(131072)
            .read_until(b'\n', &mut frame)
            .await
            .map_err(|_| "No pude leer al agente.")?;
        if frame.last() != Some(&b'\n') {
            return Err("La respuesta del agente se cortó o superó el límite.".into());
        }
        let v: Value = serde_json::from_slice(&frame)
            .map_err(|_| "El agente devolvió una respuesta inválida.")?;
        if v["jsonrpc"] != "2.0" {
            return Err("Protocolo ACP incompatible.".into());
        }
        if let Some(method) = v["method"].as_str() {
            if !v["id"].is_null() {
                let response = if method == "session/request_permission" {
                    json!({"result":{"outcome":{"outcome":"cancelled"}}})
                } else {
                    json!({"error":{"code":-32601,"message":"Capability unavailable"}})
                };
                let mut reply = response;
                reply["id"] = v["id"].clone();
                reply["jsonrpc"] = "2.0".into();
                send(w, reply).await?;
            } else if method == "session/update"
                && session.is_some()
                && v.pointer("/params/sessionId").and_then(Value::as_str) == session
            {
                let update = &v["params"]["update"];
                if update["sessionUpdate"] == "agent_message_chunk"
                    && update["content"]["type"] == "text"
                {
                    let delta = update["content"]["text"].as_str().unwrap_or("");
                    if text.len().saturating_add(delta.len()) > 65536 {
                        return Err("La respuesta es demasiado larga.".into());
                    }
                    if !delta.is_empty() {
                        text.push_str(delta);
                        progress(ConsultProgress::Text {
                            delta: delta.to_owned(),
                        });
                    }
                }
            }
        } else if v["id"] == id {
            if !v["error"].is_null() {
                return Err(if v["error"]["code"] == -32000 {
                    "Iniciá sesión en Antigravity con tu cuenta y volvé a intentar."
                } else {
                    "Antigravity no completó el pedido. No se reenvió."
                }
                .into());
            }
            return v
                .get("result")
                .cloned()
                .ok_or_else(|| "Falta la respuesta ACP.".into());
        }
    }
    Err("El agente superó el límite de eventos.".into())
}

async fn open_session(
    r: &mut (impl AsyncBufRead + Unpin),
    w: &mut (impl AsyncWrite + Unpin),
    work: &Path,
    progress: &mut impl FnMut(ConsultProgress),
) -> Result<Value, String> {
    let mut text = String::new();
    tokio::time::timeout(Duration::from_secs(25), async {
        send(w, handshake()).await?;
        let init = answer(r, w, 1, None, &mut text, progress).await?;
        if init["protocolVersion"] != 1 || init["agentInfo"]["version"] != "1.5.22" {
            return Err("Versión del piloto incompatible.".into());
        }
        progress(ConsultProgress::OpeningSession);
        send(w, json!({"jsonrpc":"2.0","id":2,"method":"session/new","params":{"cwd":work,"mcpServers":[]}})).await?;
        answer(r, w, 2, None, &mut text, progress).await
    }).await.map_err(|_| "Antigravity no abrió la sesión a tiempo. Tu pregunta no se envió.")?
}

fn session_id(session: &Value) -> Result<&str, String> {
    session["sessionId"]
        .as_str()
        .filter(|id| !id.is_empty())
        .ok_or_else(|| "No se pudo abrir una sesión nueva.".into())
}

async fn apply_model(
    r: &mut (impl AsyncBufRead + Unpin),
    w: &mut (impl AsyncWrite + Unpin),
    session: &Value,
    id: &str,
) -> Result<AgentModel, String> {
    let choice = ModelCatalog::from_session(session)
        .models
        .into_iter()
        .find(|m| m.id == id)
        .ok_or("Antigravity ya no ofrece ese modelo. Elegí otro; no se envió ningún mensaje.")?;
    let sid = session_id(session)?;
    tokio::time::timeout(Duration::from_secs(10), async {
        send(w, json!({"jsonrpc":"2.0","id":4,"method":"session/set_model","params":{"sessionId":sid,"modelId":id}})).await?;
        let reply = answer(r, w, 4, None, &mut String::new(), &mut |_| {}).await?;
        if !reply.is_object() { return Err("Antigravity no confirmó el cambio. No se envió el mensaje.".to_string()); }
        Ok(choice)
    }).await.map_err(|_| "Antigravity no confirmó el cambio a tiempo. No se envió el mensaje.")?
}

const ACP_LOG: &str = "acp.log";
const AT_CAPACITY: &str = "Google informó que este modelo de Antigravity está sin capacidad (503). Detuvimos la consulta. Podés elegir otro modelo en este chat o volver a probar más tarde.";

// agy 1.5.22 retries this failure internally without sending an ACP error.
// Match only the model runner, never an ancillary request (such as title generation).
fn capacity_retry(line: &[u8]) -> bool {
    let Ok(line) = std::str::from_utf8(line) else {
        return false;
    };
    let Some((header, body)) = line.split_once("] ") else {
        return false;
    };
    let mut fields = header.split_ascii_whitespace();
    let (Some(day), Some(_time), Some(thread), Some(site), None) = (
        fields.next(),
        fields.next(),
        fields.next(),
        fields.next(),
        fields.next(),
    ) else {
        return false;
    };
    let Some(line_no) = site.strip_prefix("run.go:") else {
        return false;
    };
    if day.len() != 5
        || !matches!(day.as_bytes()[0], b'I' | b'W' | b'E')
        || !day.as_bytes()[1..].iter().all(u8::is_ascii_digit)
        || thread.parse::<u64>().is_err()
        || line_no.parse::<u32>().is_err()
    {
        return false;
    }
    body.strip_prefix("Run: attempt ").and_then(|s| s.split_once(' ')).is_some_and(|(attempt, error)| {
        attempt.parse::<u32>().is_ok() && error.starts_with("failed (transport error (Unavailable, HTTP 503): No capacity available for model ")
    })
}

async fn wait_for_capacity_retry(path: &Path) {
    let mut file = loop {
        if let Ok(file) = tokio::fs::File::open(path).await {
            break file;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    };
    // Keep only a bounded prefix of each record, even when a CLI log contains a large JSON frame.
    let mut prefix = Vec::with_capacity(512);
    let mut buf = [0; 8192];
    loop {
        match file.read(&mut buf).await {
            Ok(0) => tokio::time::sleep(Duration::from_millis(250)).await,
            Ok(n) => {
                for &b in &buf[..n] {
                    if b == b'\n' {
                        if capacity_retry(&prefix) {
                            return;
                        }
                        prefix.clear();
                    } else if prefix.len() < 512 {
                        prefix.push(b);
                    }
                }
            }
            // Diagnostics are optional; EOF polling or a broken log must not block ACP or fabricate an error.
            Err(_) => return std::future::pending().await,
        }
    }
}

async fn consult(
    r: &mut (impl AsyncBufRead + Unpin),
    w: &mut (impl AsyncWrite + Unpin),
    work: &Path,
    question: &str,
    model: Option<&str>,
    mut progress: impl FnMut(ConsultProgress),
) -> Result<String, String> {
    let mut text = String::new();
    let session = open_session(r, w, work, &mut progress).await?;
    let sid = session_id(&session)?;
    if let Some(id) = model {
        apply_model(r, w, &session, id).await?;
    }
    tokio::time::timeout(Duration::from_secs(10), send(
        w,
        json!({"jsonrpc":"2.0","id":3,"method":"session/prompt","params":{"sessionId":sid,"prompt":[{"type":"text","text":question}]}}),
    )).await.map_err(|_| "No pude confirmar el envío a Antigravity. No repetimos la consulta.")??;
    progress(ConsultProgress::Waiting);
    let log = work.parent().unwrap_or(work).join(ACP_LOG);
    let done = tokio::select! {
        biased;
        result = tokio::time::timeout(Duration::from_secs(120), answer(r, w, 3, Some(sid), &mut text, &mut progress)) =>
            result.map_err(|_| "Antigravity no terminó en 2 minutos. Enviamos el texto a la CLI una sola vez; no sabemos si Google lo procesó.")??,
        () = wait_for_capacity_retry(&log) => return Err(AT_CAPACITY.into()),
    };
    if done["stopReason"] != "end_turn" || text.trim().is_empty() {
        return Err("El agente no confirmó una respuesta completa.".into());
    }
    Ok(text)
}

async fn run_agent(
    agent: ChatAgent,
    question: &str,
    model: Option<&str>,
    mut cancel: tokio::sync::watch::Receiver<bool>,
    progress: impl FnMut(ConsultProgress),
) -> Result<String, String> {
    let exe = tokio::task::spawn_blocking(move || agent.executable())
        .await
        .map_err(|_| "No pude verificar la CLI.")??;
    let home = tempfile::Builder::new()
        .prefix("eureka-consult-")
        .tempdir()
        .map_err(|_| "No se pudo crear el espacio temporal.")?;
    if *cancel.borrow() {
        return Err("Envío detenido.".into());
    }
    if agent == ChatAgent::Codex {
        return run_codex(&exe, home.path(), question, cancel, progress).await;
    }
    let (work, mut child) = spawn_agy(&exe, home.path())?;
    #[cfg(windows)]
    let _tree = process_tree(&child)
        .map_err(|_| "No se pudo aislar el proceso; no se envió la consulta.")?;
    let mut r = BufReader::new(child.stdout.take().ok_or("Falta el canal de respuesta.")?);
    let mut w = child.stdin.take().ok_or("Falta el canal de consulta.")?;
    let result = tokio::select! {
        biased;
        _ = cancel.wait_for(|v|*v) => Err("Consulta detenida. Si el agente ya la recibió, puede contar para tu cuota.".into()),
        result = consult(&mut r, &mut w, &work, question, model, progress) => result,
    };
    let _ = child.kill().await;
    result
}

fn spawn_agy(exe: &Path, home: &Path) -> Result<(PathBuf, tokio::process::Child), String> {
    let work = prepare(home).map_err(|_| "No se pudo aplicar la política del piloto.")?;
    let child = isolated_command(exe, home, &work)
        .args([
            "acp",
            "--agent",
            "eureka-study",
            "--sandbox",
            "--disable-telemetry",
            "--include-default-customizations=false",
        ])
        .arg("--log-file")
        .arg(home.join(ACP_LOG))
        .spawn()
        .map_err(|_| "No se pudo abrir Antigravity.")?;
    Ok((work, child))
}

async fn model_setup(id: Option<&str>) -> Result<(ModelCatalog, Option<AgentModel>), String> {
    let exe = tokio::task::spawn_blocking(|| ChatAgent::Antigravity.executable())
        .await
        .map_err(|_| "No pude verificar la CLI.")??;
    let home = tempfile::Builder::new()
        .prefix("eureka-models-")
        .tempdir()
        .map_err(|_| "No pude crear la sesión temporal.")?;
    let (work, mut child) = spawn_agy(&exe, home.path())?;
    #[cfg(windows)]
    let _tree = process_tree(&child)
        .map_err(|_| "No se pudo aislar el proceso; no se envió la consulta.")?;
    let mut r = BufReader::new(child.stdout.take().ok_or("Falta el canal de respuesta.")?);
    let mut w = child.stdin.take().ok_or("Falta el canal de consulta.")?;
    let result = async {
        let session = open_session(&mut r, &mut w, &work, &mut |_| {}).await?;
        let choice = match id {
            Some(id) => Some(apply_model(&mut r, &mut w, &session, id).await?),
            None => None,
        };
        Ok((ModelCatalog::from_session(&session), choice))
    }
    .await;
    let _ = child.kill().await;
    result
}

#[tauri::command]
pub async fn antigravity_models() -> Result<ModelCatalog, String> {
    model_setup(None).await.map(|(catalog, _)| catalog)
}

#[tauri::command]
pub async fn choose_antigravity_model(
    state: tauri::State<'_, crate::AppState>,
    model: Option<String>,
    session: Option<String>,
) -> Result<Option<AgentModel>, String> {
    let choice = match model {
        Some(id) => model_setup(Some(&id)).await?.1,
        None => None,
    };
    if let Some(id) = session {
        let running = state.running.lock().unwrap();
        if running.contains_key(&id) {
            return Err("Esperá a que termine la respuesta antes de cambiar el modelo.".into());
        }
        let mut s = state.sessions.load(&id).map_err(|e| e.to_string())?;
        if s.chat_agent != Some(ChatAgent::Antigravity) {
            return Err("Este chat no usa Antigravity.".into());
        }
        s.antigravity_model = choice.clone();
        state.sessions.save_quiet(&s).map_err(|e| e.to_string())?;
    } else {
        state
            .settings
            .select_antigravity_model(choice.clone())
            .map_err(|e| e.to_string())?;
    }
    Ok(choice)
}

async fn run_codex(
    exe: &Path,
    dir: &Path,
    question: &str,
    mut cancel: tokio::sync::watch::Receiver<bool>,
    mut progress: impl FnMut(ConsultProgress),
) -> Result<String, String> {
    let mut cmd = isolated_command(exe, dir, dir);
    // Only the official CLI reads its login. Never pass API keys, shell wrappers or user plugins.
    let auth_home = env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .or_else(|| env::var_os("USERPROFILE").map(|p| PathBuf::from(p).join(".codex")))
        .filter(|p| p.is_absolute())
        .ok_or("No encontré el perfil de Codex. Abrí Codex e iniciá sesión.")?;
    cmd.env("CODEX_HOME", auth_home);
    cmd.args([
        "exec",
        "--ignore-user-config",
        "--ignore-rules",
        "--skip-git-repo-check",
        "--ephemeral",
        "--sandbox",
        "read-only",
        "--json",
        "-c",
        "approval_policy=\"never\"",
        "-c",
        "forced_login_method=\"chatgpt\"",
        "-c",
        "web_search=\"disabled\"",
        "-c",
        "features.skip_host_skill_discovery=true",
    ]);
    for feature in [
        "shell_tool",
        "unified_exec",
        "apply_patch_freeform",
        "apps",
        "plugins",
        "hooks",
        "js_repl",
        "computer_use",
        "image_generation",
        "view_image",
        "multi_agent",
        "multi_agent_v2",
        "code_mode",
    ] {
        cmd.arg("-c").arg(format!("features.{feature}=false"));
    }
    let mut child = cmd
        .arg("-")
        .spawn()
        .map_err(|_| "No pude abrir Codex CLI.")?;
    #[cfg(windows)]
    let _tree =
        process_tree(&child).map_err(|_| "No pude aislar Codex. No se envió el mensaje.")?;
    let run = async {
        let mut stdin = child.stdin.take().ok_or("No se abrió el canal de Codex.")?;
        stdin
            .write_all(question.as_bytes())
            .await
            .map_err(|_| "No pude enviar el mensaje a Codex.")?;
        drop(stdin);
        progress(ConsultProgress::Waiting);
        let mut lines = BufReader::new(child.stdout.take().ok_or("Falta la salida de Codex.")?);
        let mut text = String::new();
        let mut done = false;
        for _ in 0..1024 {
            let mut line = Vec::new();
            (&mut lines)
                .take(131072)
                .read_until(b'\n', &mut line)
                .await
                .map_err(|_| "Se cortó la respuesta de Codex.")?;
            if line.is_empty() {
                break;
            }
            if line.last() != Some(&b'\n') {
                return Err("Evento de Codex incompleto.".into());
            }
            let event: Value =
                serde_json::from_slice(&line).map_err(|_| "Codex devolvió un evento ilegible.")?;
            match event["type"].as_str() {
                Some("item.completed") if event["item"]["type"] == "agent_message" => {
                    let delta = event["item"]["text"].as_str().unwrap_or("");
                    if text.len() + delta.len() + 2 > 65536 {
                        return Err("La respuesta es demasiado larga.".into());
                    }
                    let piece = if text.is_empty() {
                        delta.to_owned()
                    } else {
                        format!("\n\n{delta}")
                    };
                    text.push_str(&piece);
                    progress(ConsultProgress::Text { delta: piece });
                }
                Some("turn.completed") => {
                    done = true;
                    break;
                }
                Some("turn.failed" | "error") => {
                    return Err(
                        "Codex no completó el mensaje. Revisá tu sesión en la CLI; no se reenvió."
                            .into(),
                    );
                }
                _ => {}
            }
        }
        if !done || text.trim().is_empty() {
            return Err("Codex salió sin dar una respuesta completa. Revisá el login y la versión de la CLI.".into());
        }
        Ok(text)
    };
    let result = tokio::select! {
        biased;
        _ = cancel.wait_for(|v| *v) => Err("Consulta a Codex detenida.".into()),
        result = tokio::time::timeout(Duration::from_secs(120), run) => result.unwrap_or_else(|_| Err("Codex no terminó en 2 minutos. No se reenvió.".into())),
    };
    let _ = child.kill().await;
    result
}

const INPUT_LIMIT: usize = 32 * 1024;

/// Snapshot only the books explicitly attached to this turn, not paths or the library catalog.
pub fn user_message(
    state: &crate::AppState,
    text: &str,
    ids: &[String],
) -> anyhow::Result<crate::llm::Msg> {
    anyhow::ensure!(
        ids.len() <= 5 && !text.trim().is_empty() && !text.trim_start().starts_with('/'),
        "Enviá una pregunta de estudio sin comandos y hasta cinco adjuntos."
    );
    let mut excerpts = String::new();
    for id in ids {
        let b = state.library.load(id)?;
        anyhow::ensure!(
            b.scanned.is_empty() && !b.ocr.as_ref().is_some_and(|o| !o.pending.is_empty()),
            "Todavía faltan páginas por leer en «{}». Esperá al OCR o compartí un fragmento.",
            b.title
        );
        anyhow::ensure!(
            !b.sections.is_empty(),
            "«{}» no tiene texto legible.",
            b.title
        );
        excerpts.push_str(&format!("\n\nDocumento: {}", b.title));
        for s in b.sections {
            anyhow::ensure!(
                excerpts.len() + s.markdown.len() + s.title.len() + text.len() < INPUT_LIMIT,
                "El material supera los 32 KB. Compartí solo las páginas que necesitás."
            );
            excerpts.push_str(&format!("\n{}\n{}", s.title, s.markdown));
        }
    }
    anyhow::ensure!(
        text.len() + excerpts.len() <= INPUT_LIMIT,
        "El mensaje supera los 32 KB. Compartí un fragmento más corto."
    );
    Ok(crate::llm::Msg::user(
        text.trim(),
        (!excerpts.is_empty()).then(|| json!({"kind":"agent_material","text":excerpts})),
    ))
}

fn chat_prompt(s: &crate::session::Session) -> anyhow::Result<String> {
    anyhow::ensure!(
        s.phase == crate::session::Phase::Chat
            && s.chat_agent.is_some()
            && s.messages.last().is_some_and(|m| m.role == "user"),
        "Esta conversación no tiene un envío pendiente al agente."
    );
    let mut parts = Vec::new();
    let mut len = 0;
    for m in s
        .messages
        .iter()
        .rev()
        .filter(|m| matches!(m.role.as_str(), "user" | "assistant"))
        .take(12)
    {
        if m.meta
            .as_ref()
            .is_some_and(|v| v["kind"] == "agent_incomplete")
        {
            continue;
        }
        let material = m
            .meta
            .as_ref()
            .filter(|v| v["kind"] == "agent_material")
            .and_then(|v| v["text"].as_str())
            .unwrap_or("");
        let part = format!(
            "{}: {}{}",
            if m.role == "user" {
                "Estudiante"
            } else {
                "Agente"
            },
            m.content.as_deref().unwrap_or(""),
            material
        );
        if !parts.is_empty() && len + part.len() > INPUT_LIMIT {
            break;
        }
        len += part.len() + 2;
        parts.push(part);
    }
    parts.reverse();
    Ok(parts.join("\n\n"))
}

pub async fn chat_turn(
    state: &crate::AppState,
    s: &mut crate::session::Session,
    ch: &tauri::ipc::Channel<crate::agent::AgentEvent>,
    cancel: tokio::sync::watch::Receiver<bool>,
) -> anyhow::Result<()> {
    use crate::agent::AgentEvent;
    let agent = s
        .chat_agent
        .ok_or_else(|| anyhow::anyhow!("Falta el agente de este chat."))?;
    anyhow::ensure!(
        !s.agent_turn_started,
        "Este envío ya se intentó. No lo repetimos al volver a abrir el chat."
    );
    let prompt = chat_prompt(s)?;
    s.agent_turn_started = true;
    state.sessions.save(s)?;
    let _ = ch.send(AgentEvent::Session {
        session: Box::new(s.clone()),
    });
    let _ = ch.send(AgentEvent::Activity {
        label: "Abriendo el agente instalado…".into(),
    });
    let mut partial = String::new();
    let result = run_agent(
        agent,
        &prompt,
        s.antigravity_model.as_ref().map(|m| m.id.as_str()),
        cancel,
        |e| {
            let _ = ch.send(match e {
                ConsultProgress::Text { delta } => {
                    partial.push_str(&delta);
                    AgentEvent::Text { delta }
                }
                ConsultProgress::OpeningSession => AgentEvent::Activity {
                    label: "Abriendo la sesión del agente…".into(),
                },
                ConsultProgress::Waiting => AgentEvent::Activity {
                    label: "Mensaje enviado. Esperando al agente…".into(),
                },
            });
        },
    )
    .await;
    let text = match &result {
        Ok(t) => t.clone(),
        Err(_) if !partial.is_empty() => format!("{partial}\n\n[Respuesta incompleta]"),
        Err(_) => String::new(),
    };
    if !text.is_empty() {
        s.messages.push(crate::llm::Msg {
            role: "assistant".into(),
            content: Some(text),
            tool_calls: None,
            tool_call_id: None,
            meta: result.is_err().then(|| json!({"kind":"agent_incomplete"})),
        });
        state.sessions.save(s)?;
        let _ = ch.send(AgentEvent::Session {
            session: Box::new(s.clone()),
        });
    }
    result.map(|_| ()).map_err(anyhow::Error::msg)
}

#[cfg(windows)]
fn process_tree(
    child: &tokio::process::Child,
) -> std::io::Result<std::os::windows::io::OwnedHandle> {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows_sys::Win32::System::JobObjects::*;
    // Own the job before any fallible step. Closing it also terminates descendants.
    unsafe {
        let h = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if h.is_null() {
            return Err(std::io::Error::last_os_error());
        }
        let job = OwnedHandle::from_raw_handle(h);
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            h,
            JobObjectExtendedLimitInformation,
            (&limits as *const _ as *const std::ffi::c_void).cast(),
            std::mem::size_of_val(&limits) as u32,
        ) == 0
            || AssignProcessToJobObject(
                job.as_raw_handle(),
                child.raw_handle().ok_or(std::io::ErrorKind::BrokenPipe)?,
            ) == 0
        {
            return Err(std::io::Error::last_os_error());
        }
        Ok(job)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NO_CAPACITY_LINE: &str = "W1203 00:28:23.123456  42 run.go:308] Run: attempt 1 failed (transport error (Unavailable, HTTP 503): No capacity available for model example on the server), retrying in 4s";

    #[test]
    fn only_classifies_the_model_runner_capacity_error() {
        assert!(capacity_retry(NO_CAPACITY_LINE.as_bytes()));
        for other in [
            NO_CAPACITY_LINE.replace("run.go:", "conversation_title.go:"),
            NO_CAPACITY_LINE.replace("HTTP 503", "HTTP 429"),
            NO_CAPACITY_LINE.replace("No capacity available", "Network unreachable"),
            format!("I1203 00:28:23.123456 42 trace.go:7] prompt: {NO_CAPACITY_LINE}"),
        ] {
            assert!(!capacity_retry(other.as_bytes()));
        }
    }

    #[tokio::test]
    async fn capacity_in_private_log_ends_a_silent_turn_without_resending() {
        let home = tempfile::tempdir().unwrap();
        let work = home.path().join("study");
        let log = home.path().join(ACP_LOG);
        let (client, server) = tokio::io::duplex(4096);
        let (rx, mut w) = tokio::io::split(client);
        let mut r = BufReader::new(rx);
        let (server_rx, mut out) = tokio::io::split(server);
        let mut lines = BufReader::new(server_rx).lines();
        let server = async {
            for (id, method, response) in [
                (
                    1,
                    "initialize",
                    json!({"protocolVersion":1,"agentInfo":{"version":"1.5.22"}}),
                ),
                (2, "session/new", json!({"sessionId":"dry-run"})),
            ] {
                let req: Value =
                    serde_json::from_str(&lines.next_line().await.unwrap().unwrap()).unwrap();
                assert_eq!(req["method"], method);
                send(&mut out, json!({"jsonrpc":"2.0","id":id,"result":response}))
                    .await
                    .unwrap();
            }
            let prompt: Value =
                serde_json::from_str(&lines.next_line().await.unwrap().unwrap()).unwrap();
            assert_eq!(prompt["method"], "session/prompt");
            // End an unrelated oversized line, then append the actual retry across two writes.
            tokio::fs::write(
                &log,
                format!("{}\n{}", "x".repeat(13000), &NO_CAPACITY_LINE[..40]),
            )
            .await
            .unwrap();
            tokio::time::sleep(Duration::from_millis(350)).await;
            let mut f = tokio::fs::OpenOptions::new()
                .append(true)
                .open(log)
                .await
                .unwrap();
            f.write_all(format!("{}\n", &NO_CAPACITY_LINE[40..]).as_bytes())
                .await
                .unwrap();
            f.flush().await.unwrap();
            assert!(
                lines.next_line().await.unwrap().is_none(),
                "there must be no second prompt"
            );
        };
        let client = async {
            let res = consult(&mut r, &mut w, &work, "test", None, |_| {}).await;
            w.shutdown().await.unwrap();
            assert_eq!(res.unwrap_err(), AT_CAPACITY);
        };
        tokio::time::timeout(Duration::from_secs(5), async {
            tokio::join!(client, server);
        })
        .await
        .unwrap();
    }

    #[test]
    fn provider_threads_use_only_their_attached_books_and_keep_the_teacher_for_internal_tasks() {
        let dir = tempfile::tempdir().unwrap();
        let state = crate::AppState::new(dir.path().to_owned());
        let chosen = state
            .library
            .import(
                "Programa",
                "a.pdf",
                "# Unidad 1\nDiscos LVM",
                1,
                vec![],
                None,
            )
            .unwrap();
        state
            .library
            .import("Otro alumno", "b.pdf", "MATERIAL AJENO", 1, vec![], None)
            .unwrap();
        let pending = state
            .library
            .import("Escaneado", "c.pdf", "Parcial", 2, vec![2], None)
            .unwrap();
        assert!(user_message(&state, "Clase", &[pending.id]).is_err());
        let mut s = crate::session::Session::new_chat("Clase");
        let previous = state.settings.load().roles.teacher.model;
        state
            .settings
            .select_chat_agent(Some(ChatAgent::Antigravity))
            .unwrap();
        s.chat_agent = state.settings.view().chat_agent;
        s.messages = vec![user_message(&state, "Armá una ruta", &[chosen.id]).unwrap()];
        state.sessions.save(&mut s).unwrap();
        let sent = chat_prompt(&state.sessions.load(&s.id).unwrap()).unwrap();
        assert!(
            sent.contains("Armá una ruta")
                && sent.contains("Discos LVM")
                && !sent.contains("MATERIAL AJENO")
        );
        state.settings.select_chat_agent(None).unwrap();
        assert_eq!(
            state.sessions.load(&s.id).unwrap().chat_agent,
            Some(ChatAgent::Antigravity)
        );
        assert_eq!(state.settings.view().roles.teacher.model, previous);
    }
    #[test]
    fn probe_has_no_session_prompt_or_permissions() {
        let req = handshake();
        assert_eq!(req["method"], "initialize");
        assert_eq!(req["params"]["clientCapabilities"], json!({}));
        assert_eq!(
            version(br#"{"jsonrpc":"2.0","id":1,"method":"session/request_permission"}"#),
            None
        );
        assert_eq!(version(br#"{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1,"agentInfo":{"name":"Antigravity ACP Server","version":"1.5.22"}}}"#).as_deref(), Some("1.5.22"));
    }
    #[tokio::test]
    #[ignore = "requires the official local CLI; no session or inference"]
    async fn real_initialize_only() {
        assert!(!probe_antigravity().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn unavailable_or_rejected_model_never_sends_a_prompt() {
        for (advertised, reply) in [
            (false, ""),
            (true, r#"{"jsonrpc":"2.0","id":4,"error":{"code":-32602}}"#),
        ] {
            let session = if advertised {
                json!({"sessionId":"a","models":{"availableModels":[{"name":"Elegido","modelId":"selected"}]}})
            } else {
                json!({"sessionId":"a"})
            };
            let wire = format!(
                "{}\n{}\n{reply}\n",
                json!({"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1,"agentInfo":{"version":"1.5.22"}}}),
                json!({"jsonrpc":"2.0","id":2,"result":session})
            );
            let mut out = Vec::new();
            assert!(
                consult(
                    &mut wire.as_bytes(),
                    &mut out,
                    Path::new("study"),
                    "secreto",
                    Some("selected"),
                    |_| {}
                )
                .await
                .is_err()
            );
            let written = String::from_utf8(out).unwrap();
            assert!(!written.contains("session/prompt") && !written.contains("secreto"));
            assert_eq!(written.contains("session/set_model"), advertised);
        }
    }

    #[tokio::test]
    async fn one_explicit_question_denies_agent_permissions_and_ignores_other_sessions() {
        let (client, server) = tokio::io::duplex(4096);
        let (rx, mut tx) = tokio::io::split(client);
        let mut rx = BufReader::new(rx);
        let (server_rx, mut server_tx) = tokio::io::split(server);
        let mut lines = BufReader::new(server_rx).lines();
        let agent = async {
            let _ = lines.next_line().await.unwrap();
            send(
                &mut server_tx,
                json!({"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1,"agentInfo":{"version":"1.5.22"}}}),
            )
            .await
            .unwrap();
            let new = lines.next_line().await.unwrap().unwrap();
            assert!(new.contains("session/new") && !new.contains("session/load"));
            send(
                &mut server_tx,
                json!({"jsonrpc":"2.0","id":2,"result":{"sessionId":"A","models":{"currentModelId":"high","availableModels":[{"modelId":"low","name":"Low"}]}}}),
            )
            .await
            .unwrap();
            let change: Value =
                serde_json::from_str(&lines.next_line().await.unwrap().unwrap()).unwrap();
            assert_eq!(change["method"], "session/set_model");
            assert_eq!(change["params"], json!({"sessionId":"A","modelId":"low"}));
            send(&mut server_tx, json!({"jsonrpc":"2.0","id":4,"result":{}}))
                .await
                .unwrap();
            let prompt: Value =
                serde_json::from_str(&lines.next_line().await.unwrap().unwrap()).unwrap();
            assert_eq!(
                prompt["params"]["prompt"],
                json!([{"type":"text","text":"Una pregunta"}])
            );
            send(
                &mut server_tx,
                json!({"jsonrpc":"2.0","method":"session/request_permission","id":42}),
            )
            .await
            .unwrap();
            assert!(
                lines
                    .next_line()
                    .await
                    .unwrap()
                    .unwrap()
                    .contains("cancelled")
            );
            for (id, t) in [("B", "otra clase"), ("A", "respuesta")] {
                send(
                    &mut server_tx,
                    json!({"jsonrpc":"2.0","method":"session/update","params":{"sessionId":id,"update":{
                        "sessionUpdate":"agent_message_chunk","content":{"type":"text","text":t}
                    }}}),
                )
                .await
                .unwrap();
            }
            send(
                &mut server_tx,
                json!({"jsonrpc":"2.0","id":3,"result":{"stopReason":"end_turn"}}),
            )
            .await
            .unwrap();
        };
        let mut events = Vec::new();
        let (result, ()) = tokio::join!(
            consult(
                &mut rx,
                &mut tx,
                Path::new("study"),
                "Una pregunta",
                Some("low"),
                |e| { events.push(e) }
            ),
            agent
        );
        assert_eq!(result.unwrap(), "respuesta");
        assert_eq!(
            events,
            [
                ConsultProgress::OpeningSession,
                ConsultProgress::Waiting,
                ConsultProgress::Text {
                    delta: "respuesta".into()
                }
            ]
        );
    }
}
