//! H2: local web ingest — one page, a bounded docs crawl, or a YouTube
//! transcript, turned into clean Markdown for the library and the teacher.
//!
//! SSRF guard: only public http(s) URLs ever leave the app; redirects are
//! followed by hand so every hop is revalidated. Tests opt in to private
//! hosts through the `allow_private` flag of `fetch_with_policy`/`crawl_impl`.

use anyhow::{anyhow, bail, Context, Result};
use futures_util::StreamExt;
use regex::Regex;
use serde::Serialize;
use std::collections::HashSet;
use std::net::IpAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use url::Url;

const TIMEOUT: Duration = Duration::from_secs(15);
const MAX_BODY: usize = 5 * 1024 * 1024;
const MAX_HOPS: usize = 5;
const UA: &str = "EurekaStudyBot/1.0";
pub const MAX_CRAWL_PAGES: usize = 50;
const CRAWL_CONCURRENCY: usize = 4;
const MAX_CRAWL_DELAY: Duration = Duration::from_secs(5);
const SPA_WARN: &str = "Esta página carga su contenido con JavaScript (SPA); el texto extraído puede estar incompleto.";
const SPA_MARKERS: &[&str] = &["id=\"root\"", "id='root'", "id=\"app\"", "id='app'", "id=\"__next\"", "id='__next'", "window.__NUXT__"];
const SKIP_EXT: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "svg", "ico", "css", "js", "mjs", "map", "zip", "tar", "gz", "rar", "7z", "pdf", "mp4", "webm", "mov", "mp3", "wav", "ogg", "woff", "woff2", "ttf", "eot", "xml", "json", "epub", "docx", "xlsx", "pptx", "exe", "dmg", "iso",
];

#[derive(Debug, Clone, Serialize)]
pub struct PageDoc {
    pub title: String,
    pub url: String,
    pub markdown: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
    pub source_kind: String,
}

#[derive(Debug, Clone)]
pub struct SiteDoc {
    pub title: String,
    pub url: String,
    pub markdown: String,
    pub warning: Option<String>,
    pub pages_crawled: usize,
}

/// A file name for a doc that came from the web (for its library card).
pub fn file_name(doc: &PageDoc) -> String {
    Url::parse(&doc.url)
        .ok()
        .and_then(|u| u.path_segments()?.filter(|s| !s.is_empty()).last().map(|s| s.to_string()))
        .unwrap_or_else(|| if doc.source_kind == "youtube" { "video.txt".into() } else { "pagina.html".into() })
}

fn client() -> Result<reqwest::Client> {
    reqwest::Client::builder().user_agent(UA).timeout(TIMEOUT).redirect(reqwest::redirect::Policy::none()).build().context("No se pudo armar el cliente HTTP.")
}

// ── SSRF guard ──

fn is_public_ip(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            !(v4.is_loopback()            // 127/8
                || v4.is_private()        // 10/8, 172.16/12, 192.168/16
                || v4.is_link_local()     // 169.254/16 (cloud metadata too)
                || v4.is_unspecified()    // 0.0.0.0
                || v4.is_broadcast()      // 255.255.255.255
                || v4.is_multicast()      // 224/4
                || (o[0] == 100 && (o[1] & 0xC0) == 64) // 100.64/10 CGNAT
                || o[0] == 0
                || o[0] >= 240) // 240/4 reserved
        }
        IpAddr::V6(v6) => {
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return is_public_ip(&IpAddr::V4(mapped));
            }
            let seg = v6.segments();
            !(v6.is_loopback()                    // ::1
                || v6.is_unspecified()            // ::
                || v6.is_multicast()              // ff00::/8
                || (seg[0] & 0xfe00) == 0xfc00    // fc00::/7 unique local
                || (seg[0] & 0xffc0) == 0xfe80)   // fe80::/10 link-local
        }
    }
}

async fn validate_public_url(raw: &str, allow_private: bool) -> Result<Url> {
    let url = Url::parse(raw.trim()).map_err(|_| anyhow!("URL inválida: «{raw}»."))?;
    match url.scheme() {
        "http" | "https" => {}
        s => bail!("Solo se pueden leer páginas http/https, no «{s}:»."),
    }
    let host = url.host_str().ok_or_else(|| anyhow!("La URL no tiene host."))?;
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    if host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") || host.ends_with(".internal") {
        bail!("Esa dirección es de tu red local, no una página web.");
    }
    let port = url.port_or_known_default().unwrap_or(443);
    let addrs: Vec<_> = tokio::net::lookup_host((host.as_str(), port)).await.map_err(|e| anyhow!("No se pudo resolver «{host}» ({e})."))?.collect();
    if addrs.is_empty() {
        bail!("No se pudo resolver «{host}».");
    }
    if !allow_private {
        for a in &addrs {
            if !is_public_ip(&a.ip()) {
                bail!("«{host}» no es una dirección pública ({}): no puedo leerla.", a.ip());
            }
        }
    }
    Ok(url)
}

/// GET with manual redirects (every hop revalidated). `allow_private` is only
/// for unit tests against a local server; production paths always pass false.
async fn fetch_with_policy(client: &reqwest::Client, raw: &str, allow_private: bool) -> Result<(Url, String, String)> {
    let mut url = validate_public_url(raw, allow_private).await?;
    for hop in 0..=MAX_HOPS {
        let resp = client.get(url.clone()).send().await.map_err(|e| anyhow!("No se pudo leer la página ({e})."))?;
        if resp.status().is_redirection() {
            if hop == MAX_HOPS {
                bail!("Demasiados redirects.");
            }
            let loc = resp.headers().get(reqwest::header::LOCATION).and_then(|v| v.to_str().ok()).ok_or_else(|| anyhow!("Redirect sin destino."))?;
            let next = url.join(loc).map_err(|_| anyhow!("Redirect inválido: «{loc}»."))?;
            url = validate_public_url(next.as_str(), allow_private).await?;
            continue;
        }
        if !resp.status().is_success() {
            bail!("La página respondió {}.", resp.status().as_u16());
        }
        let mime = resp.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").split(';').next().unwrap_or("").trim().to_ascii_lowercase();
        let mut body = Vec::new();
        let mut stream = resp.bytes_stream();
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| anyhow!("La lectura se cortó ({e})."))?;
            if body.len() + chunk.len() > MAX_BODY {
                bail!("La página es demasiado grande (más de 5 MB).");
            }
            body.extend_from_slice(&chunk);
        }
        return Ok((url, String::from_utf8_lossy(&body).into_owned(), mime));
    }
    unreachable!("the loop either redirects, returns or bails")
}

