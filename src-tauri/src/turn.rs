//! Limits shared by the interactive teacher and its awaited model calls.
//! Detached research jobs run independently of the foreground turn.
use anyhow::{Result, bail};
use std::{fmt, future::Future, sync::{OnceLock, atomic::{AtomicUsize, Ordering}}, time::Duration};
use tokio::{sync::watch, time::Instant};

const REQUEST_LIMIT: usize = 24;
const DEADLINE: Duration = Duration::from_secs(300);

pub struct Budget {
    id: uuid::Uuid,
    stop: watch::Sender<bool>,
    started: Instant,
    attempts: AtomicUsize,
    first_text: OnceLock<u128>,
}

tokio::task_local! { static TURN: Budget; }

#[derive(Debug)]
pub struct Cancelled;

impl fmt::Display for Cancelled {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { f.write_str("Turno detenido.") }
}
impl std::error::Error for Cancelled {}

#[derive(Debug)]
pub struct Incomplete;

impl fmt::Display for Incomplete {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("La respuesta del proveedor se cortó antes de terminar. No se ejecutaron las herramientas de esa respuesta.")
    }
}
impl std::error::Error for Incomplete {}

pub fn text_received() {
    let _ = TURN.try_with(|t| { t.first_text.get_or_init(|| t.started.elapsed().as_millis()); });
}

pub async fn scope(stop: watch::Sender<bool>, work: impl Future<Output = Result<&'static str>>) -> Result<&'static str> {
    let started = Instant::now();
    TURN.scope(Budget { id: uuid::Uuid::new_v4(), stop, started, attempts: AtomicUsize::new(0), first_text: OnceLock::new() }, async {
        let result = work.await;
        TURN.with(|t| eprintln!("agent_turn id={} status={} model_requests={} first_text_ms={:?} ms={}", t.id,
            if *t.stop.borrow() { "cancelled" } else if result.as_ref().is_err_and(|e| e.is::<Incomplete>()) { "incomplete" } else { result.as_ref().copied().unwrap_or("failed") },
            t.attempts.load(Ordering::Relaxed), t.first_text.get(), started.elapsed().as_millis()));
        result
    }).await
}

/// Call immediately before each HTTP inference attempt, including retries.
pub fn charge() -> Result<()> {
    TURN.try_with(|t| {
        if t.attempts.fetch_update(Ordering::Relaxed, Ordering::Relaxed, |n| (n < REQUEST_LIMIT).then_some(n + 1)).is_err() {
            bail!("Se alcanzó el límite de {REQUEST_LIMIT} pedidos al modelo en este turno.");
        }
        Ok(())
    }).unwrap_or(Ok(()))
}

/// Only wrap interruptible work, not commits or an entire batch of tool effects.
pub async fn wait<T>(work: impl Future<Output = Result<T>>) -> Result<T> {
    let Ok((mut stop, until)) = TURN.try_with(|t| (t.stop.subscribe(), t.started + DEADLINE)) else { return work.await };
    tokio::select! {
        biased;
        _ = stop.wait_for(|v| *v) => Err(Cancelled.into()),
        _ = tokio::time::sleep_until(until) => bail!("Se agotó el tiempo de este turno."),
        result = work => result,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn request_budget_is_shared_across_steps_but_not_between_turns() {
        for _ in 0..2 {
            scope(watch::channel(false).0, async {
                for _ in 0..REQUEST_LIMIT { charge()?; }
                assert!(charge().is_err());
                Ok("completed")
            }).await.unwrap();
        }
    }
}
