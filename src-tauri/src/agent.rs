//! The agent loop: one learner turn → model calls + tool executions until the
//! model asks a question, stops calling tools, or hits the step cap.

use crate::llm::{self, Endpoint, Msg, Subscription};
use crate::session::{Phase, Session};
use crate::settings::ModelRef;
use crate::tools::{self, Outcome};
use crate::AppState;
use anyhow::{anyhow, Result};
use serde::Serialize;
use tokio::sync::watch;
use tauri::ipc::Channel;

/// Hard cap on model calls per learner turn (paid APIs: never loop forever).
pub const MAX_STEPS: usize = 12;

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AgentEvent {
    /// A streamed text fragment of the assistant message in progress.
    Text { delta: String },
    /// What the agent is doing right now, in words ("Buscando en tu biblioteca…").
    Activity { label: String },
    /// The persisted session after a step (plan, phase, messages...).
    Session { session: Box<Session> },
    /// A control the screen must run now (AC-122): the person asked for it in words.
    Ui { command: serde_json::Value, receipt: String },
    Error { message: String },
    Done,
}

/// What the learner reads while a tool runs. Unknown tools get a neutral line, never a raw name.
pub fn activity_label(tool: &str) -> &'static str {
    match tool {
        t if t == crate::research::TOOL => "Mandando a investigar en la web…",
        "library_search" => "Buscando en tu biblioteca…",
        "library_read" => "Leyendo un pasaje de tu biblioteca…",
        "read_url" => "Leyendo el enlace…",
        "recall" => "Recordando lo que ya viste…",
        "make_cards" => "Armando tarjetas de repaso…",
        "propose_timetable" => "Armando tu horario…",
        "propose_exam" => "Armando tu preparación…",
        "propose_route" => "Investigando cómo se enseña y armando tu ruta…",
        "folder_overview" => "Mirando la carpeta…",
        "folder_read" => "Leyendo el archivo…",
        "organize_folder" => "Pensando cómo ordenar la carpeta…",
        "propose_changes" => "Armando los cambios…",
        "show_plot" => "Armando el gráfico interactivo…",
        "show_concept_map" => "Armando el mapa conceptual…",
        "show_diagram" => "Dibujando el diagrama…",
        "show_demo" => "Preparando la simulación…",
        "app_status" => "Mirando cómo venís…",
        "ui_command" => "Haciéndolo…",
        "set_phase" | "begin_learning" => "Preparando la sesión…",
        _ => "Preparando la respuesta…",
    }
}

/// AC-123: a read of how the person is doing, from what the app keeps: exams and
/// their dates, cards due, minutes studied, recent sessions and books.
pub fn app_status(state: &AppState) -> String {
    let today = chrono::Local::now().date_naive();
    let mut out = String::from("## Cómo viene la persona\n");
    let ui = state.ui_snapshot();
    if !ui.is_empty() {
        out.push_str(&format!("### En pantalla\n{ui}\n"));
    }
    let exams = state.exams.list();
    out.push_str("### Exámenes\n");
    if exams.is_empty() {
        out.push_str("- (ninguno todavía)\n");
    }
    for e in exams.iter().take(8) {
        let when = match e.exam_date.as_deref().and_then(|d| chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").ok()) {
            Some(d) => format!("{} (faltan {} días)", d.format("%d/%m/%Y"), (d - today).num_days()),
            None => "sin fecha".into(),
        };
        let last = e.last_score.map(|s| format!(", último simulacro {:.0} %", s * 100.0)).unwrap_or_default();
        out.push_str(&format!("- {}: {when}; {} temas, {} empezados, {} para repasar{last}\n", e.name, e.topics, e.started, e.to_review));
    }
    let decks: Vec<_> = state.decks.all().iter().map(|d| d.summary(today)).collect();
    let due: usize = decks.iter().map(|d| d.due).sum();
    out.push_str(&format!("### Tarjetas\n- {due} para repasar hoy en {} {}\n", decks.len(), if decks.len() == 1 { "mazo" } else { "mazos" }));
    for d in decks.iter().filter(|d| d.due > 0).take(5) {
        out.push_str(&format!("  - {}: {} vencidas\n", d.name, d.due));
    }
    let since = (today - chrono::Duration::days(6)).format("%Y-%m-%d").to_string();
    let log = state.study.since(&since);
    let day = today.format("%Y-%m-%d").to_string();
    let week: f64 = log.iter().map(|e| e.minutes).sum::<f64>() + 0.0; // an empty sum is -0.0
    let today_min: f64 = log.iter().filter(|e| e.day == day).map(|e| e.minutes).sum::<f64>() + 0.0;
    out.push_str(&format!("### Estudio\n- hoy {today_min:.0} min, últimos 7 días {week:.0} min\n"));
    let sessions = state.sessions.list();
    out.push_str(&format!("### Sesiones\n- {} en total", sessions.len()));
    for s in sessions.iter().take(3) {
        out.push_str(&format!("\n  - {} ({:?})", s.title, s.phase));
    }
    out.push_str(&format!("\n### Biblioteca\n- {} libros\n", state.library.index().titles().len()));
    out
}

/// Which configured model a role uses: its own if set, else the teacher's.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Prober,
    Teacher,
    Extractor,
    Practice,
    Researcher,
    /// Speech to text (AC-65). No fallback: the teacher's model can't transcribe.
    Speech,
}

impl Role {
    /// Its name in the usage log (AC-186).
    pub fn name(self) -> &'static str {
        match self {
            Role::Prober => "prober",
            Role::Teacher => "teacher",
            Role::Extractor => "extractor",
            Role::Practice => "practice",
            Role::Researcher => "researcher",
            Role::Speech => "speech",
        }
    }
}

pub async fn endpoint_for(state: &AppState, role: Role) -> Result<Endpoint> {
    endpoint_for_context(state, role, false).await
}

/// An autonomous pass (memory consolidation), not something the person just
/// asked for. Subscription plans need their explicit background grant here.
pub async fn endpoint_for_background(state: &AppState, role: Role) -> Result<Endpoint> {
    endpoint_for_context(state, role, true).await
}

