//! Subscription accounts (ChatGPT Plus/Pro today) kept apart from API keys.
//!
//! `auth.json` is a `HashMap<String, String>` and `SettingsStore::save` prunes
//! every key that is not a provider (settings.rs), so an OAuth token stored
//! there would disappear on the next save from Ajustes. Accounts live in their
//! own file: connecting or disconnecting an account never rewrites `auth.json`.
//!
//! Windows uses user-scoped DPAPI for new accounts; older Credential Manager
//! entries remain readable. Other desktop platforms use the OS keystore.

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[cfg(windows)]
#[path = "account_protection.rs"]
mod protection;

/// One connected subscription account.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Account {
    /// Present only after an authorized Eureka (SIWC) registration.
    #[serde(default)]
    pub grant: Option<PlanGrant>,
    /// `"chatgpt"` is a legacy Codex login; only a new SIWC grant can infer.
    pub kind: String,
    /// SIWC: issued client ID, bound to the verified subject and workspace.
    pub account_id: String,
    /// What Ajustes shows instead of the token.
    #[serde(default)]
    pub email: Option<String>,
    pub access: String,
    pub refresh: String,
    /// Unix milliseconds.
    pub expires: i64,
    /// Sent as `originator`; identifies Eureka to the provider's API.
    pub originator: String,
    /// Where the provider is actually served. Empty means "use the default
    /// for this kind" (the production URL); tests point it at a fake.
    #[serde(default)]
    pub base_url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlanGrant {
    pub subject: String,
    pub scopes: String,
    pub background: bool,
}

impl Account {
    fn usable(&self) -> bool {
        !self.access.trim().is_empty() && !self.refresh.trim().is_empty()
    }

    /// True once the access token is expired, or close enough that a request
    /// started now could outlive it: five minutes of slack.
    pub fn needs_refresh(&self, now_ms: i64) -> bool {
        self.expires - 5 * 60 * 1000 <= now_ms
    }
}

/// What we persist to `accounts.json`: everything except the tokens.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct AccountMeta {
    #[serde(default)]
    grant: Option<PlanGrant>,
    kind: String,
    account_id: String,
    #[serde(default)]
    email: Option<String>,
    expires: i64,
    originator: String,
    #[serde(default)]
    base_url: String,
}

impl AccountMeta {
    #[cfg(not(windows))]
    fn from_account(a: &Account) -> Self {
        Self { grant: a.grant.clone(), kind: a.kind.clone(), account_id: a.account_id.clone(), email: a.email.clone(), expires: a.expires, originator: a.originator.clone(), base_url: a.base_url.clone() }
    }
    fn into_account(self, access: String, refresh: String) -> Account {
        Account { grant: self.grant, kind: self.kind, account_id: self.account_id, email: self.email, access, refresh, expires: self.expires, originator: self.originator, base_url: self.base_url }
    }
}

#[allow(dead_code)]
const SERVICE: &str = "eureka-accounts";

#[cfg(not(windows))]
fn keystore_available() -> bool {
    #[cfg(test)]
    { true }
    #[cfg(not(test))]
    {
        #[cfg(target_os = "android")]
        { false }
        #[cfg(not(target_os = "android"))]
        {
            use keyring::Entry;
            Entry::new(SERVICE, "__probe__").and_then(|e| e.set_password("probe")).is_ok()
                && Entry::new(SERVICE, "__probe__").and_then(|e| e.get_password()).is_ok()
                && Entry::new(SERVICE, "__probe__").and_then(|e| e.delete_credential()).is_ok()
        }
    }
}

// One fake keystore per test thread: tests run in parallel and use the same provider ids.
#[cfg(test)]
thread_local! {
    static TEST_KEYSTORE: std::cell::RefCell<std::collections::HashMap<String, String>> = Default::default();
}

#[cfg(all(test, not(windows)))]
fn store_tokens(provider_id: &str, access: &str, refresh: &str) -> bool {
    let payload = serde_json::json!({ "access": access, "refresh": refresh }).to_string();
    TEST_KEYSTORE.with(|s| s.borrow_mut().insert(provider_id.to_string(), payload));
    true
}

