use std::net::{IpAddr, Ipv4Addr, SocketAddr};

use axum::{
    Json, Router,
    body::Body,
    extract::{ConnectInfo, Path, RawQuery, Request, State, rejection::JsonRejection},
    http::{HeaderMap, HeaderValue, StatusCode, header::CONTENT_TYPE},
    middleware::{self, Next},
    response::{Html, IntoResponse, Response},
    routing::{delete, get, post},
};
use chrono::{DateTime, Utc};
use prometheus::Encoder;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::{FromRow, Postgres, Transaction};
use tower_http::{limit::RequestBodyLimitLayer, trace::TraceLayer};
use uuid::Uuid;

use crate::{
    auth::{require_admin, require_worker},
    error::{ApiError, database_error},
    state::AppState,
};

const WORKER_COLUMNS: &str = "id, hostname, operating_system, architecture, rust_version, cargo_version, compiler_version, cache_version, cpu_count, memory_bytes, cache_config, created_at, last_heartbeat_at, CASE WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN last_heartbeat_at >= now() - interval '90 seconds' THEN 'healthy' ELSE 'stale' END AS status";

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/", get(ui_index))
        .route("/ui", get(ui_index))
        .route("/health", get(health))
        .route("/ready", get(ready))
        .route("/api/v1/metrics", get(metrics))
        .route("/api/v1/dashboard", get(dashboard))
        .route("/api/v1/cache/stats", get(cache_stats))
        .route("/api/v1/cache/health", get(cache_health))
        .route("/api/v1/cache/flush", post(cache_flush))
        .route("/api/v1/memory/stats", get(memory_stats))
        .route("/api/v1/workers", get(list_workers))
        .route("/api/v1/workers/register", post(register_worker))
        .route("/api/v1/workers/heartbeat", post(worker_heartbeat))
        .route(
            "/api/v1/workers/{worker_id}/rotate-token",
            post(rotate_worker_token),
        )
        .route("/api/v1/workers/{worker_id}", delete(revoke_worker))
        .route("/api/v1/storage", get(storage_status))
        .route("/api/v1/aws/instances", get(aws_instances))
        .route("/api/v1/integrations", get(integrations))
        .route("/api/v1/events", get(events))
        .route("/api/v1/projects", get(list_projects).post(create_project))
        .route("/api/v1/projects/{project_id}", delete(delete_project))
        .layer(RequestBodyLimitLayer::new(65_536))
        .layer(middleware::from_fn_with_state(state.clone(), rate_limit))
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

async fn rate_limit(State(state): State<AppState>, request: Request<Body>, next: Next) -> Response {
    if let Some(expected) = state.rachce_token_hash {
        let provided = request
            .headers()
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.strip_prefix("Bearer "))
            .map(|token| Sha256::digest(token.as_bytes()));
        let authorized = provided
            .map(|digest| {
                use subtle::ConstantTimeEq;
                let bytes: [u8; 32] = digest.into();
                bytes.ct_eq(&expected).into()
            })
            .unwrap_or(false);
        if !authorized {
            return ApiError::Unauthorized.into_response();
        }
    }

    let client_ip = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ConnectInfo(address)| address.ip())
        .unwrap_or(IpAddr::V4(Ipv4Addr::LOCALHOST));

    if !state
        .limiter
        .allow(client_ip, state.requests_per_minute)
        .await
    {
        return ApiError::RateLimited.into_response();
    }

    let method = request.method().as_str().to_owned();
    let route = request
        .extensions()
        .get::<axum::extract::MatchedPath>()
        .map(|path| path.as_str().to_owned())
        .unwrap_or_else(|| "unmatched".to_owned());
    let response = next.run(request).await;
    let status = response.status().as_u16().to_string();
    state
        .metrics
        .http_requests
        .with_label_values(&[&method, &route, &status])
        .inc();
    response
}

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
    service: &'static str,
    version: &'static str,
}

fn html_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