async fn endpoint_for_context(state: &AppState, role: Role, background: bool) -> Result<Endpoint> {
    let settings = state.settings.load();
    let keys = state.settings.keys();
    let own = match role {
        Role::Prober => &settings.roles.prober,
        Role::Teacher => &settings.roles.teacher,
        Role::Extractor => &settings.roles.extractor,
        Role::Practice => &settings.roles.practice,
        Role::Researcher => &settings.roles.researcher,
        Role::Speech => &settings.roles.speech,
    };
    if role == Role::Speech && own.model.is_empty() {
        return Err(anyhow!("Para el speaking configurá un modelo de transcripción en Ajustes → Voz (por ejemplo whisper-1 de OpenAI o whisper-large-v3 de Groq)."));
    }
    let chosen: &ModelRef = if own.model.is_empty() { &settings.roles.teacher } else { own };
    if chosen.model.is_empty() || chosen.provider_id.is_empty() {
        return Err(anyhow!("No hay modelo configurado. Abrí Ajustes y elegí proveedor y modelo."));
    }
    let provider = settings
        .providers
        .iter()
        .find(|p| p.id == chosen.provider_id)
        .ok_or_else(|| anyhow!("El proveedor '{}' no existe.", chosen.provider_id))?;
    let (base_url, access, subscription) = match state.accounts.for_inference(&provider.id)? {
        // A connected subscription replaces the API key for its provider and
        // speaks a different API (see `Endpoint::subscription`).
        Some(account) => {
            if account.grant.is_none() { return Err(crate::oauth::Reconnect.into()); }
            if role == Role::Speech { anyhow::bail!("El plan de ChatGPT no incluye transcripción por API. Elegí voz local en Ajustes."); }
            if background && matches!(role, Role::Extractor | Role::Researcher) && !account.grant.as_ref().is_some_and(|g| g.background) {
                anyhow::bail!("No autorizaste usar ChatGPT para memoria e investigaciones. Podés habilitarlo en Ajustes → Conexión.");
            }
            let account = valid_account(state, &provider.id, account).await?;
            let base_url = crate::oauth::API_BASE.to_string();
            #[cfg(test)]
            let base_url = if account.base_url.starts_with("http://127.0.0.1:") { account.base_url.clone() } else { base_url };
            let subscription = Subscription;
            (base_url, account.access, Some(subscription))
        }
        None => {
            let api_key = keys
                .get(&provider.id)
                .filter(|k| !k.is_empty())
                .ok_or_else(|| anyhow!("Falta la API key de {}. Cargala en Ajustes.", provider.label))?;
            (provider.base_url.clone(), api_key.clone(), None)
        }
    };
    let usage = crate::usage::Tag::new(state.usage.clone(), role.name());
    Ok(Endpoint { base_url, api_key: access, model: chosen.model.clone(), context_tokens: context_tokens(chosen), session: crate::llm::app_session(), subscription, usage, quick: false })
}

/// OpenAI rotates the refresh token on every use, so two refreshes racing with
/// the same token log the account out. One at a time; the one that waited
/// reads what the winner saved and does not refresh again.
pub(crate) static REFRESH_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// The account with a token that still works. Refreshing writes the new pair
/// back, so the next run does not refresh again.
pub(crate) async fn valid_account(state: &AppState, provider_id: &str, account: crate::accounts::Account) -> Result<crate::accounts::Account> {
    if account.grant.is_none() { return Err(crate::oauth::Reconnect.into()); }
    if !account.needs_refresh(chrono::Utc::now().timestamp_millis()) {
        return Ok(account);
    }
    let _turn = REFRESH_LOCK.lock().await;
    let Some(current) = state.accounts.get(provider_id) else {
        return Err(anyhow!("La cuenta de ChatGPT ya no está conectada. Conectala de nuevo en Ajustes."));
    };
    if current.account_id != account.account_id || current.grant != account.grant { return Err(crate::oauth::Reconnect.into()); }
    if !current.needs_refresh(chrono::Utc::now().timestamp_millis()) {
        return Ok(current);
    }
    let next = crate::oauth::refresh(&current).await?;
    state.accounts.put(provider_id, &next)?;
    Ok(next)
}

/// The model's context window from Settings (thousands of tokens), or the default.
pub fn context_tokens(m: &ModelRef) -> usize {
    m.context_k.filter(|k| *k >= 4).map_or(crate::context::DEFAULT_BUDGET, |k| k as usize * 1000)
}

/// The session's phase decides the role: the prober measures, the teacher does the rest.
async fn endpoint(state: &AppState, s: &Session) -> Result<Endpoint> {
    let mut ep = endpoint_for(state, if s.phase == Phase::Probe { Role::Prober } else { Role::Teacher }).await?;
    ep.session = format!("eureka-{}", s.id);
    // AC-212: the learner is waiting for this answer.
    ep.quick = true;
    ep.usage.purpose = "turn".into();
    ep.usage.phase = Some(format!("{:?}", s.phase).to_lowercase());
    ep.usage.session_id = Some(s.id.clone());
    Ok(ep)
}

/// Research calls allowed per learner turn (each one is a search + a model call).
pub const MAX_RESEARCH_PER_TURN: usize = 2;
pub const MAX_CARDS_PER_CALL: usize = 8;

/// Extra state for the teacher (audit M6): this topic's failed exam questions.
fn exam_failures(state: &AppState, s: &Session) -> String {
    let Some(link) = &s.exam else { return String::new() };
    let Ok(exam) = state.exams.load(&link.exam_id) else { return String::new() };
    let fails: Vec<String> = exam
        .review
        .iter()
        .filter(|r| r.question.topic_id.as_deref() == Some(link.topic_id.as_str()))
        .take(5)
        .map(|r| {
            let q = &r.question;
            let stem: String = q.stem.replace('\n', " ").chars().take(200).collect();
            let right: Vec<&str> = q.answer.iter().filter_map(|&i| q.options.get(i).map(String::as_str)).collect();
            format!("- {stem} → correcta: {} (aciertos seguidos: {})", right.join(" / "), r.streak)
        })
        .collect();
    if fails.is_empty() {
        return String::new();
    }
    format!("\n## Lo que falló en simulacros de este tema\nAtacá estas confusiones durante la enseñanza:\n{}\n", fails.join("\n"))
}

/// The learner's cards from this session (`make_cards`, AC-57/audit 19).
fn make_cards(state: &AppState, s: &Session, args: &str) -> String {
    #[derive(serde::Deserialize)]
    struct A {
        cards: Vec<C>,
    }
    #[derive(serde::Deserialize)]
    struct C {
        front: String,
        back: String,
    }
    let Ok(a) = serde_json::from_str::<A>(args) else { return "error: argumentos inválidos; mandá {\"cards\": [{\"front\": \"…\", \"back\": \"…\"}]}".into() };
    if a.cards.is_empty() || a.cards.len() > MAX_CARDS_PER_CALL {
        return format!("error: mandá entre 1 y {MAX_CARDS_PER_CALL} tarjetas");
    }
    let cards: Vec<(String, String)> = a.cards.into_iter().map(|c| (c.front, c.back)).collect();
    let name = format!("Sesión: {}", s.title.chars().take(60).collect::<String>());
    match crate::cards::add_to_named_deck(&state.decks, &name, crate::cards::DeckSource::Manual, &cards, chrono::Local::now().date_naive()) {
        Ok(n) => format!("{n} tarjetas agregadas al mazo «{name}» (las repetidas se saltean). El aprendiz las repasa en Tarjetas."),
        Err(e) => format!("error: {e}"),
    }
}