async fn fetch(raw: &str) -> Result<(Url, String, String)> {
    fetch_with_policy(&client()?, raw, false).await
}

// ── HTML → Markdown ──

struct Parsed {
    doc: PageDoc,
    links: Vec<Url>,
}

const NOISE: &str = "script, style, noscript, svg, template, iframe, nav, footer, aside, form, button, [role=\"navigation\"], [role=\"banner\"], [role=\"contentinfo\"], [aria-hidden=\"true\"]";

fn tex_annotation(n: &dom_query::NodeRef) -> Option<String> {
    let is_math = matches!(n.node_name().as_deref(), Some("math" | "semantics")) || n.has_class("katex-mathml");
    if !is_math {
        return None;
    }
    n.descendants()
        .into_iter()
        .find(|d| d.node_name().as_deref() == Some("annotation") && d.attr("encoding").is_some_and(|e| e.contains("x-tex")))
        .map(|d| d.text().trim().to_string())
        .filter(|t| !t.is_empty())
}

fn collapse(md: &str) -> String {
    let blank = Regex::new("\n{3,}").unwrap();
    let lines: Vec<String> = md.lines().map(|l| l.trim_end().to_string()).collect();
    blank.replace_all(&lines.join("\n"), "\n\n").trim().to_string()
}

fn push_block(out: &mut String, text: &str) {
    let text = text.trim();
    if text.is_empty() {
        return;
    }
    if !out.is_empty() {
        out.push_str("\n\n");
    }
    out.push_str(text);
}