#[cfg(test)]
fn load_tokens(provider_id: &str) -> Option<(String, String)> {
    let payload = TEST_KEYSTORE.with(|s| s.borrow().get(provider_id).cloned())?;
    let v: serde_json::Value = serde_json::from_str(&payload).ok()?;
    Some((v.get("access")?.as_str()?.to_string(), v.get("refresh")?.as_str()?.to_string()))
}

#[cfg(test)]
fn delete_tokens(provider_id: &str) {
    TEST_KEYSTORE.with(|s| s.borrow_mut().remove(provider_id));
}

#[cfg(all(not(test), not(windows)))]
#[cfg(not(target_os = "android"))]
fn store_tokens(provider_id: &str, access: &str, refresh: &str) -> bool {
    use keyring::Entry;
    let entry = match Entry::new(SERVICE, provider_id) {
        Ok(e) => e,
        Err(_) => return false,
    };
    let payload = serde_json::json!({ "access": access, "refresh": refresh }).to_string();
    entry.set_password(&payload).is_ok()
}

#[cfg(not(test))]
#[cfg(not(target_os = "android"))]
fn load_tokens(provider_id: &str) -> Option<(String, String)> {
    use keyring::Entry;
    let entry = Entry::new(SERVICE, provider_id).ok()?;
    let payload = entry.get_password().ok()?;
    let v: serde_json::Value = serde_json::from_str(&payload).ok()?;
    Some((v.get("access")?.as_str()?.to_string(), v.get("refresh")?.as_str()?.to_string()))
}

#[cfg(not(test))]
#[cfg(not(target_os = "android"))]
fn delete_tokens(provider_id: &str) {
    use keyring::Entry;
    if let Ok(entry) = Entry::new(SERVICE, provider_id) {
        let _ = entry.delete_credential();
    }
}

#[cfg(not(test))]
#[cfg(target_os = "android")]
fn store_tokens(_provider_id: &str, _access: &str, _refresh: &str) -> bool { false }

#[cfg(not(test))]
#[cfg(target_os = "android")]
fn load_tokens(_provider_id: &str) -> Option<(String, String)> { None }

#[cfg(not(test))]
#[cfg(target_os = "android")]
fn delete_tokens(_provider_id: &str) {}

/// `accounts.json` in the app's data directory, next to `settings.json`.
pub struct AccountsStore {
    dir: PathBuf,
    lock: Mutex<()>,
}

impl AccountsStore {
    pub fn new(dir: &Path) -> Self {
        Self { dir: dir.to_path_buf(), lock: Mutex::new(()) }
    }

    fn path(&self) -> PathBuf {
        self.dir.join("accounts.json")
    }

    fn entries(&self) -> Result<HashMap<String, serde_json::Value>> {
        match std::fs::read(self.path()) {
            Ok(data) => Ok(serde_json::from_slice(&data)?),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(HashMap::new()),
            Err(e) => Err(e.into()),
        }
    }

    pub fn get(&self, provider_id: &str) -> Option<Account> {
        let _lock = self.lock.lock().unwrap();
        let mut entries = self.entries().ok()?;
        let record = entries.get(provider_id)?;
        #[cfg(windows)]
        if let Some(blob) = record.get("dpapi") {
            let blob: Vec<u8> = serde_json::from_value(blob.clone()).ok()?;
            let account: Account = serde_json::from_slice(&protection::transform(&blob, false).ok()?).ok()?;
            return account.usable().then_some(account);
        }
        if record.get("access").is_some() {
            let account: Account = serde_json::from_value(record.clone()).ok()?;
            if !account.usable() { return None; }
            // Never replace the only usable copy if secure migration fails.
            if let Ok(secured) = Self::secure_record(provider_id, &account) {
                if secured.get("access").is_none() {
                    entries.insert(provider_id.to_string(), secured);
                    let _ = self.write_entries(&entries);
                }
            }
            return Some(account);
        }
        let meta: AccountMeta = serde_json::from_value(record.clone()).ok()?;
        let slot = token_slot(provider_id, &meta.account_id, meta.grant.as_ref());
        let (access, refresh) = load_tokens(&slot)?;
        let account = meta.into_account(access, refresh);
        account.usable().then_some(account)
    }