/// Audit item 16: the teacher asks the learner's memory on demand (read-only).
pub fn recall(state: &AppState, s: &Session, args: &str) -> String {
    let a: serde_json::Value = serde_json::from_str(args).unwrap_or_default();
    // AC-198: progressive reading — previews first, the whole record by its id.
    if let Some(id) = a["id"].as_str().map(str::trim).filter(|x| !x.is_empty()) {
        return recall_full(state, id);
    }
    let Some(query) = a["query"].as_str().map(str::trim).filter(|q| !q.is_empty()) else {
        return "error: recall necesita {\"query\": \"palabras clave\"} o {\"id\": \"M12\"}".into();
    };
    let kind = a["kind"].as_str().unwrap_or("todo");
    let mut out: Vec<String> = Vec::new();
    use crate::memdb::Kind;
    let kinds: &[Kind] = match kind {
        "ideas" => &[Kind::Idea, Kind::Domina],
        "confusiones" => &[Kind::Confusion, Kind::LeCuesta],
        "sesiones" | "examen" => &[],
        _ => &Kind::ALL,
    };
    if !kinds.is_empty() {
        out.extend(state.memdb.search(query, kinds, 6).unwrap_or_default().iter().map(crate::memdb::preview));
    }
    // AC-109: what other sessions left in memory.
    if matches!(kind, "todo" | "sesiones") {
        for r in state.memdb.search_sessions(query, &s.id, 3).unwrap_or_default() {
            out.push(format!("- [S{}] Sesión «{}» ({}): {}", r.rowid, r.title, r.at.with_timezone(&chrono::Local).format("%d/%m"), crate::memdb::short(&r.summary, 140)));
        }
    }
    let qwords: std::collections::HashSet<String> = crate::graph::normalize(query).split_whitespace().filter(|w| w.len() > 3).map(String::from).collect();
    let hits = |text: &str| crate::graph::normalize(text).split_whitespace().any(|w| qwords.contains(w));
    if matches!(kind, "todo" | "examen") {
        let exam_id = s.exam.as_ref().map(|e| e.exam_id.clone());
        for e in state.exams.list().iter().filter(|e| exam_id.is_none() || exam_id.as_deref() == Some(e.id.as_str())) {
            let Ok(exam) = state.exams.load(&e.id) else { continue };
            for r in exam.review.iter().filter(|r| hits(&r.question.stem)).take(3) {
                let stem: String = r.question.stem.replace(['\n', '\r'], " ").chars().take(160).collect();
                out.push(format!("- Falló en «{}»: {stem}", exam.name));
            }
        }
    }
    out.truncate(10);
    if out.is_empty() {
        format!("Nada en la memoria sobre «{query}». Probá con sinónimos o medilo con una pregunta.")
    } else {
        format!("Memoria sobre «{query}» (vista previa; el registro entero, con `id`):\n{}", out.join("\n"))
    }
}

/// The whole record behind a preview: `M12` (an observation) or `S3` (a session).
fn recall_full(state: &AppState, id: &str) -> String {
    let (prefix, num) = id.split_at(1.min(id.len()));
    let Ok(n) = num.parse::<i64>() else { return format!("error: «{id}» no es un id de recall (M12 o S3).") };
    let day = |d: chrono::DateTime<chrono::Utc>| d.with_timezone(&chrono::Local).format("%d/%m/%Y").to_string();
    match prefix {
        "M" | "m" => {
            let Some(o) = state.memdb.get(n).ok().flatten().filter(|o| o.state != "borrada") else { return format!("No hay nada con el id {id}.") };
            let mut out = format!("[M{}] {} — {}\n{}", o.id, o.kind.label(), o.title, if o.content == o.title { String::new() } else { format!("{}\n", o.content) });
            out.push_str(&format!("Estado: {}{}{} · actualizada {}\n", o.state, if o.verified { " · verificada" } else { "" }, if o.by_student { " · la corrigió el estudiante" } else { "" }, day(o.updated_at)));
            for e in &o.evidence {
                out.push_str(&format!("- Evidencia {}: {}\n", day(e.at), e.label));
            }
            for r in state.memdb.relations(o.id).unwrap_or_default() {
                let other = if r.from == o.id { r.to } else { r.from };
                if let Some(x) = state.memdb.get(other).ok().flatten().filter(|x| x.state != "borrada") {
                    out.push_str(&format!("- {} [M{}] {}: {}\n", r.kind, x.id, x.kind.label(), crate::memdb::short(&x.title, 100)));
                }
            }
            out
        }
        "S" | "s" => {
            let Some(r) = state.memdb.session(n).ok().flatten() else { return format!("No hay nada con el id {id}.") };
            let mut out = format!("[S{}] Sesión «{}» ({})\n{}\n", r.rowid, r.title, day(r.at), r.summary);
            if !r.pending.is_empty() {
                out.push_str(&format!("Pendiente: {}.\n", r.pending.join("; ")));
            }
            if !r.struggled.is_empty() {
                out.push_str(&format!("Le costó: {}.\n", r.struggled.join("; ")));
            }
            out
        }
        _ => format!("error: «{id}» no es un id de recall (M12 o S3)."),
    }
}

/// Audit item 18: folds the messages that left the window into `s.summary`.
/// Best effort: if the summarizer fails, the turn goes on with the old summary.
async fn refresh_summary(state: &AppState, s: &mut Session, upto: usize) {
    let from = s.summarized_upto.max(1);
    let input = crate::context::summary_input(&s.summary, &s.messages[from..upto]);
    match crate::practice::forced_valid(state, Role::Extractor, "summarize_history", crate::context::summary_tool(), crate::context::SUMMARY_TOOL, input, crate::context::parse_summary).await {
        Ok(summary) => {
            s.summary = summary;
            s.summarized_upto = upto;
            // Persist with the teacher step, not the undelivered state notices.
        }
        Err(e) => eprintln!("resumen de la sesión: {e}"),
    }
}

/// Passages the teacher can cite, per session: `[L1]`, `[L2]`… (AC-72).
fn library_refs(s: &Session) -> Vec<serde_json::Value> {
    s.messages
        .iter()
        .filter(|m| m.role == "tool")
        .filter_map(|m| m.meta.as_ref())
        .filter(|meta| meta["kind"] == "library")
        .flat_map(|meta| meta["refs"].as_array().cloned().unwrap_or_default())
        .collect()
}

pub const LIBRARY_HITS: usize = 4;
const PASSAGE_CHARS: usize = 900;
const SECTION_CHARS: usize = 6000;