fn children_inline(n: &dom_query::NodeRef, base: &Url) -> String {
    let mut s = String::new();
    for c in n.children() {
        inline_into(&c, base, &mut s);
    }
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn inline_into(n: &dom_query::NodeRef, base: &Url, out: &mut String) {
    if n.is_text() {
        out.push_str(&n.text());
        out.push(' ');
        return;
    }
    if !n.is_element() {
        return;
    }
    let name = n.node_name().map(|s| s.to_string()).unwrap_or_default();
    if let Some(tex) = tex_annotation(n) {
        out.push_str(&format!(" ${tex}$ "));
        return;
    }
    match name.as_str() {
        "br" => out.push(' '),
        "strong" | "b" => out.push_str(&format!("**{}**", children_inline(n, base))),
        "em" | "i" => out.push_str(&format!("*{}*", children_inline(n, base))),
        "code" | "kbd" | "samp" | "var" => out.push_str(&format!("`{}`", n.text().trim())),
        "a" => {
            let text = children_inline(n, base);
            let href = n.attr("href").map(|h| h.to_string()).unwrap_or_default();
            let link = (!href.starts_with('#') && !href.to_ascii_lowercase().starts_with("javascript:"))
                .then(|| base.join(&href).ok())
                .flatten()
                .filter(|u| matches!(u.scheme(), "http" | "https"));
            match link {
                Some(u) => out.push_str(&format!(" [{}]({}) ", if text.is_empty() { u.as_str() } else { text.as_str() }, u.as_str())),
                None => out.push_str(&text),
            }
        }
        "img" => {
            if let Some(alt) = n.attr("alt").map(|a| a.trim().to_string()).filter(|a| !a.is_empty()) {
                out.push_str(&alt);
                out.push(' ');
            }
        }
        "script" | "style" | "noscript" | "template" | "svg" | "iframe" => {}
        _ => {
            for c in n.children() {
                inline_into(&c, base, out);
            }
        }
    }
}

fn table_md(n: &dom_query::NodeRef, base: &Url, out: &mut String) {
    let mut rows: Vec<(bool, Vec<String>)> = Vec::new();
    for tr in n.descendants().into_iter().filter(|d| d.node_name().as_deref() == Some("tr")) {
        let cells: Vec<dom_query::NodeRef> = tr.element_children().into_iter().filter(|c| matches!(c.node_name().as_deref(), Some("th" | "td"))).collect();
        if cells.is_empty() {
            continue;
        }
        let header = cells.iter().any(|c| c.node_name().as_deref() == Some("th"));
        rows.push((header, cells.iter().map(|c| children_inline(c, base).replace('|', "\\|")).collect()));
    }
    if rows.is_empty() {
        return;
    }
    let width = rows.iter().map(|(_, r)| r.len()).max().unwrap_or(0);
    let row_line = |r: &Vec<String>| format!("| {} |", (0..width).map(|i| r.get(i).cloned().unwrap_or_default()).collect::<Vec<_>>().join(" | "));
    let mut md = row_line(&rows[0].1);
    md.push('\n');
    md.push_str(&format!("|{}|", vec![" --- "].repeat(width).join("|")));
    // GFM needs a header row: the first row plays that role either way.
    for (_, r) in &rows[1..] {
        md.push('\n');
        md.push_str(&row_line(r));
    }
    push_block(out, &md);
}

fn block(n: &dom_query::NodeRef, base: &Url, out: &mut String) {
    if n.is_text() {
        let t = n.text().trim().to_string();
        push_block(out, &t);
        return;
    }
    if !n.is_element() {
        return;
    }
    let name = n.node_name().map(|s| s.to_string()).unwrap_or_default();
    if let Some(tex) = tex_annotation(n) {
        push_block(out, &format!("$${tex}$$"));
        return;
    }
    match name.as_str() {
        "h1" | "h2" => push_block(out, &format!("{} {}", "#".repeat(name[1..].parse::<usize>().unwrap_or(1).min(2)), children_inline(n, base))),
        "h3" | "h4" | "h5" | "h6" => push_block(out, &format!("### {}", children_inline(n, base))),
        "p" => push_block(out, &children_inline(n, base)),
        "pre" => {
            let code = n.element_children().into_iter().find(|c| c.node_name().as_deref() == Some("code"));
            let class = code.as_ref().and_then(|c| c.attr("class")).or_else(|| n.attr("class")).unwrap_or_default().to_string();
            let lang = Regex::new(r"(?:language|lang)-([A-Za-z0-9_+-]+)").unwrap().captures(&class).map(|c| c[1].to_string()).unwrap_or_default();
            let text = code.as_ref().map(|c| c.text()).unwrap_or_else(|| n.text());
            push_block(out, &format!("```{}\n{}\n```", lang, text.trim_matches('\n')));
        }
        "blockquote" => {
            let mut inner = String::new();
            for c in n.children() {
                block(&c, base, &mut inner);
            }
            if inner.trim().is_empty() {
                inner = children_inline(n, base);
            }
            push_block(out, &inner.lines().map(|l| if l.trim().is_empty() { ">".to_string() } else { format!("> {l}") }).collect::<Vec<_>>().join("\n"));
        }
        "ul" | "ol" => {
            let mut items = String::new();
            let mut i = 0usize;
            for li in n.element_children().into_iter().filter(|c| c.node_name().as_deref() == Some("li")) {
                i += 1;
                let marker = if name == "ol" { format!("{i}. ") } else { "- ".to_string() };
                // Nested lists keep their items as separate lines, indented.
                let nested: Vec<String> = li
                    .element_children()
                    .into_iter()
                    .filter(|c| matches!(c.node_name().as_deref(), Some("ul" | "ol")))
                    .map(|sub| {
                        sub.element_children()
                            .into_iter()
                            .filter(|c| c.node_name().as_deref() == Some("li"))
                            .map(|x| format!("  - {}", children_inline(&x, base)))
                            .collect::<Vec<_>>()
                            .join("\n")
                    })
                    .collect();
                let text = li
                    .children()
                    .into_iter()
                    .filter(|c| !(c.is_element() && matches!(c.node_name().as_deref(), Some("ul" | "ol"))))
                    .fold(String::new(), |mut s, c| {
                        inline_into(&c, base, &mut s);
                        s
                    })
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ");
                items.push_str(&marker);
                items.push_str(&text);
                for sub in nested {
                    items.push('\n');
                    items.push_str(&sub);
                }
                items.push('\n');
            }
            push_block(out, items.trim_end());
        }
        "table" => table_md(n, base, out),
        "hr" => push_block(out, "---"),
        "dl" | "figure" | "figcaption" | "details" | "summary" | "div" | "section" | "article" | "main" | "header" | "html" | "body" | "center" => {
            for c in n.children() {
                block(&c, base, out);
            }
        }
        "script" | "style" | "noscript" | "template" | "svg" | "iframe" | "head" | "title" | "meta" | "link" => {}
        _ => push_block(out, &children_inline(n, base)),
    }
}

fn parse_page(html: &str, base: &Url) -> Parsed {
    let doc = dom_query::Document::from(html);
    let title = doc.select("title").text().trim().to_string();
    for n in doc.select(NOISE).nodes() {
        n.remove_from_parent();
    }
    for n in doc.select("[class*=cookie], [id*=cookie], [class*=consent], [id*=consent], [class*=gdpr], [id*=gdpr]").nodes() {
        let name = n.node_name().map(|s| s.to_string()).unwrap_or_default();
        if !matches!(name.as_str(), "main" | "article" | "body" | "html") && n.text().len() < 2000 {
            n.remove_from_parent();
        }
    }
    let root = ["main", "article", "[role=\"main\"]", "body"].iter().map(|s| doc.select(s)).find(|s| !s.nodes().is_empty()).and_then(|s| s.nodes().first().cloned());
    let mut out = String::new();
    let mut links: Vec<Url> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    if let Some(root) = &root {
        for c in root.children() {
            block(&c, base, &mut out);
        }
        for a in root.descendants().into_iter().filter(|d| d.node_name().as_deref() == Some("a")) {
            if let Some(href) = a.attr("href") {
                if let Ok(mut u) = base.join(&href) {
                    if !matches!(u.scheme(), "http" | "https") {
                        continue;
                    }
                    u.set_fragment(None);
                    if seen.insert(u.as_str().to_string()) {
                        links.push(u);
                    }
                }
            }
        }
    }
    let markdown = collapse(&out);
    let title = if !title.is_empty() { title } else {
        let h1 = doc.select("h1").text().trim().to_string();
        if !h1.is_empty() {
            h1
        } else {
            base.path_segments().and_then(|mut s| s.next_back()).filter(|s| !s.is_empty()).map(|s| s.to_string()).unwrap_or_else(|| base.host_str().unwrap_or("página").to_string())
        }
    };
    let chars = markdown.chars().filter(|c| !c.is_whitespace()).count();
    let warning = if chars < 150 && SPA_MARKERS.iter().any(|m| html.contains(m)) { Some(SPA_WARN.to_string()) } else { None };
    Parsed { doc: PageDoc { title, url: base.as_str().to_string(), markdown, warning, source_kind: "url".into() }, links }
}

/// Public one-page conversion (tests and small callers; crawl uses `parse_page`).
#[allow(dead_code)]
pub fn html_to_markdown(html: &str, base_url: &Url) -> PageDoc {
    parse_page(html, base_url).doc
}

/// One URL → a clean Markdown document.
pub async fn fetch_page(raw: &str) -> Result<PageDoc> {
    let (url, body, mime) = fetch(raw).await?;
    if matches!(mime.as_str(), "text/plain" | "text/markdown" | "text/x-markdown") || url.path().ends_with(".md") || url.path().ends_with(".txt") {
        let title = body
            .lines()
            .map(|l| l.trim().trim_start_matches('#').trim().to_string())
            .find(|t| !t.is_empty())
            .unwrap_or_else(|| file_name_of(&url));
        return Ok(PageDoc { title, url: url.to_string(), markdown: collapse(&body), warning: None, source_kind: "url".into() });
    }
    Ok(parse_page(&body, &url).doc)
}

fn file_name_of(u: &Url) -> String {
    u.path_segments().and_then(|mut s| s.next_back()).filter(|s| !s.is_empty()).map(|s| s.to_string()).unwrap_or_else(|| u.host_str().unwrap_or("página").to_string())
}

/// Routes a pasted link: YouTube transcript or plain page.
pub async fn fetch_url(raw: &str) -> Result<PageDoc> {
    if youtube_video_id(raw).is_some() {
        return fetch_youtube_transcript(raw).await;
    }
    fetch_page(raw).await
}

// ── Bounded documentation crawl ──

fn host_key(u: &Url) -> String {
    u.host_str().unwrap_or("").to_ascii_lowercase().trim_start_matches("www.").to_string()
}

fn scope_prefix(seed: &Url) -> String {
    let p = seed.path();
    if p.ends_with('/') {
        return p.to_string();
    }
    let last = p.rsplit('/').next().unwrap_or("");
    if last.contains('.') {
        p.rsplit_once('/').map(|(d, _)| format!("{d}/")).unwrap_or_else(|| "/".into())
    } else {
        format!("{p}/")
    }
}

fn in_scope(seed: &Url, candidate: &Url) -> bool {
    if host_key(seed) != host_key(candidate) {
        return false;
    }
    if !candidate.path().starts_with(&scope_prefix(seed)) {
        return false;
    }
    let last = candidate.path().rsplit('/').next().unwrap_or("");
    match last.rsplit_once('.') {
        Some((_, ext)) => !SKIP_EXT.contains(&ext.to_ascii_lowercase().as_str()),
        None => true,
    }
}

#[derive(Default)]
struct Robots {
    disallow: Vec<String>,
    delay: Duration,
}

async fn fetch_robots(client: &reqwest::Client, seed: &Url) -> Robots {
    let Some(host) = seed.host_str() else { return Robots::default() };
    let url = format!("{}://{}{}/robots.txt", seed.scheme(), host, seed.port().map(|p| format!(":{p}")).unwrap_or_default());
    let Ok(resp) = client.get(&url).send().await else { return Robots::default() };
    if !resp.status().is_success() {
        return Robots::default();
    }
    let text = resp.text().await.unwrap_or_default();
    parse_robots_text(&text)
}

fn parse_robots_text(text: &str) -> Robots {
    // Groups: «User-agent: x» opens one; the next User-agent after directives
    // starts a new group. Prefer our bot's group, else the wildcard.
    let mut groups: Vec<(Vec<String>, Vec<String>, Option<f32>)> = Vec::new();
    let mut agents: Vec<String> = Vec::new();
    let mut disallow: Vec<String> = Vec::new();
    let mut delay: Option<f32> = None;
    let mut seen_rule = false;
    for line in text.lines() {
        let line = line.split('#').next().unwrap_or("").trim();
        let Some((k, v)) = line.split_once(':') else { continue };
        let (k, v) = (k.trim().to_ascii_lowercase(), v.trim());
        match k.as_str() {
            "user-agent" => {
                if seen_rule && !agents.is_empty() {
                    groups.push((std::mem::take(&mut agents), std::mem::take(&mut disallow), delay.take()));
                }
                seen_rule = false;
                agents.push(v.to_ascii_lowercase());
            }
            "disallow" => {
                if !v.is_empty() {
                    disallow.push(v.to_string());
                }
                seen_rule = true;
            }
            "crawl-delay" => {
                delay = v.parse::<f32>().ok();
                seen_rule = true;
            }
            _ => {
                if !agents.is_empty() {
                    seen_rule = true;
                }
            }
        }
    }
    if !agents.is_empty() {
        groups.push((agents, disallow, delay));
    }
    let pick = groups
        .iter()
        .find(|(agents, _, _)| agents.iter().any(|a| a == &UA.to_ascii_lowercase() || UA.to_ascii_lowercase().starts_with(a)))
        .or_else(|| groups.iter().find(|(agents, _, _)| agents.iter().any(|a| a == "*")));
    match pick {
        Some((_, disallow, delay)) => Robots { disallow: disallow.clone(), delay: Duration::from_secs_f32(delay.unwrap_or(0.0).clamp(0.0, MAX_CRAWL_DELAY.as_secs_f32())) },
        None => Robots::default(),
    }
}

fn allowed(robots: &Robots, u: &Url) -> bool {
    !robots.disallow.iter().any(|d| u.path().starts_with(d.as_str()))
}

async fn crawl_impl(seed_raw: &str, limit: usize, max_depth: usize, cancel: Arc<AtomicBool>, mut on_progress: impl FnMut(usize, usize, &str), allow_private: bool) -> Result<SiteDoc> {
    let client = client()?;
    let seed = validate_public_url(seed_raw, allow_private).await?;
    let limit = limit.clamp(1, MAX_CRAWL_PAGES);
    let max_depth = max_depth.clamp(1, 3);
    let robots = fetch_robots(&client, &seed).await;
    let concurrency = if robots.delay.is_zero() { CRAWL_CONCURRENCY } else { 1 };

    let canon = |u: &Url| {
        let mut u = u.clone();
        u.set_fragment(None);
        u.as_str().to_string()
    };
    let mut seen: HashSet<String> = [canon(&seed)].into_iter().collect();
    let mut frontier: Vec<(Url, usize)> = vec![(seed.clone(), 0)];
    let mut pages: Vec<(String, String, String)> = Vec::new();
    let mut done = 0usize;
    let mut cancelled = false;

    'outer: while !frontier.is_empty() && pages.len() < limit {
        let level = std::mem::take(&mut frontier);
        let mut stream = futures_util::stream::iter(level.into_iter().map(|(u, depth)| {
            let client = &client;
            async move {
                let r = fetch_with_policy(client, u.as_str(), allow_private).await.map(|(final_url, body, _)| parse_page(&body, &final_url));
                (u, depth, r)
            }
        }))
        .buffered(concurrency);
        while let Some((u, depth, r)) = stream.next().await {
            done += 1;
            on_progress(done, limit, u.as_str());
            if cancel.load(Ordering::Relaxed) {
                cancelled = true;
                break 'outer;
            }
            if !robots.delay.is_zero() {
                tokio::time::sleep(robots.delay).await;
            }
            let Ok(parsed) = r else { continue };
            if depth < max_depth && seen.len() < limit * 2 {
                for l in parsed.links {
                    if in_scope(&seed, &l) && allowed(&robots, &l) && seen.insert(canon(&l)) {
                        frontier.push((l, depth + 1));
                    }
                }
            }
            pages.push((parsed.doc.title, parsed.doc.url, parsed.doc.markdown));
            if pages.len() >= limit {
                break 'outer;
            }
        }
    }

    if pages.is_empty() {
        bail!(if cancelled { "Importación cancelada." } else { "No pude leer ninguna página de esa documentación." });
    }
    let mut markdown = String::new();
    let mut used = 0usize;
    for (title, url, body) in &pages {
        let chunk = format!("# {title}\n<!-- src:{url} -->\n\n{body}\n\n");
        if markdown.len() + chunk.len() > crate::library::MAX_MARKDOWN_CHARS {
            break;
        }
        markdown.push_str(&chunk);
        used += 1;
    }
    let title = pages.first().map(|(t, _, _)| t.clone()).unwrap_or_else(|| host_key(&seed));
    Ok(SiteDoc { title, url: seed.to_string(), markdown, warning: cancelled.then(|| "Importación cancelada antes de terminar.".to_string()), pages_crawled: used })
}