    /// Distinguish "never connected" from unreadable credentials before
    /// choosing a different billing channel. Never fall back on read errors.
    pub fn for_inference(&self, provider_id: &str) -> Result<Option<Account>> {
        if let Some(a) = self.get(provider_id) { return Ok(Some(a)); }
        let _lock = self.lock.lock().unwrap();
        if self.entries()?.contains_key(provider_id) { return Err(crate::oauth::Reconnect.into()); }
        Ok(None)
    }

    #[cfg(windows)]
    fn secure_record(_: &str, account: &Account) -> Result<serde_json::Value> {
        Ok(serde_json::json!({ "dpapi": protection::transform(&serde_json::to_vec(account)?, true)? }))
    }

    #[cfg(not(windows))]
    fn secure_record(provider_id: &str, account: &Account) -> Result<serde_json::Value> {
        if !keystore_available() {
            anyhow::ensure!(account.grant.is_none(), "Para guardar la autorización del plan necesitás un llavero del sistema disponible.");
            return Ok(serde_json::to_value(account)?);
        }
        let slot = token_slot(provider_id, &account.account_id, account.grant.as_ref());
        anyhow::ensure!(store_tokens(&slot, &account.access, &account.refresh), "No se pudo guardar la sesión en el llavero del sistema.");
        Ok(serde_json::to_value(AccountMeta::from_account(account))?)
    }

    pub fn put(&self, provider_id: &str, account: &Account) -> Result<()> {
        anyhow::ensure!(account.usable(), "Falta la autorización de ChatGPT. Volvé a conectar tu cuenta en Ajustes.");
        let _lock = self.lock.lock().unwrap();
        let mut entries = self.entries()?;
        entries.insert(provider_id.into(), Self::secure_record(provider_id, account)?);
        self.write_entries(&entries)
    }

    pub fn remove(&self, provider_id: &str) -> Result<()> {
        let _lock = self.lock.lock().unwrap();
        let mut entries = self.entries()?;
        if let Some(record) = entries.remove(provider_id) {
            self.write_entries(&entries)?;
            // A DPAPI record belongs entirely to this data directory; an
            // isolated development profile must not delete a legacy OS entry.
            if record.get("dpapi").is_none() && record.get("access").is_none() {
                let meta: AccountMeta = serde_json::from_value(record)?;
                delete_tokens(&token_slot(provider_id, &meta.account_id, meta.grant.as_ref()));
            }
        }
        Ok(())
    }

    /// Write to a sibling file and rename over the old one: a crash mid-write
    /// must not leave a truncated `accounts.json`, which would silently log the
    /// learner out of every account at once.
    fn write_entries(&self, metadata: &HashMap<String, serde_json::Value>) -> Result<()> {
        std::fs::create_dir_all(&self.dir)?;
        let tmp = self.dir.join("accounts.json.tmp");
        std::fs::write(&tmp, serde_json::to_string_pretty(metadata)?).with_context(|| format!("no se pudo escribir {}", tmp.display()))?;
        std::fs::rename(&tmp, self.path()).with_context(|| format!("no se pudo guardar {}", self.path().display()))?;
        Ok(())
    }
}