fn clip(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_string();
    }
    let mut cut = max;
    while !text.is_char_boundary(cut) {
        cut -= 1;
    }
    format!("{}…", &text[..cut])
}

/// AC-189: a library search earlier in this turn already asked for a reformulation.
fn reformulated_this_turn(s: &Session) -> bool {
    let turn = s.messages.iter().rposition(|m| m.role == "user").map_or(0, |i| i + 1);
    s.messages[turn..].iter().filter_map(|m| m.meta.as_ref()).any(|meta| meta["kind"] == "library" && meta["retry"] == true)
}

/// AC-189: one line after a weak or empty search. The first time it asks for one
/// more search in other words (measured in NF-22). After that, only a search that
/// found nothing or only weak matches says to give up: a reformulation full of
/// synonyms often matches under half of its words and still has the answer.
fn retry_hint(s: &Session, what: &str, hopeless: bool) -> Option<String> {
    match (reformulated_this_turn(s), hopeless) {
        (true, true) => Some(format!("{what}: probablemente la biblioteca no trata esto. Decilo y, si hace falta, usá research.")),
        (true, false) => None,
        (false, _) => Some(format!("{what}. Antes de concluir que no está, buscá una vez más con sinónimos o como lo diría un libro.")),
    }
}

/// AC-72: BM25 over the learner's books; each passage gets a session-wide ref.
pub fn library_search(state: &AppState, s: &Session, args: &str) -> (String, serde_json::Value) {
    let a: serde_json::Value = serde_json::from_str(args).unwrap_or_default();
    let query = a["query"].as_str().unwrap_or("").trim().to_string();
    let none = serde_json::json!({ "kind": "library", "query": query, "refs": [] });
    if query.is_empty() {
        return ("error: library_search necesita {\"query\": \"palabras clave\"}".into(), none);
    }
    let index = state.library.index();
    if index.titles().is_empty() {
        return ("La biblioteca del aprendiz está vacía. Si necesitás fuentes, usá research.".into(), none);
    }
    // `retry` in the meta: this result asked for a reformulation (AC-189).
    let first_try = !reformulated_this_turn(s);
    let hits = index.search_scoped(&query, LIBRARY_HITS, s.exam.as_ref().map(|e| e.exam_id.as_str()));
    if hits.is_empty() {
        let text = retry_hint(s, &format!("La biblioteca no tiene nada sobre «{query}»"), true).unwrap_or_default();
        return (text, serde_json::json!({ "kind": "library", "query": query, "refs": [], "retry": first_try }));
    }
    let first = library_refs(s).len() + 1;
    let mut text = format!("Biblioteca — «{query}»:\n");
    let mut refs = Vec::new();
    for (i, h) in hits.iter().enumerate() {
        let n = first + i;
        let page = h.page.map(|p| format!(" · p. {p}")).unwrap_or_default();
        // NF-22: say which words matched, so a one-word match reads as weak.
        let fit = if h.weak { format!(" · coincidencia débil (solo: {})", h.matched.join(", ")) } else { format!(" · coincide: {}", h.matched.join(", ")) };
        text.push_str(&format!("\n[L{n}] «{}» · {}{page}{fit}\n{}\n", h.book_title, h.section, clip(&h.text, PASSAGE_CHARS)));
        refs.push(serde_json::json!({ "n": n, "book_id": h.book_id, "book_title": h.book_title, "section_id": h.section_id, "section": h.section, "page": h.page, "passage": crate::library::passage_key(&h.section, &h.text) }));
    }
    // AC-189: all weak, or the best passage shares under half of the query's words
    // (in NF-22 that flags 6 of the 12 paraphrases and none of the 36 keyword questions).
    let all_weak = hits.iter().all(|h| h.weak);
    let partial = hits[0].matched.len() * 2 < crate::library::query_words(&query);
    let hint = if all_weak || partial { retry_hint(s, if all_weak { "Todas las coincidencias son débiles" } else { "El primer fragmento comparte pocas palabras con la búsqueda" }, all_weak) } else { None };
    let retry = hint.is_some() && first_try;
    if let Some(hint) = hint {
        text.push_str(&format!("\n{hint}\n"));
    }
    text.push_str("\nCitá lo que uses con su número, ej.: [L1]. No cites lo que no esté acá. Para leer el pasaje citado: library_read.");
    // NF-22: what this search adds to the teacher's context, for the transcript.
    let tokens = crate::context::estimate_tokens(&[Msg::tool("", text.clone(), None)]);
    (text, serde_json::json!({ "kind": "library", "query": query, "refs": refs, "tokens": tokens, "retry": retry }))
}

/// The whole section a cited passage came from.
pub fn library_read(state: &AppState, s: &Session, args: &str) -> String {
    let a: serde_json::Value = serde_json::from_str(args).unwrap_or_default();
    let want = a["ref"].as_str().unwrap_or("").trim().trim_start_matches(['[', 'L', 'l']).trim_end_matches(']').parse::<u64>().ok();
    let refs = library_refs(s);
    let Some(r) = want.and_then(|n| refs.iter().find(|r| r["n"].as_u64() == Some(n))) else {
        return "error: ese fragmento no existe; usá un número que haya devuelto library_search (ej.: 'L1')".into();
    };
    let book_id = r["book_id"].as_str().unwrap_or("");
    if let Some(key) = r["passage"].as_str() {
        let page = r["page"].as_u64().and_then(|p| u32::try_from(p).ok());
        let index = state.library.index();
        let Some((section, passage)) = index.read_passage(book_id, page, key) else {
            return "error: el pasaje cambió o ya no existe; volvé a buscarlo con library_search".into();
        };
        let location = page.map(|p| format!(" · p. {p}")).unwrap_or_default();
        return format!("«{}» · {section}{location}\n\n{}\n\n(Citá este pasaje como [L{}].)", r["book_title"].as_str().unwrap_or(""), clip(passage, SECTION_CHARS), r["n"]);
    }
    // Legacy session: no passage fingerprint. Only use its original section
    // if it still has the same identity after a reimport.
    let Ok(book) = state.library.load(book_id) else {
        return "error: ese libro ya no está en la biblioteca".into();
    };
    if book.ocr.as_ref().is_some_and(|o| o.layout_version > 0) {
        return "error: la referencia es anterior al nuevo índice; volvé a buscarla con library_search".into();
    }
    let Some(sec) = book.sections.iter().find(|x| Some(x.id as u64) == r["section_id"].as_u64()) else {
        return "error: esa sección ya no existe".into();
    };
    if r["section"].as_str().is_some_and(|path| path != book.path(sec.id)) {
        return "error: el índice del libro cambió; volvé a buscar el pasaje con library_search".into();
    }
    let page_of = |l: &str| l.trim().strip_prefix("<!-- p:").and_then(|x| x.strip_suffix("-->")).map(|p| p.trim().to_string());
    let lines: Vec<&str> = sec.markdown.lines().collect();
    // AC-205: a long section (a scanned book with no headings is one section) is read from
    // the page the passage is on, not from its start: otherwise every passage reads page 1.
    let whole: usize = lines.iter().map(|l| l.len() + 1).sum();
    let wanted = r["page"].as_u64().map(|p| p.to_string());
    let from = match &wanted {
        Some(p) if whole > SECTION_CHARS => lines.iter().position(|l| page_of(l).as_deref() == Some(p.as_str())).unwrap_or(0),
        _ => 0,
    };
    let body = lines[from..]
        .iter()
        .map(|l| match page_of(l) {
            Some(p) => format!("(p. {p})"),
            None => l.to_string(),
        })
        .collect::<Vec<_>>()
        .join("\n");
    let note = if from > 0 { format!(" (desde la p. {}, donde está el fragmento)", wanted.unwrap_or_default()) } else { String::new() };
    format!("«{}» · {}{note}\n\n{}\n\n(Citá esta sección como [L{}].)", book.title, book.path(sec.id), clip(&body, SECTION_CHARS), r["n"])
}