/// Bounded docs crawl (≤ 50 pages, depth ≤ 3) under the seed's path prefix,
/// honoring robots.txt and `cancel`, reporting `on_progress(done, limit, url)`.
pub async fn crawl_site(seed: &str, limit: usize, max_depth: usize, cancel: Arc<AtomicBool>, on_progress: impl FnMut(usize, usize, &str)) -> Result<SiteDoc> {
    crawl_impl(seed, limit, max_depth, cancel, on_progress, false).await
}

// ── YouTube transcripts ──

pub fn youtube_video_id(raw: &str) -> Option<String> {
    let u = Url::parse(raw.trim()).ok()?;
    let host = u.host_str()?.trim_start_matches("www.").to_ascii_lowercase();
    let id = if host == "youtu.be" {
        u.path_segments()?.next()?.to_string()
    } else if host.ends_with("youtube.com") || host == "youtube-nocookie.com" {
        if u.path() == "/watch" {
            u.query_pairs().find(|(k, _)| k == "v")?.1.into_owned()
        } else {
            let mut seg = u.path_segments()?;
            match seg.next()? {
                "shorts" | "embed" | "live" | "v" => seg.next()?.to_string(),
                _ => return None,
            }
        }
    } else {
        return None;
    };
    let id = id.trim();
    (id.len() == 11 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')).then(|| id.to_string())
}

/// Pulls the `ytInitialPlayerResponse` JSON object out of the watch page with a
/// balanced-brace scan (no regex on JSON).
pub fn extract_player_response(html: &str) -> Option<String> {
    let at = html.find("ytInitialPlayerResponse")?;
    let rest = &html[at..];
    let start = rest.find('{')?;
    let s = &rest[start..];
    let bytes = s.as_bytes();
    let mut depth = 0usize;
    let mut in_str = false;
    let mut esc = false;
    for (i, &b) in bytes.iter().enumerate() {
        if in_str {
            if esc {
                esc = false;
            } else if b == b'\\' {
                esc = true;
            } else if b == b'"' {
                in_str = false;
            }
            continue;
        }
        match b {
            b'"' => in_str = true,
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth == 0 {
                    return Some(s[..=i].to_string());
                }
            }
            _ => {}
        }
    }
    None
}