fn token_slot(provider_id: &str, id: &str, grant: Option<&PlanGrant>) -> String {
    if grant.is_some() { format!("siwc:{provider_id}:{id}") } else { provider_id.into() }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tempdir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("eureka-accounts-{name}-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn account(name: &str) -> Account {
        Account {
            grant: None,
            kind: "chatgpt".into(),
            account_id: format!("acc-{name}"),
            email: Some(format!("{name}@example.com")),
            access: format!("access-{name}"),
            refresh: format!("refresh-{name}"),
            expires: 1_800_000_000_000,
            originator: "eureka".into(),
            base_url: String::new(),
        }
    }

    #[test]
    fn missing_file_means_no_accounts() {
        let dir = tempdir("missing");
        assert!(AccountsStore::new(&dir).get("openai").is_none());
    }

    #[test]
    fn roundtrips_an_account() {
        let dir = tempdir("roundtrip");
        let store = AccountsStore::new(&dir);
        store.put("openai", &account("ana")).unwrap();
        assert_eq!(store.get("openai"), Some(account("ana")));
    }

    #[test]
    fn metadata_without_tokens_is_not_a_connected_account() {
        let dir = tempdir("missing-tokens");
        let mut legacy = serde_json::to_value(account("ana")).unwrap();
        legacy.as_object_mut().unwrap().remove("access");
        legacy.as_object_mut().unwrap().remove("refresh");
        std::fs::write(dir.join("accounts.json"), serde_json::json!({"openai": legacy}).to_string()).unwrap();
        let store = AccountsStore::new(&dir);
        assert!(store.get("openai").is_none());
        store.put("openai", &account("reconnected")).unwrap();
        assert_eq!(store.get("openai"), Some(account("reconnected")));
    }

    #[test]
    fn a_working_legacy_keyring_session_does_not_need_a_new_login() {
        let dir = tempdir("legacy-keyring");
        let a = account("legacy");
        let mut meta = serde_json::to_value(&a).unwrap();
        meta.as_object_mut().unwrap().remove("access");
        meta.as_object_mut().unwrap().remove("refresh");
        std::fs::write(dir.join("accounts.json"), serde_json::json!({"legacy": meta}).to_string()).unwrap();
        TEST_KEYSTORE.with(|s| s.borrow_mut().insert("legacy".into(), serde_json::json!({"access":a.access,"refresh":a.refresh}).to_string()));
        assert_eq!(AccountsStore::new(&dir).get("legacy"), Some(a));
    }

    #[test]
    fn a_long_inline_session_survives_migration_restart_and_refresh() {
        let dir = tempdir("long");
        let mut a = account("ana");
        a.access = "test-long-access-".repeat(512);
        std::fs::write(dir.join("accounts.json"), serde_json::json!({"openai": &a}).to_string()).unwrap();
        assert_eq!(AccountsStore::new(&dir).get("openai"), Some(a.clone()));
        assert!(!std::fs::read_to_string(dir.join("accounts.json")).unwrap().contains("test-long-access"));
        assert_eq!(AccountsStore::new(&dir).get("openai"), Some(a.clone()));
        a.refresh = "test-long-refresh-".repeat(400);
        AccountsStore::new(&dir).put("openai", &a).unwrap();
        assert_eq!(AccountsStore::new(&dir).get("openai"), Some(a));
    }

    #[test]
    fn connecting_keeps_other_providers() {
        let dir = tempdir("keep");
        let store = AccountsStore::new(&dir);
        store.put("openai", &account("ana")).unwrap();
        store.put("other", &account("beto")).unwrap();
        store.remove("openai").unwrap();
        assert!(store.get("openai").is_none());
        assert_eq!(store.get("other"), Some(account("beto")));
    }

    #[test]
    fn removing_a_missing_account_is_not_an_error() {
        let dir = tempdir("absent");
        assert!(AccountsStore::new(&dir).remove("openai").is_ok());
    }

    #[test]
    fn corrupt_file_reads_as_empty_instead_of_panicking() {
        let dir = tempdir("corrupt");
        std::fs::write(dir.join("accounts.json"), "{ not json").unwrap();
        assert!(AccountsStore::new(&dir).get("openai").is_none());
    }

    #[test]
    fn refresh_is_due_five_minutes_before_expiry() {
        let a = account("ana");
        assert!(!a.needs_refresh(a.expires - 6 * 60 * 1000));
        assert!(a.needs_refresh(a.expires - 4 * 60 * 1000));
        assert!(a.needs_refresh(a.expires));
    }

    #[test]
    fn migration_moves_inline_tokens_to_keystore() {
        // Simulate an old-format file (tokens inline).
        let dir = tempdir("migrate");
        let old = serde_json::json!({
            "openai": {
                "kind": "chatgpt",
                "account_id": "acc-ana",
                "email": "ana@example.com",
                "access": "access-ana",
                "refresh": "refresh-ana",
                "expires": 1_800_000_000_000_i64,
                "originator": "eureka",
                "base_url": ""
            }
        });
        std::fs::write(dir.join("accounts.json"), serde_json::to_string_pretty(&old).unwrap()).unwrap();

        let store = AccountsStore::new(&dir);
        let loaded = store.get("openai").unwrap();
        assert_eq!(loaded, account("ana"));

        // After migration, the JSON should no longer contain tokens.
        let raw = std::fs::read_to_string(dir.join("accounts.json")).unwrap();
        assert!(!raw.contains("access-ana"), "tokens must leave the JSON after migration");
        assert!(!raw.contains("refresh-ana"));
    }
}
