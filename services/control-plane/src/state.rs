use prometheus::{CounterVec, Gauge, Registry};
use sha2::{Digest, Sha256};
use sqlx::PgPool;

use crate::{providers::Providers, rate_limit::RateLimiter, telemetry::Telemetry};

pub struct Metrics {
    pub registry: Registry,
    pub http_requests: CounterVec,
    pub registered_workers: Gauge,
}

impl Metrics {
    fn new() -> Self {
        let registry = Registry::new();
        let http_requests = CounterVec::new(
            prometheus::Opts::new(
                "control_plane_http_requests_total",
                "HTTP requests handled by the control plane.",
            ),
            &["method", "route", "status"],
        )
        .expect("valid HTTP request metric definition");
        let registered_workers = Gauge::new(
            "control_plane_registered_workers",
            "Currently registered, non-revoked build workers.",
        )
        .expect("valid worker gauge definition");
        registry
            .register(Box::new(http_requests.clone()))
            .expect("unique HTTP metric name");
        registry
            .register(Box::new(registered_workers.clone()))
            .expect("unique worker metric name");
        Self {
            registry,
            http_requests,
            registered_workers,
        }
    }
}

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub admin_token_hash: Option<[u8; 32]>,
    pub rachce_token_hash: Option<[u8; 32]>,
    pub limiter: std::sync::Arc<RateLimiter>,
    pub requests_per_minute: u32,
    pub metrics: std::sync::Arc<Metrics>,
    pub providers: std::sync::Arc<Providers>,
    pub telemetry: std::sync::Arc<Telemetry>,
}

impl AppState {
    pub fn new(
        db: PgPool,
        admin_token: Option<&str>,
        rachce_token: Option<&str>,
        requests_per_minute: u32,
    ) -> Self {
        Self::with_providers(
            db,
            admin_token,
            rachce_token,
            requests_per_minute,
            Providers::from_env(),
        )
    }

    pub fn with_providers(
        db: PgPool,
        admin_token: Option<&str>,
        rachce_token: Option<&str>,
        requests_per_minute: u32,
        providers: Providers,
    ) -> Self {
        let admin_token_hash = admin_token.map(|token| Sha256::digest(token.as_bytes()).into());
        let rachce_token_hash = rachce_token
            .filter(|token| !token.trim().is_empty())
            .map(|token| Sha256::digest(token.as_bytes()).into());
        Self {
            db,
            admin_token_hash,
            rachce_token_hash,
            limiter: std::sync::Arc::new(RateLimiter::default()),
            requests_per_minute,
            metrics: std::sync::Arc::new(Metrics::new()),
            providers: std::sync::Arc::new(providers),
            telemetry: std::sync::Arc::new(Telemetry::noop()),
        }
    }

    pub fn with_telemetry(mut self, telemetry: std::sync::Arc<Telemetry>) -> Self {
        self.telemetry = telemetry;
        self
    }
}
