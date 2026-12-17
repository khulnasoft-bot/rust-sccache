mod api;
mod auth;
mod config;
mod error;
mod providers;
mod rate_limit;
mod state;
mod telemetry;

use crate::{api::router, config::Config, state::AppState, telemetry::Telemetry};
use anyhow::{Context, Result};
use sqlx::postgres::PgPoolOptions;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> Result<()> {
    let telemetry = Telemetry::init()?;

    let config = Config::from_env()?;
    let pool = PgPoolOptions::new()
        .max_connections(20)
        .acquire_timeout(std::time::Duration::from_secs(5))
        .connect(&config.database_url)
        .await
        .context("could not connect to PostgreSQL")?;
    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .context("control-plane database migrations failed")?;

    if config.admin_token.is_none() {
        tracing::warn!(
            "CONTROL_PLANE_ADMIN_TOKEN is not configured; privileged API routes will fail closed"
        );
    }

    if config.rachce_token.is_some() {
        tracing::info!("RACHCE_TOKEN is set; all incoming requests require bearer authentication");
    }

    let state = AppState::new(
        pool,
        config.admin_token.as_deref(),
        config.rachce_token.as_deref(),
        config.requests_per_minute,
    );
    // expose OTEL cache counters on state for handlers
    let state = state.with_telemetry(std::sync::Arc::new(telemetry));
    let telemetry = state.telemetry.clone();

    let listener = TcpListener::bind(config.bind)
        .await
        .with_context(|| format!("could not bind control-plane listener at {}", config.bind))?;
    tracing::info!(address = %config.bind, "RustCache control plane listening");

    let server = axum::serve(
        listener,
        router(state).into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal());

    // Wait up to 30 seconds for open requests to finish, then flush telemetry.
    let serve_result = tokio::time::timeout(std::time::Duration::from_secs(30), server).await;
    match serve_result {
        Ok(result) => result.context("control-plane HTTP server failed")?,
        Err(_) => tracing::warn!("graceful drain timed out after 30s; forcing shutdown"),
    }

    // Flush held spans/metrics for up to 5 seconds.
    let _ = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        tokio::task::spawn_blocking(move || {
            telemetry.shutdown();
        }),
    )
    .await;
    tracing::info!("telemetry flushed; shutdown complete");
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        let _ = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("failed to install SIGTERM handler")
            .recv()
            .await;
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