/// H2: reads a pasted link (page or YouTube transcript) fully locally, with an
/// optional save into the library (linked to the active subject). Errors come
/// back as text for the teacher to explain; they never fail the turn.
async fn read_url(state: &AppState, s: &Session, args: &str) -> (String, serde_json::Value) {
    let a: serde_json::Value = serde_json::from_str(args).unwrap_or_default();
    let Some(url) = a["url"].as_str().map(str::trim).filter(|u| !u.is_empty()) else {
        return ("error: read_url necesita {\"url\": \"https://…\"}".into(), serde_json::json!({ "kind": "read_url" }));
    };
    let save = a["save_to_library"].as_bool().unwrap_or(false);
    let doc = match crate::web_ingest::fetch_url(url).await {
        Ok(d) => d,
        Err(e) => return (format!("error: no pude leer el enlace ({e}). Explicáselo al aprendiz en una frase y proponé otra forma (pegar el texto, subir el archivo)."), serde_json::json!({ "kind": "read_url", "url": url })),
    };
    let mut saved: Option<String> = None;
    if save {
        let exam_ids = s.exam.as_ref().map(|e| vec![e.exam_id.clone()]).unwrap_or_default();
        match state.library.import_with_meta(&doc.title, &crate::web_ingest::file_name(&doc), &doc.markdown, 0, vec![], None, Some(doc.url.clone()), Some(doc.source_kind.clone()), exam_ids) {
            Ok(b) => saved = Some(b.id),
            Err(e) => return (format!("Leí «{}» pero no pude guardarlo en la biblioteca ({e}).\n\n{}", doc.title, clip(&doc.markdown, 8000)), serde_json::json!({ "kind": "read_url", "title": doc.title, "url": doc.url, "source_kind": doc.source_kind, "warning": doc.warning })),
        }
    }
    let body = clip(&doc.markdown, 8000);
    let text = format!("«{}» · {}\n\n{body}", doc.title, doc.url);
    let meta = serde_json::json!({ "kind": "read_url", "title": doc.title, "url": doc.url, "source_kind": doc.source_kind, "saved_book_id": saved, "warning": doc.warning });
    (text, meta)
}

/// AC-169: writes finished research into the session, exactly once. From the
/// worker (`in_turn` false) only while no turn runs; a running turn calls it
/// itself at each step. The `running` lock is held so the two never interleave.
pub fn deliver_research(state: &AppState, session_id: &str, in_turn: bool) -> Result<bool> {
    let running = state.running.lock().unwrap();
    if !in_turn && running.contains_key(session_id) {
        return Ok(false);
    }
    state.research.deliver(session_id, |results| {
        let mut s = state.sessions.load(session_id)?;
        let any = crate::research::patch(&mut s, results);
        if any { state.sessions.save(&mut s)?; }
        Ok(any)
    })
}

/// AC-219..AC-221: what a folder tool answers the teacher, and the meta the screen shows.
async fn folder_tool(state: &AppState, call_id: &str, name: &str, raw: &str) -> (String, Option<serde_json::Value>) {
    use crate::folders;
    let args: serde_json::Value = serde_json::from_str(raw).unwrap_or_default();
    let s = |k: &str| args[k].as_str().unwrap_or("").to_string();
    let folder = match state.folders.find(&s("folder")) {
        Ok(f) => f,
        Err(e) => return (format!("error: {e}"), None),
    };
    let out = match name {
        "folder_overview" => folders::overview(&folder, &s("path")).map(|(t, m)| (t, Some(m))),
        "folder_read" => folders::read(&folder, &s("path"), args["offset"].as_u64().unwrap_or(0) as usize).map(|(t, m)| (t, Some(m))),
        "organize_folder" => folders::organize(state, &folder, &s("goal"), &s("path")).await.map(|(summary, ops)| plan_result(call_id, &folder, summary, ops)),
        "propose_changes" => serde_json::from_value::<Vec<folders::Op>>(args["ops"].clone())
            .map_err(|e| anyhow!("ops inválidos: {e}"))
            .and_then(|ops| folders::validate(&folder, ops))
            .map(|ops| plan_result(call_id, &folder, s("summary"), ops)),
        _ => Err(anyhow!("herramienta desconocida")),
    };
    match out {
        Ok(x) => x,
        Err(e) => (format!("error: {e}"), None),
    }
}

/// A plan shown as a card: the person applies it (or not) with a button.
fn plan_result(call_id: &str, folder: &crate::folders::Folder, summary: String, ops: Vec<crate::folders::Op>) -> (String, Option<serde_json::Value>) {
    let counts = crate::folders::counts(&ops);
    let text = format!("plan mostrado en «{}»: {counts}. La persona lo revisa y lo aplica con un botón (se puede deshacer); todavía NO está hecho: no digas que ya lo hiciste. Contale en una o dos frases qué vas a hacer y por qué.", folder.label);
    let plan_id: String = format!("{}{}", call_id.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>(), uuid::Uuid::new_v4().simple()).chars().take(48).collect();
    (text, Some(serde_json::json!({ "kind": "folder_plan", "plan_id": plan_id, "folder_id": folder.id, "folder": folder.label, "summary": summary, "counts": counts, "ops": ops, "status": "proposed" })))
}

fn plan_message<'a>(s: &'a mut Session, call_id: &str) -> Result<&'a mut serde_json::Value> {
    s.messages
        .iter_mut()
        .find(|m| m.role == "tool" && m.tool_call_id.as_deref() == Some(call_id))
        .and_then(|m| m.meta.as_mut())
        .filter(|v| v["kind"] == "folder_plan")
        .ok_or_else(|| anyhow!("no encuentro ese plan"))
}