/// Best caption track: es manual → es auto → en manual → en auto → first.
pub fn pick_caption_track<'a>(tracks: &'a [serde_json::Value]) -> Option<&'a serde_json::Value> {
    let rank = |t: &serde_json::Value| {
        let lang = t["languageCode"].as_str().unwrap_or("").to_ascii_lowercase();
        let auto = t["kind"].as_str() == Some("asr");
        match () {
            _ if lang.starts_with("es") && !auto => 0,
            _ if lang.starts_with("es") => 1,
            _ if lang.starts_with("en") && !auto => 2,
            _ if lang.starts_with("en") => 3,
            _ => 4,
        }
    };
    tracks.iter().min_by_key(|t| rank(t))
}

fn decode_entities(s: &str) -> String {
    quick_xml::escape::unescape(s).map(|c| c.into_owned()).unwrap_or_else(|_| s.to_string())
}

pub struct Segment {
    pub start_ms: u64,
    pub text: String,
}

/// `<text start="1.23" dur="4.5">…</text>` timedtext XML.
pub fn parse_timedtext_xml(xml: &str) -> Result<Vec<Segment>> {
    let mut reader = quick_xml::Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut segs = Vec::new();
    loop {
        match reader.read_event() {
            Ok(quick_xml::events::Event::Start(e)) if e.name().into_inner() == "text" => {
                let mut start = 0f64;
                for a in e.attributes().flatten() {
                    if a.key.into_inner() == "start" {
                        start = a.normalized_value(quick_xml::XmlVersion::Implicit1_0).ok().and_then(|v| v.parse().ok()).unwrap_or(0.0);
                    }
                }
                let text = reader.read_text(e.name()).map(|t| decode_entities(&t.xml10_content())).unwrap_or_default();
                let text = text.trim().to_string();
                if !text.is_empty() && text != "\n" {
                    segs.push(Segment { start_ms: (start * 1000.0) as u64, text });
                }
            }
            Ok(quick_xml::events::Event::Eof) => break,
            Err(e) => bail!("Subtítulos ilegibles ({e})."),
            _ => {}
        }
    }
    Ok(segs)
}

/// timedtext `fmt=json3`: `events[].segs[].utf8` + `tStartMs`.
pub fn parse_timedtext_json3(json: &str) -> Result<Vec<Segment>> {
    let v: serde_json::Value = serde_json::from_str(json).map_err(|e| anyhow!("Subtítulos ilegibles ({e})."))?;
    let mut segs = Vec::new();
    for ev in v["events"].as_array().into_iter().flatten() {
        let text: String = ev["segs"].as_array().into_iter().flatten().filter_map(|s| s["utf8"].as_str()).collect();
        let text = text.trim().to_string();
        if !text.is_empty() && text != "\n" {
            segs.push(Segment { start_ms: ev["tStartMs"].as_u64().unwrap_or(0), text });
        }
    }
    Ok(segs)
}

/// `MM:SS Título` chapter lines in a video description (needs ≥ 2 to count).
pub fn chapters_from_description(desc: &str) -> Vec<(u64, String)> {
    let re = Regex::new(r"(?m)^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(.+?)\s*$").unwrap();
    let chapters: Vec<(u64, String)> = re
        .captures_iter(desc)
        .map(|c| {
            let (h_or_m, m_or_s, s) = (c[1].parse::<u64>().unwrap_or(0), c[2].parse::<u64>().unwrap_or(0), c.get(3).map(|x| x.as_str().parse::<u64>().unwrap_or(0)));
            let secs = if c.get(3).is_some() { h_or_m * 3600 + m_or_s * 60 + s.unwrap_or(0) } else { h_or_m * 60 + m_or_s };
            (secs, c[4].trim().to_string())
        })
        .collect();
    if chapters.len() >= 2 {
        chapters
    } else {
        vec![]
    }
}