async fn ui_index(State(state): State<AppState>) -> impl IntoResponse {
    let workers = sqlx::query_as::<_, (i64, i64, i64)>(
        "SELECT count(*), count(*) FILTER (WHERE last_heartbeat_at >= now() - interval '90 seconds'), count(*) FILTER (WHERE last_heartbeat_at < now() - interval '90 seconds') FROM public.control_plane_workers WHERE revoked_at IS NULL",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or((0, 0, 0));

    let projects: i64 = sqlx::query_scalar("SELECT count(*) FROM public.control_plane_projects")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);

    let db_status = sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.db)
        .await
        .map(|_| "connected")
        .unwrap_or("unavailable");

    let mut provider_rows = String::new();
    let providers = [
        ("neon_postgres", "connected".to_string(), true),
        (
            "aurora_dsql",
            state
                .providers
                .aurora_dsql_endpoint
                .as_ref()
                .map(|_| "configured_no_telemetry".to_string())
                .unwrap_or_else(|| "not_configured".to_string()),
            state.providers.aurora_dsql_configured(),
        ),
        (
            "aurora_postgres",
            state
                .providers
                .aurora_postgres_url
                .as_ref()
                .map(|_| "configured_no_telemetry".to_string())
                .unwrap_or_else(|| "not_configured".to_string()),
            state.providers.aurora_postgres_configured(),
        ),
        (
            "dynamodb",
            state
                .providers
                .dynamodb_table
                .as_ref()
                .map(|_| "configured_no_telemetry".to_string())
                .unwrap_or_else(|| "not_configured".to_string()),
            state.providers.dynamodb_configured(),
        ),
        (
            "opensearch_serverless",
            state
                .providers
                .opensearch_serverless_endpoint
                .as_ref()
                .map(|_| "configured_no_telemetry".to_string())
                .unwrap_or_else(|| "not_configured".to_string()),
            state.providers.opensearch_serverless_configured(),
        ),
        (
            "s3_tables",
            state
                .providers
                .s3_tables_bucket
                .as_ref()
                .map(|_| "configured_no_telemetry".to_string())
                .unwrap_or_else(|| "not_configured".to_string()),
            state.providers.s3_tables_configured(),
        ),
        (
            "s3_vectors",
            state
                .providers
                .s3_vectors_bucket
                .as_ref()
                .map(|_| "configured_no_telemetry".to_string())
                .unwrap_or_else(|| "not_configured".to_string()),
            state.providers.s3_vectors_configured(),
        ),
        (
            "aws_cache",
            state.providers.cache_status().to_string(),
            state.providers.cache_configured(),
        ),
        (
            "aws_s3",
            state.providers.s3_status().to_string(),
            state.providers.s3_configured(),
        ),
        (
            "aws_ec2",
            state.providers.aws_status().to_string(),
            state.providers.aws_configured(),
        ),
    ];
    for (name, status, configured) in providers {
        let badge = if configured { "configured" } else { "off" };
        provider_rows.push_str(&format!(
            "<tr><td>{}</td><td>{}</td><td><span class=\"pill {}\">{}</span></td></tr>",
            html_escape(name),
            html_escape(&status),
            badge,
            badge
        ));
    }

    let body = format!(
        r#"<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>RustCache Control Plane</title>
  <style>
    :root {{ color-scheme: dark; --bg:#090b0e; --card:#12161b; --border:#27303a; --text:#edf2f7; --muted:#9aa7b5; --ok:#7dd3a7; }}
    body {{ margin:0; font-family: ui-sans-serif, system-ui, sans-serif; background:var(--bg); color:var(--text); }}
    main {{ max-width: 980px; margin: 0 auto; padding: 40px 20px; }}
    .muted {{ color:var(--muted); }}
    .grid {{ display:grid; grid-template-columns: repeat(auto-fit,minmax(180px,1fr)); gap:12px; margin: 24px 0; }}
    .card {{ background:var(--card); border:1px solid var(--border); border-radius:12px; padding:16px; }}
    .value {{ font-size:28px; font-weight:600; margin-top:6px; }}
    table {{ width:100%; border-collapse: collapse; background:var(--card); border:1px solid var(--border); border-radius:12px; overflow:hidden; }}
    th, td {{ text-align:left; padding:10px 12px; border-bottom:1px solid var(--border); font-size:14px; }}
    th {{ color:var(--muted); font-weight:500; }}
    .pill {{ padding:2px 8px; border-radius:999px; border:1px solid var(--border); font-size:12px; }}
    .pill.configured {{ color:var(--ok); border-color:#2e5a46; }}
    .pill.off {{ color:var(--muted); }}
    a {{ color:var(--ok); }}
  </style>
</head>
<body>
  <main>
    <p class="muted">RustCache · native Rust renderer</p>
    <h1>Control plane</h1>
    <p class="muted">Server-rendered status page. Admin JSON APIs remain under <code>/api/v1/*</code>.</p>
    <div class="grid">
      <div class="card"><div class="muted">Database</div><div class="value">{db}</div></div>
      <div class="card"><div class="muted">Workers</div><div class="value">{workers}</div></div>
      <div class="card"><div class="muted">Healthy</div><div class="value">{healthy}</div></div>
      <div class="card"><div class="muted">Projects</div><div class="value">{projects}</div></div>
    </div>
    <h2>Providers</h2>
    <table>
      <thead><tr><th>Provider</th><th>Status</th><th>Config</th></tr></thead>
      <tbody>{provider_rows}</tbody>
    </table>
    <p class="muted" style="margin-top:20px">Health: <a href="/health">/health</a> · Ready: <a href="/ready">/ready</a></p>
  </main>
</body>
</html>"#,
        db = html_escape(db_status),
        workers = workers.0,
        healthy = workers.1,
        projects = projects,
        provider_rows = provider_rows,
    );

    Html(body)
}

async fn health() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        service: "rustcache-control-plane",
        version: env!("CARGO_PKG_VERSION"),
    })
}

async fn ready(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    if state.admin_token_hash.is_none() {
        return Err(ApiError::AuthenticationNotConfigured);
    }
    sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.db)
        .await
        .map_err(database_error)?;
    Ok(Json(json!({ "status": "ready", "database": "connected" })))
}

async fn metrics(headers: HeaderMap, State(state): State<AppState>) -> Result<Response, ApiError> {
    require_admin(&headers, &state)?;
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM public.control_plane_workers WHERE revoked_at IS NULL",
    )
    .fetch_one(&state.db)
    .await
    .map_err(database_error)?;
    state.metrics.registered_workers.set(count as f64);

    let encoder = prometheus::TextEncoder::new();
    let mut output = Vec::new();
    encoder
        .encode(&state.metrics.registry.gather(), &mut output)
        .map_err(|error| {
            tracing::error!(error = %error, "prometheus encoding failed");
            ApiError::Internal
        })?;
    let mut response = Response::new(Body::from(output));
    response.headers_mut().insert(
        CONTENT_TYPE,
        HeaderValue::from_static("text/plain; version=0.0.4; charset=utf-8"),
    );
    Ok(response)
}

#[derive(Serialize)]
struct DashboardResponse {
    generated_at: DateTime<Utc>,
    workers: WorkerSummary,
    cache: CacheSummary,
    providers: Vec<ProviderStatus>,
}

#[derive(Serialize)]
struct WorkerSummary {
    registered: i64,
    healthy: i64,
    stale: i64,
}

#[derive(Serialize)]
struct CacheSummary {
    connected: bool,
    hits: Option<u64>,
    misses: Option<u64>,
    hit_ratio: Option<f64>,
    lookup_latency_ms: Option<f64>,
}

#[derive(Serialize)]
struct ProviderStatus {
    name: &'static str,
    configured: bool,
    status: &'static str,
}

async fn dashboard(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<DashboardResponse>, ApiError> {
    require_admin(&headers, &state)?;
    let workers = sqlx::query_as::<_, (i64, i64, i64)>(
        "SELECT count(*), count(*) FILTER (WHERE last_heartbeat_at >= now() - interval '90 seconds'), count(*) FILTER (WHERE last_heartbeat_at < now() - interval '90 seconds') FROM public.control_plane_workers WHERE revoked_at IS NULL",
    )
    .fetch_one(&state.db)
    .await
    .map_err(database_error)?;

    Ok(Json(DashboardResponse {
        generated_at: Utc::now(),
        workers: WorkerSummary {
            registered: workers.0,
            healthy: workers.1,
            stale: workers.2,
        },
        cache: CacheSummary {
            connected: false,
            hits: None,
            misses: None,
            hit_ratio: None,
            lookup_latency_ms: None,
        },
        providers: vec![
            ProviderStatus {
                name: "neon_postgres",
                configured: true,
                status: "connected",
            },
            ProviderStatus {
                name: "aurora_dsql",
                configured: state.providers.aurora_dsql_configured(),
                status: crate::providers::Providers::configured_status(
                    &state.providers.aurora_dsql_endpoint,
                ),
            },
            ProviderStatus {
                name: "aurora_postgres",
                configured: state.providers.aurora_postgres_configured(),
                status: crate::providers::Providers::configured_status(
                    &state.providers.aurora_postgres_url,
                ),
            },
            ProviderStatus {
                name: "dynamodb",
                configured: state.providers.dynamodb_configured(),
                status: crate::providers::Providers::configured_status(
                    &state.providers.dynamodb_table,
                ),
            },
            ProviderStatus {
                name: "opensearch_serverless",
                configured: state.providers.opensearch_serverless_configured(),
                status: crate::providers::Providers::configured_status(
                    &state.providers.opensearch_serverless_endpoint,
                ),
            },
            ProviderStatus {
                name: "s3_tables",
                configured: state.providers.s3_tables_configured(),
                status: crate::providers::Providers::configured_status(
                    &state.providers.s3_tables_bucket,
                ),
            },
            ProviderStatus {
                name: "s3_vectors",
                configured: state.providers.s3_vectors_configured(),
                status: crate::providers::Providers::configured_status(
                    &state.providers.s3_vectors_bucket,
                ),
            },
            ProviderStatus {
                name: "aws_cache",
                configured: state.providers.cache_configured(),
                status: state.providers.cache_status(),
            },
            ProviderStatus {
                name: "aws_s3",
                configured: state.providers.s3_configured(),
                status: state.providers.s3_status(),
            },
            ProviderStatus {
                name: "aws_ec2",
                configured: state.providers.aws_configured(),
                status: state.providers.aws_status(),
            },
        ],
    }))
}

async fn cache_stats(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<Value>, ApiError> {
    require_admin(&headers, &state)?;
    Ok(Json(json!({
        "connected": false,
        "status": state.providers.cache_status(),
        "provider": state.providers.cache.as_deref(),
        "hits": null,
        "misses": null,
        "hit_ratio": null,
        "artifacts": null,
        "read_bytes": null,
        "write_bytes": null,
        "lookup_latency_ms": {"p50": null, "p95": null, "p99": null}
    })))
}

async fn cache_health(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<Value>, ApiError> {
    require_admin(&headers, &state)?;
    Ok(Json(json!({
        "connected": false,
        "status": state.providers.cache_status(),
        "provider": state.providers.cache.as_deref(),
    })))
}

async fn cache_flush(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<StatusCode, ApiError> {
    require_admin(&headers, &state)?;
    state.telemetry.cache_errors.add(1, &[]);
    if state.providers.cache_configured() {
        Err(ApiError::ServiceUnavailable(
            "cache_telemetry_unavailable",
            "The cache backend is configured but no flush client is available; no flush was performed.",
        ))
    } else {
        Err(ApiError::ServiceUnavailable(
            "cache_provider_not_configured",
            "No cache backend is configured; no flush was performed.",
        ))
    }
}

async fn memory_stats(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<Value>, ApiError> {
    require_admin(&headers, &state)?;
    Ok(Json(json!({
        "connected": false,
        "status": state.providers.memory_status(),
        "cpu_percent": null,
        "memory_bytes": null,
        "allocated_bytes": null,
        "active_entries": null,
        "evictions": null,
        "uptime_seconds": null
    })))
}

#[derive(Debug, Deserialize)]
struct Pagination {
    limit: Option<u32>,
    offset: Option<u32>,
}

impl Pagination {
    fn normalized(self) -> Result<(i64, i64), ApiError> {
        let limit = self.limit.unwrap_or(50);
        let offset = self.offset.unwrap_or(0);
        if !(1..=100).contains(&limit) || offset > 1_000_000 {
            return Err(ApiError::InvalidInput(
                "limit must be 1–100 and offset must be at most 1000000.",
            ));
        }
        Ok((i64::from(limit), i64::from(offset)))
    }
}

#[derive(Debug, Serialize, FromRow)]
struct WorkerRecord {
    id: Uuid,
    hostname: String,
    operating_system: String,
    architecture: String,
    rust_version: Option<String>,
    cargo_version: Option<String>,
    compiler_version: Option<String>,
    cache_version: Option<String>,
    cpu_count: Option<i32>,
    memory_bytes: Option<i64>,
    cache_config: Value,
    created_at: DateTime<Utc>,
    last_heartbeat_at: DateTime<Utc>,
    status: String,
}

#[derive(Serialize)]
struct WorkerList {
    items: Vec<WorkerRecord>,
    next_offset: Option<i64>,
}

async fn list_workers(
    headers: HeaderMap,
    State(state): State<AppState>,
    RawQuery(raw_query): RawQuery,
) -> Result<Json<WorkerList>, ApiError> {
    require_admin(&headers, &state)?;
    let pagination = raw_query
        .as_deref()
        .map(serde_urlencoded::from_str::<Pagination>)
        .transpose()
        .map_err(|_| ApiError::InvalidInput("Invalid pagination query parameters."))?
        .unwrap_or(Pagination {
            limit: None,
            offset: None,
        });
    let (limit, offset) = pagination.normalized()?;
    let query = format!(
        "SELECT {WORKER_COLUMNS} FROM public.control_plane_workers WHERE revoked_at IS NULL ORDER BY created_at DESC LIMIT $1 OFFSET $2"
    );
    let items = sqlx::query_as::<_, WorkerRecord>(&query)
        .bind(limit)
        .bind(offset)
        .fetch_all(&state.db)
        .await
        .map_err(database_error)?;
    let next_offset = (items.len() as i64 == limit).then_some(offset + limit);
    Ok(Json(WorkerList { items, next_offset }))
}

#[derive(Deserialize)]
struct RegisterWorkerRequest {
    hostname: String,
    operating_system: String,
    architecture: String,
    rust_version: Option<String>,
    cargo_version: Option<String>,
    compiler_version: Option<String>,
    cache_version: Option<String>,
    cpu_count: Option<i32>,
    memory_bytes: Option<i64>,
    #[serde(default = "empty_cache_config")]
    cache_config: Value,
}

impl RegisterWorkerRequest {
    fn validate(&self) -> Result<(), ApiError> {
        if !valid_hostname(&self.hostname) {
            return Err(ApiError::InvalidInput(
                "hostname must be a valid 1–253 character host name.",
            ));
        }
        if !["linux", "darwin", "windows"].contains(&self.operating_system.as_str()) {
            return Err(ApiError::InvalidInput(
                "operating_system must be linux, darwin, or windows.",
            ));
        }
        if !["x86_64", "aarch64"].contains(&self.architecture.as_str()) {
            return Err(ApiError::InvalidInput(
                "architecture must be x86_64 or aarch64.",
            ));
        }
        validate_optional_text(&self.rust_version, 64)?;
        validate_optional_text(&self.cargo_version, 64)?;
        validate_optional_text(&self.compiler_version, 128)?;
        validate_optional_text(&self.cache_version, 64)?;
        if self
            .cpu_count
            .is_some_and(|value| !(1..=4096).contains(&value))
        {
            return Err(ApiError::InvalidInput(
                "cpu_count must be between 1 and 4096.",
            ));
        }
        if self.memory_bytes.is_some_and(|value| value < 0) {
            return Err(ApiError::InvalidInput("memory_bytes must be non-negative."));
        }
        validate_cache_config(&self.cache_config)
    }
}

#[derive(Serialize)]
struct RegisterWorkerResponse {
    worker: WorkerRecord,
    worker_token: String,
    token_notice: &'static str,
}

async fn register_worker(
    headers: HeaderMap,
    State(state): State<AppState>,
    body: Result<Json<RegisterWorkerRequest>, JsonRejection>,
) -> Result<(StatusCode, Json<RegisterWorkerResponse>), ApiError> {
    require_admin(&headers, &state)?;
    let Json(payload) = body.map_err(|_| ApiError::InvalidJson)?;
    payload.validate()?;
    let worker_token = generate_worker_token();
    let token_hash: [u8; 32] = Sha256::digest(worker_token.as_bytes()).into();
    let mut tx = state.db.begin().await.map_err(database_error)?;
    let query = format!(
        "INSERT INTO public.control_plane_workers (hostname, operating_system, architecture, rust_version, cargo_version, compiler_version, cache_version, cpu_count, memory_bytes, cache_config, token_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING {WORKER_COLUMNS}"
    );
    let worker = sqlx::query_as::<_, WorkerRecord>(&query)
        .bind(&payload.hostname)
        .bind(&payload.operating_system)
        .bind(&payload.architecture)
        .bind(&payload.rust_version)
        .bind(&payload.cargo_version)
        .bind(&payload.compiler_version)
        .bind(&payload.cache_version)
        .bind(payload.cpu_count)
        .bind(payload.memory_bytes)
        .bind(&payload.cache_config)
        .bind(token_hash.as_slice())
        .fetch_one(&mut *tx)
        .await
        .map_err(database_error)?;
    insert_audit(
        &mut tx,
        "admin",
        "admin",
        "worker.register",
        Some(&worker.id.to_string()),
        json!({ "hostname": &worker.hostname, "operating_system": &worker.operating_system, "architecture": &worker.architecture }),
    )
    .await?;
    tx.commit().await.map_err(database_error)?;

    Ok((
        StatusCode::CREATED,
        Json(RegisterWorkerResponse {
            worker,
            worker_token,
            token_notice: "Store this worker token securely. It is returned only once.",
        }),
    ))
}

#[derive(Deserialize, Default)]
struct HeartbeatRequest {
    rust_version: Option<String>,
    cargo_version: Option<String>,
    compiler_version: Option<String>,
    cache_version: Option<String>,
    cpu_count: Option<i32>,
    memory_bytes: Option<i64>,
    cache_config: Option<Value>,
}

impl HeartbeatRequest {
    fn validate(&self) -> Result<(), ApiError> {
        validate_optional_text(&self.rust_version, 64)?;
        validate_optional_text(&self.cargo_version, 64)?;
        validate_optional_text(&self.compiler_version, 128)?;
        validate_optional_text(&self.cache_version, 64)?;
        if self
            .cpu_count
            .is_some_and(|value| !(1..=4096).contains(&value))
        {
            return Err(ApiError::InvalidInput(
                "cpu_count must be between 1 and 4096.",
            ));
        }
        if self.memory_bytes.is_some_and(|value| value < 0) {
            return Err(ApiError::InvalidInput("memory_bytes must be non-negative."));
        }
        if let Some(cache_config) = &self.cache_config {
            validate_cache_config(cache_config)?;
        }
        Ok(())
    }
}

async fn worker_heartbeat(
    headers: HeaderMap,
    State(state): State<AppState>,
    body: Result<Json<HeartbeatRequest>, JsonRejection>,
) -> Result<Json<WorkerRecord>, ApiError> {
    let worker_id = require_worker(&headers, &state).await?;
    let Json(payload) = body.map_err(|_| ApiError::InvalidJson)?;
    payload.validate()?;
    let query = format!(
        "UPDATE public.control_plane_workers SET rust_version = COALESCE($1, rust_version), cargo_version = COALESCE($2, cargo_version), compiler_version = COALESCE($3, compiler_version), cache_version = COALESCE($4, cache_version), cpu_count = COALESCE($5, cpu_count), memory_bytes = COALESCE($6, memory_bytes), cache_config = COALESCE($7, cache_config), last_heartbeat_at = now() WHERE id = $8 AND revoked_at IS NULL RETURNING {WORKER_COLUMNS}"
    );
    let worker = sqlx::query_as::<_, WorkerRecord>(&query)
        .bind(payload.rust_version)
        .bind(payload.cargo_version)
        .bind(payload.compiler_version)
        .bind(payload.cache_version)
        .bind(payload.cpu_count)
        .bind(payload.memory_bytes)
        .bind(payload.cache_config)
        .bind(worker_id)
        .fetch_optional(&state.db)
        .await
        .map_err(database_error)?
        .ok_or(ApiError::Unauthorized)?;
    Ok(Json(worker))
}

async fn rotate_worker_token(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(worker_id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    require_admin(&headers, &state)?;
    let worker_id = parse_worker_id(&worker_id)?;
    let token = generate_worker_token();
    let digest: [u8; 32] = Sha256::digest(token.as_bytes()).into();
    let mut tx = state.db.begin().await.map_err(database_error)?;
    let result = sqlx::query("UPDATE public.control_plane_workers SET token_hash = $1 WHERE id = $2 AND revoked_at IS NULL")
        .bind(digest.as_slice())
        .bind(worker_id)
        .execute(&mut *tx)
        .await
        .map_err(database_error)?;
    if result.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    insert_audit(
        &mut tx,
        "admin",
        "admin",
        "worker.token.rotate",
        Some(&worker_id.to_string()),
        json!({}),
    )
    .await?;
    tx.commit().await.map_err(database_error)?;
    Ok(Json(
        json!({ "worker_id": worker_id, "worker_token": token, "token_notice": "Store this worker token securely. It is returned only once." }),
    ))
}

async fn revoke_worker(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(worker_id): Path<String>,
) -> Result<StatusCode, ApiError> {
    require_admin(&headers, &state)?;
    let worker_id = parse_worker_id(&worker_id)?;
    let mut tx = state.db.begin().await.map_err(database_error)?;
    let result = sqlx::query("UPDATE public.control_plane_workers SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL")
        .bind(worker_id)
        .execute(&mut *tx)
        .await
        .map_err(database_error)?;
    if result.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    insert_audit(
        &mut tx,
        "admin",
        "admin",
        "worker.revoke",
        Some(&worker_id.to_string()),
        json!({}),
    )
    .await?;
    tx.commit().await.map_err(database_error)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize, FromRow)]
struct AuditEvent {
    id: Uuid,
    actor_type: String,
    actor_id: String,
    action: String,
    target_id: Option<String>,
    metadata: Value,
    created_at: DateTime<Utc>,
}

#[derive(Serialize)]
struct EventList {
    items: Vec<AuditEvent>,
    next_offset: Option<i64>,
}

async fn events(
    headers: HeaderMap,
    State(state): State<AppState>,
    RawQuery(raw_query): RawQuery,
) -> Result<Json<EventList>, ApiError> {
    require_admin(&headers, &state)?;
    let pagination = raw_query
        .as_deref()
        .map(serde_urlencoded::from_str::<Pagination>)
        .transpose()
        .map_err(|_| ApiError::InvalidInput("Invalid pagination query parameters."))?
        .unwrap_or(Pagination {
            limit: None,
            offset: None,
        });
    let (limit, offset) = pagination.normalized()?;
    let items = sqlx::query_as::<_, AuditEvent>(
        "SELECT id, actor_type, actor_id, action, target_id, metadata, created_at FROM public.control_plane_audit_events ORDER BY created_at DESC LIMIT $1 OFFSET $2",
    )
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await
    .map_err(database_error)?;
    let next_offset = (items.len() as i64 == limit).then_some(offset + limit);
    Ok(Json(EventList { items, next_offset }))
}

async fn storage_status(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<Value>, ApiError> {
    require_admin(&headers, &state)?;
    Ok(Json(json!({
        "connected": false,
        "tiers": [
            { "name": "L0", "provider": "worker_local_disk", "status": "not_configured", "bytes_used": null },
            { "name": "L1", "provider": "aws_elasticache", "status": state.providers.cache_status(), "bytes_used": null },
            { "name": "L2", "provider": "aws_s3", "status": state.providers.s3_status(), "bytes_used": null }
        ]
    })))
}

async fn aws_instances(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<Value>, ApiError> {
    require_admin(&headers, &state)?;
    Ok(Json(json!({
        "connected": false,
        "status": state.providers.aws_status(),
        "instances": [],
        "region": state.providers.aws_region(),
        "source": "dashboard_oidc_inventory"
    })))
}

async fn integrations(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<Value>, ApiError> {
    require_admin(&headers, &state)?;
    let configured = |name: &str, value: bool| {
        if value {
            format!("{name} · configured, no telemetry")
        } else {
            name.to_owned()
        }
    };
    Ok(Json(json!({
        "items": [
            { "name": "neon_postgres", "connected": true, "purpose": "Control-plane metadata and worker registry" },
            { "name": "aurora_dsql", "connected": false, "status": crate::providers::Providers::configured_status(&state.providers.aurora_dsql_endpoint), "purpose": configured("Amazon Aurora DSQL", state.providers.aurora_dsql_configured()) },
            { "name": "aurora_postgres", "connected": false, "status": crate::providers::Providers::configured_status(&state.providers.aurora_postgres_url), "purpose": configured("Amazon Aurora PostgreSQL", state.providers.aurora_postgres_configured()) },
            { "name": "dynamodb", "connected": false, "status": crate::providers::Providers::configured_status(&state.providers.dynamodb_table), "purpose": configured("Amazon DynamoDB", state.providers.dynamodb_configured()) },
            { "name": "opensearch_serverless", "connected": false, "status": crate::providers::Providers::configured_status(&state.providers.opensearch_serverless_endpoint), "purpose": configured("Amazon OpenSearch Serverless", state.providers.opensearch_serverless_configured()) },
            { "name": "s3_tables", "connected": false, "status": crate::providers::Providers::configured_status(&state.providers.s3_tables_bucket), "purpose": configured("Amazon S3 Tables", state.providers.s3_tables_configured()) },
            { "name": "s3_vectors", "connected": false, "status": crate::providers::Providers::configured_status(&state.providers.s3_vectors_bucket), "purpose": configured("Amazon S3 Vectors", state.providers.s3_vectors_configured()) },
            { "name": "aws_ec2", "connected": false, "status": state.providers.aws_status(), "purpose": if state.providers.aws_configured() { "Worker infrastructure inventory · configured via OIDC" } else { "Worker infrastructure inventory" } },
            { "name": "aws_elasticache", "connected": false, "status": state.providers.cache_status(), "purpose": if state.providers.cache_configured() { "Shared artifact cache · configured, no telemetry" } else { "Shared artifact cache" } },
            { "name": "aws_s3", "connected": false, "status": state.providers.s3_status(), "purpose": if state.providers.s3_configured() { "Durable artifact storage · configured via OIDC" } else { "Durable artifact storage" } }
        ]
    })))
}

#[derive(Debug, Serialize, FromRow)]
struct ProjectRecord {
    id: Uuid,
    name: String,
    slug: String,
    storage_provider: String,
    storage_bucket: Option<String>,
    storage_prefix: String,
    storage_region: Option<String>,
    storage_endpoint: Option<String>,
    cache_key_prefix: String,
    lifecycle_days: Option<i32>,
    metadata: Value,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
struct ProjectList {
    items: Vec<ProjectRecord>,
    next_offset: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct CreateProjectRequest {
    name: String,
    slug: String,
    #[serde(default = "default_storage_provider")]
    storage_provider: String,
    storage_bucket: Option<String>,
    #[serde(default)]
    storage_prefix: String,
    storage_region: Option<String>,
    storage_endpoint: Option<String>,
    #[serde(default)]
    cache_key_prefix: String,
    lifecycle_days: Option<i32>,
    #[serde(default = "empty_json_object")]
    metadata: Value,
}

fn default_storage_provider() -> String {
    "none".to_owned()
}

fn empty_json_object() -> Value {
    json!({})
}

impl CreateProjectRequest {
    fn validate(&self) -> Result<(), ApiError> {
        let name = self.name.trim();
        if name.is_empty() || name.len() > 128 {
            return Err(ApiError::InvalidInput("name must be 1-128 characters."));
        }
        if !valid_slug(&self.slug) {
            return Err(ApiError::InvalidInput(
                "slug must be lowercase letters, numbers, and hyphens (3-64 chars).",
            ));
        }
        if !["none", "s3", "r2", "gcs", "azure_blob", "local"]
            .contains(&self.storage_provider.as_str())
        {
            return Err(ApiError::InvalidInput("storage_provider is not supported."));
        }
        validate_optional_text(&self.storage_bucket, 128)?;
        validate_optional_text(&self.storage_region, 64)?;
        validate_optional_text(&self.storage_endpoint, 256)?;
        if self.storage_prefix.len() > 256 || self.cache_key_prefix.len() > 128 {
            return Err(ApiError::InvalidInput(
                "storage prefix values are too long.",
            ));
        }
        if self
            .lifecycle_days
            .is_some_and(|value| !(1..=3650).contains(&value))
        {
            return Err(ApiError::InvalidInput(
                "lifecycle_days must be between 1 and 3650.",
            ));
        }
        validate_cache_config(&self.metadata)?;
        Ok(())
    }
}

fn valid_slug(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() < 3 || bytes.len() > 64 {
        return false;
    }
    bytes
        .iter()
        .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || *byte == b'-')
        && !value.starts_with('-')
        && !value.ends_with('-')
}

async fn list_projects(
    headers: HeaderMap,
    State(state): State<AppState>,
    RawQuery(raw_query): RawQuery,
) -> Result<Json<ProjectList>, ApiError> {
    require_admin(&headers, &state)?;
    let pagination = raw_query
        .as_deref()
        .map(serde_urlencoded::from_str::<Pagination>)
        .transpose()
        .map_err(|_| ApiError::InvalidInput("Invalid pagination query parameters."))?
        .unwrap_or(Pagination {
            limit: None,
            offset: None,
        });
    let (limit, offset) = pagination.normalized()?;
    let items = sqlx::query_as::<_, ProjectRecord>(
        "SELECT id, name, slug, storage_provider, storage_bucket, storage_prefix, storage_region, storage_endpoint, cache_key_prefix, lifecycle_days, metadata, created_at, updated_at FROM public.control_plane_projects ORDER BY created_at DESC LIMIT $1 OFFSET $2",
    )
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await
    .map_err(database_error)?;
    let next_offset = (items.len() as i64 == limit).then_some(offset + limit);
    Ok(Json(ProjectList { items, next_offset }))
}

async fn create_project(
    headers: HeaderMap,
    State(state): State<AppState>,
    payload: Result<Json<CreateProjectRequest>, JsonRejection>,
) -> Result<(StatusCode, Json<ProjectRecord>), ApiError> {
    require_admin(&headers, &state)?;
    let payload = payload.map_err(|_| ApiError::InvalidJson)?.0;
    payload.validate()?;
    let record = sqlx::query_as::<_, ProjectRecord>(
        "INSERT INTO public.control_plane_projects (name, slug, storage_provider, storage_bucket, storage_prefix, storage_region, storage_endpoint, cache_key_prefix, lifecycle_days, metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, name, slug, storage_provider, storage_bucket, storage_prefix, storage_region, storage_endpoint, cache_key_prefix, lifecycle_days, metadata, created_at, updated_at",
    )
    .bind(payload.name.trim())
    .bind(&payload.slug)
    .bind(&payload.storage_provider)
    .bind(payload.storage_bucket.as_deref())
    .bind(&payload.storage_prefix)
    .bind(payload.storage_region.as_deref())
    .bind(payload.storage_endpoint.as_deref())
    .bind(&payload.cache_key_prefix)
    .bind(payload.lifecycle_days)
    .bind(&payload.metadata)
    .fetch_one(&state.db)
    .await
    .map_err(database_error)?;

    let mut tx = state.db.begin().await.map_err(database_error)?;
    insert_audit(
        &mut tx,
        "admin",
        "dashboard",
        "project.created",
        Some(&record.id.to_string()),
        json!({"slug": record.slug, "storage_provider": record.storage_provider}),
    )
    .await?;
    tx.commit().await.map_err(database_error)?;
    Ok((StatusCode::CREATED, Json(record)))
}

async fn delete_project(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(project_id): Path<String>,
) -> Result<StatusCode, ApiError> {
    require_admin(&headers, &state)?;
    let project_id = parse_worker_id(&project_id)?; // UUID format validation
    let deleted = sqlx::query("DELETE FROM public.control_plane_projects WHERE id = $1")
        .bind(project_id)
        .execute(&state.db)
        .await
        .map_err(database_error)?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    let mut tx = state.db.begin().await.map_err(database_error)?;
    insert_audit(
        &mut tx,
        "admin",
        "dashboard",
        "project.deleted",
        Some(&project_id.to_string()),
        json!({}),
    )
    .await?;
    tx.commit().await.map_err(database_error)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn insert_audit(
    tx: &mut Transaction<'_, Postgres>,
    actor_type: &str,
    actor_id: &str,
    action: &str,
    target_id: Option<&str>,
    metadata: Value,
) -> Result<(), ApiError> {
    sqlx::query("INSERT INTO public.control_plane_audit_events (actor_type, actor_id, action, target_id, metadata) VALUES ($1,$2,$3,$4,$5)")
        .bind(actor_type)
        .bind(actor_id)
        .bind(action)
        .bind(target_id)
        .bind(metadata)
        .execute(&mut **tx)
        .await
        .map_err(database_error)?;
    Ok(())
}

fn empty_cache_config() -> Value {
    json!({})
}

fn parse_worker_id(value: &str) -> Result<Uuid, ApiError> {
    Uuid::parse_str(value).map_err(|_| ApiError::InvalidInput("worker_id must be a UUID."))
}

fn generate_worker_token() -> String {
    format!("rcw_{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

fn valid_hostname(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 253
        && value.is_ascii()
        && !value.starts_with('.')
        && !value.ends_with('.')
        && !value.contains("..")
        && value.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && label
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
                && label
                    .as_bytes()
                    .first()
                    .is_some_and(u8::is_ascii_alphanumeric)
                && label
                    .as_bytes()
                    .last()
                    .is_some_and(u8::is_ascii_alphanumeric)
        })
}

fn validate_optional_text(value: &Option<String>, max_len: usize) -> Result<(), ApiError> {
    if value
        .as_ref()
        .is_some_and(|text| text.is_empty() || text.len() > max_len || !text.is_ascii())
    {
        return Err(ApiError::InvalidInput(
            "Version fields must be non-empty ASCII strings within their documented limits.",
        ));
    }
    Ok(())
}

fn contains_secret_key(value: &Value) -> bool {
    const FORBIDDEN: [&str; 5] = ["secret", "token", "password", "credential", "private_key"];
    match value {
        Value::Object(object) => object.iter().any(|(key, value)| {
            FORBIDDEN
                .iter()
                .any(|part| key.to_ascii_lowercase().contains(part))
                || contains_secret_key(value)
        }),
        Value::Array(values) => values.iter().any(contains_secret_key),
        _ => false,
    }
}

fn validate_cache_config(value: &Value) -> Result<(), ApiError> {
    let Some(object) = value.as_object() else {
        return Err(ApiError::InvalidInput(
            "cache_config must be a JSON object.",
        ));
    };
    if object.len() > 32 || serde_json::to_vec(value).map_or(true, |bytes| bytes.len() > 8_192) {
        return Err(ApiError::InvalidInput(
            "cache_config exceeds the supported size.",
        ));
    }
    if contains_secret_key(value) {
        return Err(ApiError::InvalidInput(
            "cache_config must not contain credentials or secret fields.",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_hostnames() {
        assert!(valid_hostname("builder-01.internal"));
        assert!(!valid_hostname("-builder.example"));
        assert!(!valid_hostname("worker..internal"));
        assert!(!valid_hostname("worker name"));
    }

    #[test]
    fn rejects_secret_like_cache_configuration_fields() {
        assert!(validate_cache_config(&json!({ "chain": ["disk", "s3"] })).is_ok());
        assert!(validate_cache_config(&json!({ "redis_password": "never-store" })).is_err());
        assert!(validate_cache_config(&json!({ "redis": { "password": "never-store" } })).is_err());
        assert!(validate_cache_config(&json!(["disk"])).is_err());
    }

    #[test]
    fn pagination_is_bounded() {
        assert!(
            Pagination {
                limit: Some(100),
                offset: Some(1_000_000)
            }
            .normalized()
            .is_ok()
        );
        assert!(
            Pagination {
                limit: Some(101),
                offset: Some(0)
            }
            .normalized()
            .is_err()
        );
    }

    #[test]
    fn worker_tokens_have_expected_prefix_and_entropy_length() {
        let token = generate_worker_token();
        assert!(token.starts_with("rcw_"));
        assert_eq!(token.len(), 68);
    }

    fn test_state(admin_token: Option<&str>, requests_per_minute: u32) -> AppState {
        let db = sqlx::postgres::PgPoolOptions::new()
            .acquire_timeout(std::time::Duration::from_millis(200))
            .connect_lazy("postgres://user:pass@localhost/database")
            .expect("valid lazy pool URL");
        AppState::new(db, admin_token, None, requests_per_minute)
    }

    fn test_state_with_providers(
        admin_token: Option<&str>,
        requests_per_minute: u32,
        providers: crate::providers::Providers,
    ) -> AppState {
        let db = sqlx::postgres::PgPoolOptions::new()
            .acquire_timeout(std::time::Duration::from_millis(200))
            .connect_lazy("postgres://user:pass@localhost/database")
            .expect("valid lazy pool URL");
        AppState::with_providers(db, admin_token, None, requests_per_minute, providers)
    }

    #[tokio::test]
    async fn health_route_is_public() {
        use tower::ServiceExt;

        let app = router(test_state(None, 300));
        let request = axum::http::Request::builder()
            .uri("/health")
            .body(Body::empty())
            .unwrap();
        let response = app.oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn rachce_token_blocks_unauthorized_requests() {
        use tower::ServiceExt;

        let db = sqlx::postgres::PgPoolOptions::new()
            .acquire_timeout(std::time::Duration::from_millis(200))
            .connect_lazy("postgres://user:pass@localhost/database")
            .expect("valid lazy pool URL");
        let app = router(AppState::new(db, None, Some("secret-rachce-token"), 300));

        let request = axum::http::Request::builder()
            .uri("/health")
            .body(Body::empty())
            .unwrap();
        let response = app.clone().oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);

        let request = axum::http::Request::builder()
            .uri("/health")
            .header("authorization", "Bearer secret-rachce-token")
            .body(Body::empty())
            .unwrap();
        let response = app.oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn ui_route_renders_native_html() {
        use tower::ServiceExt;

        let app = router(test_state(None, 300));
        let request = axum::http::Request::builder()
            .uri("/")
            .body(Body::empty())
            .unwrap();
        let response = app.oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(response.into_body(), 32_768)
            .await
            .unwrap();
        let body = String::from_utf8(bytes.to_vec()).unwrap();
        assert!(body.contains("RustCache Control Plane"));
        assert!(body.contains("native Rust renderer"));
    }

    #[tokio::test]
    async fn admin_route_rejects_missing_credentials_before_database_access() {
        use tower::ServiceExt;

        let app = router(test_state(
            Some("a-random-32-byte-minimum-admin-token-value"),
            300,
        ));
        let request = axum::http::Request::builder()
            .uri("/api/v1/workers")
            .body(Body::empty())
            .unwrap();
        let response = app.oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn cache_flush_fails_closed_when_provider_is_unavailable() {
        use tower::ServiceExt;

        let token = "a-random-32-byte-minimum-admin-token-value";
        let app = router(test_state(Some(token), 300));
        let request = axum::http::Request::builder()
            .method("POST")
            .uri("/api/v1/cache/flush")
            .header("authorization", format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        let response = app.oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        let bytes = axum::body::to_bytes(response.into_body(), 4_096)
            .await
            .unwrap();
        let value: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(value["error"]["code"], "cache_provider_not_configured");
    }

    #[tokio::test]
    async fn cache_stats_report_configured_provider_without_fake_telemetry() {
        use tower::ServiceExt;

        let token = "a-random-32-byte-minimum-admin-token-value";
        let app = router(test_state_with_providers(
            Some(token),
            300,
            crate::providers::Providers {
                cache: Some("redis".to_owned()),
                memory_server: Some("memory-server".to_owned()),
                s3_bucket: Some("bucket".to_owned()),
                aws_region: Some("us-east-1".to_owned()),
                aws_role_arn: Some("arn:aws:iam::123456789012:role/example".to_owned()),
                ..Default::default()
            },
        ));
        let request = axum::http::Request::builder()
            .uri("/api/v1/cache/stats")
            .header("authorization", format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        let response = app.oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(response.into_body(), 8_192)
            .await
            .unwrap();
        let value: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(value["connected"], false);
        assert_eq!(value["status"], "configured_no_telemetry");
        assert_eq!(value["provider"], "redis");
        assert!(value["hits"].is_null());
        assert!(value["lookup_latency_ms"]["p95"].is_null());
    }

    #[tokio::test]
    async fn configured_cache_flush_fails_closed_without_client() {
        use tower::ServiceExt;

        let token = "a-random-32-byte-minimum-admin-token-value";
        let app = router(test_state_with_providers(
            Some(token),
            300,
            crate::providers::Providers {
                cache: Some("redis".to_owned()),
                ..Default::default()
            },
        ));
        let request = axum::http::Request::builder()
            .method("POST")
            .uri("/api/v1/cache/flush")
            .header("authorization", format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        let response = app.oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        let bytes = axum::body::to_bytes(response.into_body(), 4_096)
            .await
            .unwrap();
        let value: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(value["error"]["code"], "cache_telemetry_unavailable");
    }

    #[tokio::test]
    async fn integrations_report_configured_data_services() {
        use tower::ServiceExt;

        let token = "a-random-32-byte-minimum-admin-token-value";
        let app = router(test_state_with_providers(
            Some(token),
            300,
            crate::providers::Providers {
                aurora_dsql_endpoint: Some("dsql.example".to_owned()),
                aurora_postgres_url: Some("postgres://example".to_owned()),
                dynamodb_table: Some("rustcache".to_owned()),
                opensearch_serverless_endpoint: Some("https://search.example".to_owned()),
                s3_tables_bucket: Some("tables-bucket".to_owned()),
                s3_vectors_bucket: Some("vectors-bucket".to_owned()),
                ..Default::default()
            },
        ));
        let request = axum::http::Request::builder()
            .uri("/api/v1/integrations")
            .header("authorization", format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        let response = app.oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(response.into_body(), 16_384)
            .await
            .unwrap();
        let value: Value = serde_json::from_slice(&bytes).unwrap();
        let items = value["items"].as_array().unwrap();
        assert!(items.iter().any(|item| {
            item["name"] == "aurora_dsql" && item["status"] == "configured_no_telemetry"
        }));
        assert!(items.iter().any(|item| {
            item["name"] == "s3_vectors" && item["status"] == "configured_no_telemetry"
        }));
        assert!(
            items
                .iter()
                .any(|item| { item["name"] == "dynamodb" && item["connected"] == false })
        );
    }

    #[tokio::test]
    async fn request_rate_limit_returns_structured_429() {
        use tower::ServiceExt;

        let app = router(test_state(None, 1));
        let request = || {
            axum::http::Request::builder()
                .uri("/health")
                .body(Body::empty())
                .unwrap()
        };
        assert_eq!(
            app.clone().oneshot(request()).await.unwrap().status(),
            StatusCode::OK
        );
        let response = app.oneshot(request()).await.unwrap();
        assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
    }
}