/// AC-220: runs the plan of a card once and records what happened in its meta.
pub fn folder_plan_apply(state: &AppState, session_id: &str, call_id: &str) -> Result<Session> {
    let mut s = state.sessions.load(session_id)?;
    let meta = plan_message(&mut s, call_id)?;
    if meta["status"] != "proposed" {
        return Err(anyhow!("Este plan ya se aplicó."));
    }
    let folder = state.folders.get(meta["folder_id"].as_str().unwrap_or(""))?;
    let ops: Vec<crate::folders::Op> = serde_json::from_value(meta["ops"].clone())?;
    let j = crate::folders::apply(&state.data_dir, &folder, meta["plan_id"].as_str().unwrap_or(""), ops)?;
    meta["status"] = serde_json::json!(if j.error.is_some() { "failed" } else { "applied" });
    meta["done"] = serde_json::json!(j.steps.len());
    meta["error"] = serde_json::json!(j.error);
    meta["told"] = serde_json::json!(false);
    state.sessions.save(&mut s)?;
    Ok(s)
}

/// AC-220: undoes an applied (or half-applied) plan.
pub fn folder_plan_undo(state: &AppState, session_id: &str, call_id: &str) -> Result<Session> {
    let mut s = state.sessions.load(session_id)?;
    let meta = plan_message(&mut s, call_id)?;
    if !matches!(meta["status"].as_str(), Some("applied" | "failed")) {
        return Err(anyhow!("Este plan no está aplicado."));
    }
    let folder = state.folders.get(meta["folder_id"].as_str().unwrap_or(""))?;
    let report = crate::folders::undo(&state.data_dir, &folder, meta["plan_id"].as_str().unwrap_or(""))?;
    meta["status"] = serde_json::json!("undone");
    meta["kept"] = serde_json::json!(report.kept);
    meta["told"] = serde_json::json!(false);
    state.sessions.save(&mut s)?;
    Ok(s)
}

/// AC-220: what the person did with a plan since the teacher last spoke (a note in the state, once).
fn arrived_folder_changes(s: &mut Session) -> String {
    let mut out = String::new();
    for m in s.messages.iter_mut().filter(|m| m.role == "tool") {
        let Some(meta) = m.meta.as_mut().filter(|v| v["kind"] == "folder_plan" && v["told"] == false) else { continue };
        meta["told"] = serde_json::json!(true);
        let line = match meta["status"].as_str() {
            Some("applied") => format!("- Aplicó el plan en «{}»: {}.", meta["folder"].as_str().unwrap_or(""), meta["counts"].as_str().unwrap_or("")),
            Some("failed") => format!("- El plan en «{}» se cortó tras {} pasos: {}. Puede deshacerlo desde la tarjeta.", meta["folder"].as_str().unwrap_or(""), meta["done"], meta["error"].as_str().unwrap_or("")),
            Some("undone") => format!("- Deshizo el plan en «{}»: la carpeta quedó como estaba.", meta["folder"].as_str().unwrap_or("")),
            _ => continue,
        };
        out.push_str(&format!("{line}\n"));
    }
    if out.is_empty() {
        return out;
    }
    format!("\n## Cambios en carpetas\n{out}")
}

/// AC-169: research that arrived and the teacher has not seen yet (a note in the state, once).
fn arrived_research(s: &mut Session) -> String {
    let mut out = String::new();
    for m in s.messages.iter_mut().filter(|m| m.role == "tool") {
        let Some(meta) = m.meta.as_mut().filter(|v| v["kind"] == "research" && v["told"] == false) else { continue };
        meta["told"] = serde_json::json!(true);
        out.push_str(&format!("\n{}\n", m.content.as_deref().unwrap_or("")));
    }
    if out.is_empty() {
        return out;
    }
    format!("\n## Llegó una investigación\nLa pediste antes y terminó recién: usala si sirve (citá las fuentes como [1], [2]); si no ayuda, seguí.\n{out}")
}

pub async fn run_turn(state: &AppState, session_id: &str, ch: &Channel<AgentEvent>, cancel: watch::Sender<bool>) -> Result<()> {
    let result = crate::turn::scope(cancel.clone(), run_steps(state, session_id, ch, &cancel)).await;
    if result.as_ref().is_err_and(|e| e.is::<crate::turn::Cancelled>()) { Ok(()) } else { result.map(|_| ()) }
}