fn stamp(ms: u64) -> String {
    let s = ms / 1000;
    format!("{:02}:{:02}", s / 60, s % 60)
}

/// Timestamped `## MM:SS` headings every ~4 minutes, or real chapters when the
/// video description lists them.
pub fn format_transcript_markdown(title: &str, author: &str, segs: &[Segment], chapters: &[(u64, String)]) -> String {
    let mut md = format!("# {title}\n\n*{author}*\n\n");
    let mut chapter = 0usize;
    let mut bucket = -1i64;
    for seg in segs {
        if chapter < chapters.len() {
            if seg.start_ms >= chapters[chapter].0 * 1000 {
                md.push_str(&format!("\n## {}\n\n", chapters[chapter].1));
                chapter += 1;
            }
        } else if chapters.is_empty() {
            let b = (seg.start_ms / 1000) / 240;
            if b as i64 != bucket {
                bucket = b as i64;
                md.push_str(&format!("\n## {}\n\n", stamp(seg.start_ms)));
            }
        }
        md.push_str(seg.text.trim());
        md.push(' ');
    }
    collapse(&md)
}

pub async fn fetch_youtube_transcript(raw: &str) -> Result<PageDoc> {
    let id = youtube_video_id(raw).ok_or_else(|| anyhow!("No es un link de YouTube."))?;
    let (_, html, _) = fetch(&format!("https://www.youtube.com/watch?v={id}&hl=es")).await?;
    let player = extract_player_response(&html).ok_or_else(|| anyhow!("No encontré los datos del video en la página."))?;
    let v: serde_json::Value = serde_json::from_str(&player).map_err(|_| anyhow!("Los datos del video llegaron ilegibles."))?;
    let title = v["videoDetails"]["title"].as_str().unwrap_or("Video de YouTube").to_string();
    let author = v["videoDetails"]["author"].as_str().unwrap_or("YouTube").to_string();
    let empty: Vec<serde_json::Value> = vec![];
    let tracks: &[serde_json::Value] = v["captions"]["playerCaptionsTracklistRenderer"]["captionTracks"].as_array().map(|a| a.as_slice()).unwrap_or(&empty);
    let track = pick_caption_track(tracks).ok_or_else(|| anyhow!("Este video de YouTube no tiene subtítulos disponibles para importar. Podés grabar la clase o pegar tus apuntes."))?;
    let base_url = track["baseUrl"].as_str().ok_or_else(|| anyhow!("La pista de subtítulos llegó sin URL."))?;
    let (_, body, _) = fetch(base_url).await?;
    let segs = if body.trim_start().starts_with('{') { parse_timedtext_json3(&body)? } else { parse_timedtext_xml(&body)? };
    if segs.is_empty() {
        bail!("Este video de YouTube no tiene subtítulos disponibles para importar. Podés grabar la clase o pegar tus apuntes.");
    }
    let chapters = chapters_from_description(v["videoDetails"]["shortDescription"].as_str().unwrap_or(""));
    let url = format!("https://www.youtube.com/watch?v={id}");
    let markdown = format_transcript_markdown(&title, &author, &segs, &chapters);
    Ok(PageDoc { title: format!("{title} — {author}"), url, markdown, warning: None, source_kind: "youtube".into() })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base() -> Url {
        Url::parse("https://docs.ejemplo.dev/guia/inicio.html").unwrap()
    }

    #[test]
    fn public_ips_and_private_rejected() {
        for ip in ["127.0.0.1", "10.0.0.4", "172.16.5.5", "192.168.1.9", "169.254.169.254", "100.64.0.1", "0.0.0.0", "255.255.255.255", "224.0.0.1", "240.3.3.3", "0.3.3.3"] {
            assert!(!is_public_ip(&ip.parse().unwrap()), "{ip}");
        }
        for ip in ["8.8.8.8", "1.1.1.1", "93.184.216.34"] {
            assert!(is_public_ip(&ip.parse().unwrap()), "{ip}");
        }
        for ip in ["::1", "::", "fc00::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1"] {
            assert!(!is_public_ip(&ip.parse().unwrap()), "{ip}");
        }
        assert!(is_public_ip(&"2606:4700:4700::1111".parse().unwrap()));
        assert!(is_public_ip(&"::ffff:8.8.8.8".parse().unwrap()));
    }

    #[test]
    fn youtube_ids_from_every_shape() {
        for (url, want) in [
            ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
            ("https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=3", "dQw4w9WgXcQ"),
            ("https://youtu.be/dQw4w9WgXcQ?t=9", "dQw4w9WgXcQ"),
            ("https://www.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
            ("https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0", "dQw4w9WgXcQ"),
        ] {
            assert_eq!(youtube_video_id(url).as_deref(), Some(want), "{url}");
        }
        assert_eq!(youtube_video_id("https://www.youtube.com/watch?v=corto"), None);
        assert_eq!(youtube_video_id("https://vimeo.com/12345"), None);
        assert_eq!(youtube_video_id("no es una url"), None);
    }

    #[test]
    fn player_response_balanced_braces() {
        let html = r#"var ytInitialPlayerResponse = {"videoDetails":{"title":"a \"} brace\" video"},"x":1}; var other = {};"#;
        let json = extract_player_response(html).unwrap();
        let v: serde_json::Value = serde_json::from_str(&json).unwrap();
        assert_eq!(v["videoDetails"]["title"], "a \"} brace\" video");
        assert!(extract_player_response("<html>nada</html>").is_none());
    }

    #[test]
    fn caption_track_prefers_spanish_manual() {
        let tracks = vec![
            serde_json::json!({"languageCode":"en","kind":"asr","baseUrl":"a"}),
            serde_json::json!({"languageCode":"es","kind":"asr","baseUrl":"b"}),
            serde_json::json!({"languageCode":"es-MX","baseUrl":"c"}),
            serde_json::json!({"languageCode":"en","baseUrl":"d"}),
        ];
        assert_eq!(pick_caption_track(&tracks).unwrap()["baseUrl"], "c");
        assert_eq!(pick_caption_track(&tracks[..2]).unwrap()["baseUrl"], "b");
        assert_eq!(pick_caption_track(&tracks[..1]).unwrap()["baseUrl"], "a");
    }

    #[test]
    fn timedtext_xml_segments() {
        let xml = r#"<?xml version="1.0" encoding="utf-8"?><transcript><text start="0" dur="4.5">Hola &amp; bienvenidos</text><text start="4.5" dur="3">a la clase &#39;de hoy&#39;</text><text start="8">   </text></transcript>"#;
        let segs = parse_timedtext_xml(xml).unwrap();
        assert_eq!(segs.len(), 2);
        assert_eq!(segs[0].text, "Hola & bienvenidos");
        assert_eq!(segs[1].text, "a la clase 'de hoy'");
        assert_eq!(segs[1].start_ms, 4500);
    }

    #[test]
    fn timedtext_json3_segments() {
        let json = r#"{"events":[{"tStartMs":0,"segs":[{"utf8":"Hola "},{"utf8":"mundo"}]},{"tStartMs":3200,"segs":[{"utf8":"\n"}]},{"tStartMs":4000,"segs":[{"utf8":"siguiente"}]}]}"#;
        let segs = parse_timedtext_json3(json).unwrap();
        assert_eq!(segs.iter().map(|s| s.text.as_str()).collect::<Vec<_>>(), ["Hola mundo", "siguiente"]);
        assert_eq!(segs[1].start_ms, 4000);
    }

    #[test]
    fn chapters_need_at_least_two_lines() {
        let desc = "0:00 Intro\n04:12 Derivadas\n08:30 Límites\nLinks abajo";
        let ch = chapters_from_description(desc);
        assert_eq!(ch, vec![(0, "Intro".into()), (252, "Derivadas".into()), (510, "Límites".into())]);
        assert!(chapters_from_description("Solo 1:23 una mención").is_empty());
        let long = chapters_from_description("0:00 Inicio\n1:02:30 Largo\n1:30:00 Cierre");
        assert_eq!(long[1].0, 3750);
    }

    #[test]
    fn transcript_uses_chapters_or_buckets() {
        let segs = vec![
            Segment { start_ms: 0, text: "hola".into() },
            Segment { start_ms: 5_000, text: "mundo".into() },
            Segment { start_ms: 245_000, text: "ya en derivadas".into() },
            Segment { start_ms: 300_000, text: "sigue".into() },
        ];
        let chapters = vec![(0u64, "Intro".to_string()), (240, "Derivadas".to_string())];
        let md = format_transcript_markdown("Título", "Canal", &segs, &chapters);
        assert!(md.contains("# Título") && md.contains("## Intro") && md.contains("## Derivadas"));
        let md2 = format_transcript_markdown("Título", "Canal", &segs, &[]);
        assert!(md2.contains("## 00:00") && md2.contains("## 04:05"), "{md2}");
    }

    #[test]
    fn html_to_markdown_shapes_blocks() {
        let html = r#"<!doctype html><html><head><title>Guía de Rust</title><style>x{}</style></head>
        <body><nav><a href="/menu">Menú</a></nav>
        <div id="cookie" class="cookie-banner"><p>Aceptá las cookies.</p></div>
        <main>
        <h1>Primeros pasos</h1>
        <p>Instalá <strong>Rust</strong> con <code>rustup</code>. Mirá <a href="avanzado.html">lo avanzado</a> y <a href="javascript:void(0)">esto no</a>.</p>
        <ul><li>cargo new</li><li>cargo run <em>main</em></li></ul>
        <ol><li>primero</li><li>segundo</li></ol>
        <pre><code class="language-rust">fn main() {
    println!("hola");
}</code></pre>
        <blockquote><p>Leé el <a href="https://doc.rust-lang.org/book/">book</a>.</p></blockquote>
        <table><tr><th>Comando</th><th>Qué hace</th></tr><tr><td>cargo test</td><td>corre tests</td></tr></table>
        <math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">x^2 + y^2</annotation></semantics></math>
        </main><footer>pie</footer></body></html>"#;
        let doc = html_to_markdown(html, &base());
        let md = &doc.markdown;
        assert_eq!(doc.title, "Guía de Rust");
        assert!(md.contains("# Primeros pasos"), "{md}");
        assert!(md.contains("**Rust**") && md.contains("`rustup`"), "{md}");
        assert!(md.contains("[lo avanzado](https://docs.ejemplo.dev/guia/avanzado.html)"), "{md}");
        assert!(!md.contains("javascript:"), "{md}");
        assert!(md.contains("- cargo new") && md.contains("1. primero"), "{md}");
        assert!(md.contains("```rust\nfn main()"), "{md}");
        assert!(md.contains("> Leé el [book](https://doc.rust-lang.org/book/)"), "{md}");
        assert!(md.contains("| Comando | Qué hace |\n| --- | --- |"), "{md}");
        assert!(md.contains("$x^2 + y^2$"), "{md}");
        assert!(!md.contains("Menú") && !md.contains("cookies") && !md.contains("pie"), "{md}");
        assert!(doc.warning.is_none());
    }

    #[test]
    fn html_to_markdown_flags_empty_spa() {
        let html = r#"<html><head><title>App</title></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>"#;
        let doc = html_to_markdown(html, &base());
        assert_eq!(doc.warning.as_deref(), Some(SPA_WARN));
        let plain = html_to_markdown("<html><body><main><p>contenido suficientemente largo para no ser una página vacía, con más de ciento cincuenta caracteres de texto real que leer sin apuro alguno.</p></main></body></html>", &base());
        assert!(plain.warning.is_none());
    }

    #[test]
    fn scope_and_assets() {
        let seed = Url::parse("https://docs.rs/crate/guia/inicio.html").unwrap();
        assert_eq!(scope_prefix(&seed), "/crate/guia/");
        assert!(in_scope(&seed, &Url::parse("https://docs.rs/crate/guia/parte2.html").unwrap()));
        assert!(!in_scope(&seed, &Url::parse("https://docs.rs/crate/otro/x.html").unwrap()));
        assert!(!in_scope(&seed, &Url::parse("https://otro.rs/crate/guia/parte2.html").unwrap()));
        assert!(!in_scope(&seed, &Url::parse("https://docs.rs/crate/guia/logo.png").unwrap()));
        let bare = Url::parse("https://docs.foo.dev/guide").unwrap();
        assert_eq!(scope_prefix(&bare), "/guide/");
        assert!(in_scope(&bare, &Url::parse("https://docs.foo.dev/guide/setup").unwrap()));
        assert!(in_scope(&bare, &Url::parse("https://www.docs.foo.dev/guide/setup").unwrap()), "www. is the same host");
    }

    #[test]
    fn robots_parses_groups_and_delay() {
        let seed = Url::parse("https://docs.ejemplo.dev/guia/").unwrap();
        let rt = parse_robots_text("User-agent: *\nDisallow: /privado\nDisallow: /tmp\nCrawl-delay: 10\n\nUser-agent: Googlebot\nDisallow: /");
        assert_eq!(rt.disallow, ["/privado", "/tmp"]);
        assert_eq!(rt.delay, MAX_CRAWL_DELAY);
        let rt = parse_robots_text("user-agent: EurekaStudyBot\ndisallow: /admin");
        assert_eq!(rt.disallow, ["/admin"]);
        assert!(allowed(&rt, &seed.join("../guia/x").unwrap()));
        assert!(!allowed(&rt, &Url::parse("https://docs.ejemplo.dev/admin/x").unwrap()));
    }

    // Local server for the HTTP paths (fetch, redirects, robots, crawl): only
    // reachable because tests use the allow_private flag; production can't.
    async fn serve(respond: impl Fn(&str) -> (u16, String, String) + Send + Sync + 'static) -> (String, tokio::task::JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let respond = Arc::new(respond);
        let task = tokio::spawn(async move {
            while let Ok((mut s, _)) = listener.accept().await {
                let respond = respond.clone();
                tokio::spawn(async move {
                    use tokio::io::{AsyncReadExt, AsyncWriteExt};
                    let mut buf = vec![0u8; 8192];
                    let n = s.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let path = req.lines().next().unwrap_or("").split_whitespace().nth(1).unwrap_or("/").to_string();
                    let (status, mime, body) = respond(&path);
                    let head = match status {
                        301 | 302 => format!("HTTP/1.1 {status} Found\r\nLocation: {body}\r\nContent-Length: 0\r\n\r\n"),
                        _ => format!("HTTP/1.1 {status} OK\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()),
                    };
                    let _ = s.write_all(head.as_bytes()).await;
                    if status != 301 && status != 302 {
                        let _ = s.write_all(body.as_bytes()).await;
                    }
                });
            }
        });
        (format!("http://127.0.0.1:{port}"), task)
    }

    #[tokio::test]
    async fn fetch_page_reads_and_follows_redirects() {
        let (url, _t) = serve(|path| match path {
            "/vieja" => (301, "".into(), "/guia/inicio.html".into()),
            "/guia/inicio.html" => (200, "text/html".into(), "<html><head><title>Guía</title></head><body><main><h1>Inicio</h1><p>La página de inicio de la documentación, con texto de verdad.</p></main></body></html>".into()),
            _ => (404, "text/plain".into(), "no".into()),
        })
        .await;
        // One redirect hop, revalidated (allowed here only because tests opt in).
        let doc = fetch_with_policy(&client().unwrap(), &format!("{url}/vieja"), true).await.unwrap();
        let page = parse_page(&doc.1, &doc.0).doc;
        assert_eq!(page.title, "Guía");
        assert!(page.markdown.contains("# Inicio"));
        // Redirect loops bail instead of looping forever.
        let (url2, _t2) = serve(|_| (302, "".into(), "/loop".into())).await;
        assert!(fetch_with_policy(&client().unwrap(), &format!("{url2}/loop"), true).await.is_err());
    }

    #[tokio::test]
    async fn private_addresses_never_fetch_in_production() {
        let (url, _t) = serve(|_| (200, "text/html".into(), "<p>no</p>".into())).await;
        let err = fetch_with_policy(&client().unwrap(), &url, false).await.unwrap_err();
        assert!(err.to_string().contains("no es una dirección pública"), "{err}");
        assert!(validate_public_url("file:///etc/passwd", true).await.is_err());
        assert!(validate_public_url("http://localhost/x", true).await.is_err());
        assert!(validate_public_url("http://app.local/x", true).await.is_err());
        assert!(validate_public_url("http://x.internal/x", true).await.is_err());
    }

    #[tokio::test]
    async fn crawl_collects_pages_honors_robots_and_cancels() {
        let page = |title: &str, links: &str| {
            format!("<html><head><title>{title}</title></head><body><main><p>Página {title} con contenido de verdad para leer con calma.</p>{links}</main></body></html>")
        };
        let (root, _t) = serve(move |path| match path {
            "/robots.txt" => (200, "text/plain".into(), "User-agent: *\nDisallow: /docs/secreto\n".into()),
            "/docs/" => (200, "text/html".into(), page("Índice", r#"<a href="a.html">A</a><a href="secreto/x.html">S</a><a href="img.png">i</a><a href="https://otro.dev/x">fuera</a>"#)),
            "/docs/a.html" => (200, "text/html".into(), page("Parte A", r#"<a href="b.html">B</a>"#)),
            "/docs/b.html" => (200, "text/html".into(), page("Parte B", "")),
            "/docs/secreto/x.html" => (200, "text/html".into(), page("Secreto", "")),
            _ => (404, "text/plain".into(), "no".into()),
        })
        .await;
        let cancel = Arc::new(AtomicBool::new(false));
        let mut progresses = Vec::new();
        let site = crawl_impl(&format!("{root}/docs/"), 10, 3, cancel.clone(), |d, t, u| progresses.push((d, t, u.to_string())), true).await.unwrap();
        assert_eq!(site.pages_crawled, 3, "{}", site.markdown);
        assert!(site.markdown.contains("# Índice") && site.markdown.contains("<!-- src:"), "{}", site.markdown);
        assert!(!site.markdown.contains("Secreto"), "robots.txt kept it out: {}", site.markdown);
        assert!(!progresses.is_empty());
        // Cancel before starting returns an error, not a partial book.
        let cancel = Arc::new(AtomicBool::new(true));
        let err = crawl_impl(&format!("{root}/docs/"), 10, 3, cancel, |_, _, _| {}, true).await.unwrap_err();
        assert!(err.to_string().contains("cancelada"), "{err}");
    }
}