async fn run_steps(state: &AppState, session_id: &str, ch: &Channel<AgentEvent>, cancel: &watch::Sender<bool>) -> Result<&'static str> {
    let mut researched = 0;
    let mut last_failure = None;
    let mut uncertain_ui = std::collections::HashSet::new();
    for step in 0..MAX_STEPS {
        if *cancel.borrow() {
            return Ok("cancelled");
        }
        // AC-169: research that finished while this turn ran goes in before reading the session.
        deliver_research(state, session_id, true)?;
        let mut s = state.sessions.load(session_id)?;
        if s.pending_question.is_some() {
            return Ok("awaiting_learner");
        }
        // Rebuilt every step: a tool call may have changed the phase.
        let mut ep = crate::turn::wait(endpoint(state, &s)).await?;
        ep.usage.step = Some(step as u32);
        let mut defs = tools::definitions_for(s.phase);
        // AC-219: the folder tools exist only once a folder is shared (nothing to pay otherwise).
        // Fail closed on unreadable permissions without blocking unrelated lessons.
        let shared = state.folders.all().unwrap_or_default();
        if s.phase == Phase::Chat && !shared.is_empty() {
            defs.as_array_mut().unwrap().extend(crate::folders::definitions());
        }
        // AC-20: while measuring and planning, show what the graph already holds.
        let view = if matches!(s.phase, Phase::Probe | Phase::Plan) { state.graph.view() } else { Default::default() };
        // Audit M7: the query is the goal plus what the plan names (more words to match).
        let query = std::iter::once(s.goal.as_str()).chain(s.plan.iter().map(|n| n.title.as_str())).collect::<Vec<_>>().join(" ");
        let known: Vec<&str> = crate::graph::relevant(&view, &query, 12).iter().map(|n| n.text.as_str()).collect();
        // Audit M1–M4: stable system prompt; compacted, windowed history; state last.
        let system = state.prompts.phase_prompt(&s)?;
        let mut block = crate::prompts::state_block(&s, &known);
        block.push_str(&exam_failures(state, &s));
        // AC-216: a class of a route knows where it stands and what came before.
        block.push_str(&crate::route::state_section(state, &s));
        if s.phase == Phase::Chat {
            block.push_str(&crate::folders::state_section(&shared));
        }
        block.push_str(&arrived_folder_changes(&mut s));
        let books = state.library.list();
        if !books.is_empty() {
            // The subject's own sources first, marked so the teacher cites them before anything else.
            let eid = s.exam.as_ref().map(|e| e.exam_id.as_str());
            let linked = |b: &crate::library::BookSummary| eid.is_some_and(|e| b.exam_ids.iter().any(|x| x == e));
            let mut first: Vec<&crate::library::BookSummary> = books.iter().filter(|b| linked(b)).collect();
            let mut rest: Vec<&crate::library::BookSummary> = books.iter().filter(|b| !linked(b)).collect();
            first.sort_by(|a, b| a.title.cmp(&b.title));
            rest.sort_by(|a, b| a.title.cmp(&b.title));
            let shown: Vec<String> = first.iter().chain(&rest).take(8).map(|b| if linked(b) { format!("- «{}» (fuente de esta materia)", b.title) } else { format!("- «{}»", b.title) }).collect();
            let more = if books.len() > 8 { format!("\n- …y {} más", books.len() - 8) } else { String::new() };
            block.push_str(&format!("\n## Biblioteca del aprendiz\n{}{more}\nBuscá ahí con `library_search` antes que en la web, y citá con [L…].\n", shown.join("\n")));
        }
        // AC-75: in every phase; the learner chose these in Ajustes → Accesibilidad.
        let prefs = state.settings.load();
        block.push_str(&prefs.accessibility.teacher_section());
        // AC-92: how the person asked to be addressed, and what they study.
        block.push_str(&prefs.identity.teacher_section());
        // AC-123: what is on screen right now (pomodoro, theme, reminders…), as the app last told us.
        let ui = state.ui_snapshot();
        if !ui.is_empty() {
            block.push_str(&format!("\n## La app ahora\n{ui}\n"));
        }
        // AC-102: today's date, the term, the classes and what is coming. Free when nothing is loaded
        // (outside the chat, where the "tell me your schedule" hint would only be noise).
        let acad = state.academic.data();
        if s.phase == Phase::Chat || !acad.terms.is_empty() {
            block.push_str(&crate::academic::state_section(&acad, chrono::Local::now().date_naive()));
        }
        // AC-157: the career (malla): progress, average and what can be taken next.
        if let Some(c) = state.career.get() {
            block.push_str(&crate::career::state_section(&crate::career::view(&c, &crate::career::cursada_keys(&acad))));
        }
        // AC-111: one student model (confusions, practice, mocks, cards, memories, dates) in every phase.
        let model = crate::student::model(state, chrono::Local::now().date_naive());
        block.push_str(&crate::student::state_section(&model, &s));
        // AC-112: in a chat, the plan for today, to offer it when the person brings no topic.
        if s.phase == Phase::Chat {
            block.push_str(&crate::student::today_section(&crate::student::today(&model)));
        }
        // AC-109: the latest remembered sessions, to pick up a thread.
        if crate::memory::wants_history(&s) {
            block.push_str(&crate::memory::state_section(&state.sessions.all(), &s));
        }
        block.push_str(&arrived_research(&mut s));
        if let Some(note) = crate::context::steps_note(step, MAX_STEPS) {
            block.push_str(&note);
        }
        let history = crate::context::compact(&s.messages);
        let mut state_msg = crate::context::state_message(&block);
        let room = |msg: &Msg| crate::context::history_room(ep.context_tokens, &system, &defs, msg);
        let (mut wire, dropped) = crate::context::window(&history, ep.context_tokens, room(&state_msg))?;
        if dropped > 0 && dropped + 1 >= s.summarized_upto.max(1) + crate::context::SUMMARY_EVERY {
            refresh_summary(state, &mut s, dropped + 1).await;
        }
        if dropped > 0 && !s.summary.is_empty() {
            block.push_str(&format!("\n## Lo que pasó antes en esta sesión\n{}\n", s.summary));
            let with_summary = crate::context::state_message(&block);
            let remaining = room(&with_summary);
            if crate::context::estimate_tokens(&wire) <= remaining {
                state_msg = with_summary;
            } else if let Ok((smaller, _)) = crate::context::window(&history, ep.context_tokens, remaining) {
                wire = smaller;
                state_msg = with_summary;
            }
            // If even the pinned input won't fit alongside the optional summary,
            // use the already-budgeted request without it.
        }
        wire.push(state_msg);

        let _ = ch.send(AgentEvent::Activity { label: if step == 0 { "Pensando…".into() } else { "Pensando el siguiente paso…".into() } });
        let completion = llm::stream_chat(
            &ep,
            &system,
            &wire,
            &defs,
            None,
            |t| {
                crate::turn::text_received();
                let _ = ch.send(AgentEvent::Text { delta: t.to_string() });
            },
            || *cancel.borrow(),
        )
        .await?;

        let had_calls = !completion.tool_calls.is_empty();
        if completion.text.is_empty() && !had_calls {
            // Audit M4: a silent first step leaves the learner with no signal.
            return Err(anyhow!("El modelo no respondió nada. Probá de nuevo o cambiá de modelo en Ajustes."));
        }
        s.messages.push(Msg {
            role: "assistant".into(),
            content: (!completion.text.is_empty()).then(|| completion.text.clone()),
            tool_calls: had_calls.then(|| completion.tool_calls.clone()),
            tool_call_id: None,
            meta: None,
        });

        if *cancel.borrow() && had_calls {
            // Interrupted mid-stream: don't execute half-received calls.
            s.messages.last_mut().unwrap().tool_calls = None;
            state.sessions.save(&mut s)?;
            let _ = ch.send(AgentEvent::Session { session: Box::new(s) });
            return Ok("cancelled");
        }

        let mut asked = false;
        // Models sometimes send the very same call twice in one message: the second is skipped
        // (two identical plans or searches would only cost time and show twice).
        let mut seen_calls = std::collections::HashSet::new();
        let results_start = s.messages.len();
        for call in &completion.tool_calls {
            if *cancel.borrow() {
                s.messages.push(Msg::tool(&call.id, "ignorada: turno detenido.", None));
                continue;
            }
            let args: serde_json::Value = serde_json::from_str(&call.function.arguments).unwrap_or(serde_json::Value::Null);
            if !seen_calls.insert((call.function.name.clone(), args.to_string())) {
                s.messages.push(Msg::tool(&call.id, "ignorada: es la misma llamada que la anterior de este mensaje.", None));
                continue;
            }
            // Once a question is waiting, the rest of the batch would act before the answer.
            if asked {
                s.messages.push(Msg::tool(&call.id, "ignorada: ya hiciste una pregunta en este paso; esperá la respuesta del aprendiz antes de seguir.", None));
                continue;
            }
            let _ = ch.send(AgentEvent::Activity { label: activity_label(&call.function.name).into() });
            // Research needs IO (web + a model), so it runs here, not in tools::apply.
            if call.function.name == crate::research::TOOL {
                if researched >= MAX_RESEARCH_PER_TURN {
                    s.messages.push(Msg::tool(&call.id, format!("ignorada: ya investigaste {MAX_RESEARCH_PER_TURN} veces en este turno; seguí con lo que tenés."), None));
                    continue;
                }
                researched += 1;
                let q: serde_json::Value = serde_json::from_str(&call.function.arguments).unwrap_or_default();
                let Some(question) = q["question"].as_str().filter(|x| !x.trim().is_empty()) else {
                    s.messages.push(Msg::tool(&call.id, "error: research necesita {\"question\": \"…\"}", None));
                    continue;
                };
                // AC-169: without a search key it fails now; otherwise it runs in the background.
                let queries: Vec<String> = q["queries"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
                if !state.settings.keys().get(crate::settings::SEARCH_KEY).is_some_and(|k| !k.is_empty()) {
                    let result = crate::research::run(state, question, &queries).await;
                    s.messages.push(Msg::tool(&call.id, result.for_teacher(), Some(result.meta())));
                    continue;
                }
                let job = crate::research::Job { session_id: s.id.clone(), call_id: call.id.clone(), question: question.trim().into(), queries };
                match state.research.enqueue(job) {
                    Ok(()) => s.messages.push(Msg::tool(&call.id, crate::research::pending_text(question.trim()), Some(crate::research::pending_meta(question.trim())))),
                    Err(why) => s.messages.push(Msg::tool(&call.id, format!("ignorada: {why}."), None)),
                }
                continue;
            }
            // AC-219/AC-220: working folders (IO, so here and not in tools::apply).
            if crate::folders::TOOLS.contains(&call.function.name.as_str()) {
                let (r, meta) = folder_tool(state, &call.id, &call.function.name, &call.function.arguments).await;
                s.messages.push(Msg::tool(&call.id, r, meta));
                continue;
            }
            // AC-215: the route is researched and planned by the app, awaited here.
            if call.function.name == crate::route::TOOL {
                match crate::route::parse_args(&call.function.arguments) {
                    Err(e) => s.messages.push(Msg::tool(&call.id, format!("error: {e}"), None)),
                    Ok(a) => match crate::turn::wait(crate::route::propose(state, &a)).await {
                        Ok(p) => s.messages.push(Msg::tool(&call.id, crate::route::for_teacher(&p), Some(serde_json::json!({ "kind": "route_proposal", "proposal": p })))),
                        Err(e) => s.messages.push(Msg::tool(&call.id, format!("error: no pude armar la ruta ({e}). Decíselo en una frase y ofrecé intentarlo de nuevo."), None)),
                    },
                }
                continue;
            }
            if call.function.name == "library_search" {
                let (r, meta) = library_search(state, &s, &call.function.arguments);
                s.messages.push(Msg::tool(&call.id, r, Some(meta)));
                continue;
            }
            if call.function.name == "library_read" {
                let r = library_read(state, &s, &call.function.arguments);
                s.messages.push(Msg::tool(&call.id, r, None));
                continue;
            }
            // H2: reading a link is IO (HTTP), so it lives here, not in tools::apply.
            if call.function.name == "read_url" {
                let (r, meta) = read_url(state, &s, &call.function.arguments).await;
                s.messages.push(Msg::tool(&call.id, r, Some(meta)));
                continue;
            }
            if call.function.name == "recall" {
                let r = recall(state, &s, &call.function.arguments);
                s.messages.push(Msg::tool(&call.id, r, None));
                continue;
            }
            if call.function.name == "make_cards" {
                let r = make_cards(state, &s, &call.function.arguments);
                s.messages.push(Msg::tool(&call.id, r, None));
                continue;
            }
            if call.function.name == "app_status" {
                let r = app_status(state);
                s.messages.push(Msg::tool(&call.id, r, None));
                continue;
            }
            match tools::apply(&mut s, call) {
                Outcome::Result(mut r) => {
                    // AC-122: a validated control is run by the screen, once, as it happens.
                    if call.function.name == "ui_command" && !r.starts_with("error:") {
                        if let Ok((command, _)) = tools::check_ui_command(&call.function.arguments) {
                            let key = command.to_string();
                            if !uncertain_ui.contains(&key) {
                                let receipt = uuid::Uuid::new_v4().to_string();
                                let (tx, rx) = tokio::sync::oneshot::channel();
                                state.ui_receipts.lock().unwrap().insert(receipt.clone(), tx);
                                let sent = ch.send(AgentEvent::Ui { command, receipt: receipt.clone() }).is_ok();
                                if !sent {
                                    r = "error: no se pudo enviar la acción a la pantalla.".into();
                                } else {
                                    let ack = crate::turn::wait(async {
                                        Ok(tokio::time::timeout(std::time::Duration::from_secs(5), rx).await??)
                                    }).await;
                                    match ack {
                                        Ok(true) => {}
                                        Ok(false) => r = "error: la pantalla no pudo aplicar la acción.".into(),
                                        Err(_) => {
                                            uncertain_ui.insert(key);
                                            r = "error: acción enviada sin confirmación; no afirmes que se aplicó ni la repitas.".into();
                                        }
                                    }
                                }
                                state.ui_receipts.lock().unwrap().remove(&receipt);
                            } else {
                                r = "ignorada: la acción ya se envió en este turno; usá el resultado anterior.".into();
                            }
                        }
                    }
                    s.messages.push(Msg::tool(&call.id, r, None));
                }
                // Its tool result is the learner's answer (tools::add_learner_input).
                Outcome::AwaitLearner => asked = true,
            }
        }
        state.sessions.save(&mut s)?;
        let waiting = s.pending_question.is_some();
        // Only identical, entirely failed batches count. Any successful tool or
        // changed arguments/error gives the model another opportunity to repair.
        let failed = !asked && had_calls && s.messages[results_start..].iter().all(|m| m.content.as_deref().is_some_and(|r| r.starts_with("error:")));
        let signature = failed.then(|| completion.tool_calls.iter().zip(&s.messages[results_start..])
            .map(|(c, m)| (c.function.name.clone(), c.function.arguments.clone(), m.content.clone())).collect::<Vec<_>>());
        let stalled = signature.is_some() && signature == last_failure;
        last_failure = signature;
        let _ = ch.send(AgentEvent::Session { session: Box::new(s) });
        if stalled { return Err(anyhow!("La misma acción falló dos veces sin cambios. Frené para no seguir gastando pedidos.")); }
        if !had_calls || waiting {
            return Ok(if waiting { "awaiting_learner" } else { "completed" });
        }
    }
    Err(anyhow!("El agente alcanzó el límite de {MAX_STEPS} pasos en este turno. Escribí algo para continuar."))
}

#[cfg(test)]
#[path = "agent_tests.rs"]
mod tests;
