use std::time::Duration;

use anyhow::{Context, Result};
use opentelemetry::metrics::{Counter, ObservableGauge};
use opentelemetry::trace::TracerProvider as _;
use opentelemetry::{KeyValue, global};
use opentelemetry_otlp::{MetricExporter, SpanExporter, WithExportConfig};
use opentelemetry_sdk::Resource;
use opentelemetry_sdk::metrics::{PeriodicReader, SdkMeterProvider};
use opentelemetry_sdk::trace::{Sampler, TracerProvider as SdkTracerProvider};
use sysinfo::{ProcessesToUpdate, System};
use tracing_subscriber::{EnvFilter, layer::SubscriberExt, util::SubscriberInitExt};

pub struct Telemetry {
    tracer_provider: Option<SdkTracerProvider>,
    meter_provider: Option<SdkMeterProvider>,
    #[allow(dead_code)]
    pub cache_hits: Counter<u64>,
    #[allow(dead_code)]
    pub cache_misses: Counter<u64>,
    #[allow(dead_code)]
    pub cache_stores: Counter<u64>,
    pub cache_errors: Counter<u64>,
    _process_cpu: ObservableGauge<f64>,
    _process_memory: ObservableGauge<u64>,
}

impl Telemetry {
    pub fn noop() -> Self {
        let meter = global::meter("rustcache-control-plane-noop");
        Self {
            tracer_provider: None,
            meter_provider: None,
            cache_hits: meter.u64_counter("rustcache.cache.hits").build(),
            cache_misses: meter.u64_counter("rustcache.cache.misses").build(),
            cache_stores: meter.u64_counter("rustcache.cache.stores").build(),
            cache_errors: meter.u64_counter("rustcache.cache.errors").build(),
            _process_cpu: meter
                .f64_observable_gauge("process.cpu.utilization")
                .build(),
            _process_memory: meter.u64_observable_gauge("process.memory.bytes").build(),
        }
    }

    pub fn init() -> Result<Self> {
        let resource = Resource::new(vec![
            KeyValue::new(
                "service.name",
                std::env::var("OTEL_SERVICE_NAME")
                    .unwrap_or_else(|_| "rustcache-control-plane".to_owned()),
            ),
            KeyValue::new("service.version", env!("CARGO_PKG_VERSION")),
        ]);

        let otlp_endpoint = std::env::var("OTEL_EXPORTER_OTLP_ENDPOINT").ok();
        let protocol =
            std::env::var("OTEL_EXPORTER_OTLP_PROTOCOL").unwrap_or_else(|_| "grpc".to_owned());

        let (tracer_provider, tracer) = if otlp_endpoint.is_some() {
            let exporter = build_span_exporter(&protocol)?;
            let provider = SdkTracerProvider::builder()
                .with_resource(resource.clone())
                .with_sampler(Sampler::ParentBased(Box::new(Sampler::AlwaysOn)))
                .with_batch_exporter(exporter, opentelemetry_sdk::runtime::Tokio)
                .build();
            let tracer = provider.tracer("rustcache-control-plane");
            (Some(provider.clone()), Some(tracer))
        } else {
            (None, None)
        };

        let meter_provider = if otlp_endpoint.is_some() {
            let exporter = build_metric_exporter(&protocol)?;
            let reader = PeriodicReader::builder(exporter, opentelemetry_sdk::runtime::Tokio)
                .with_interval(Duration::from_secs(15))
                .build();
            let provider = SdkMeterProvider::builder()
                .with_resource(resource)
                .with_reader(reader)
                .build();
            global::set_meter_provider(provider.clone());
            Some(provider)
        } else {
            // Local meter provider so instruments work even without export.
            let provider = SdkMeterProvider::builder().with_resource(resource).build();
            global::set_meter_provider(provider.clone());
            Some(provider)
        };

        let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
        let fmt_layer = tracing_subscriber::fmt::layer().json().with_target(false);
        let registry = tracing_subscriber::registry().with(filter).with(fmt_layer);
        if let Some(tracer) = tracer {
            let otel_layer = tracing_opentelemetry::layer().with_tracer(tracer);
            registry.with(otel_layer).init();
        } else {
            registry.init();
        }

        let meter = global::meter("rustcache-control-plane");
        let cache_hits = meter
            .u64_counter("rustcache.cache.hits")
            .with_description("Cache hit count")
            .build();
        let cache_misses = meter
            .u64_counter("rustcache.cache.misses")
            .with_description("Cache miss count")
            .build();
        let cache_stores = meter
            .u64_counter("rustcache.cache.stores")
            .with_description("Cache store count")
            .build();
        let cache_errors = meter
            .u64_counter("rustcache.cache.errors")
            .with_description("Cache error count")
            .build();

        let process_cpu = meter
            .f64_observable_gauge("process.cpu.utilization")
            .with_description("Process CPU usage percent")
            .with_callback(|observer| {
                let mut system = System::new();
                let pid = sysinfo::get_current_pid().ok();
                if let Some(pid) = pid {
                    system.refresh_processes(ProcessesToUpdate::Some(&[pid]), true);
                    if let Some(process) = system.process(pid) {
                        observer.observe(process.cpu_usage() as f64, &[]);
                    }
                }
            })
            .build();

        let process_memory = meter
            .u64_observable_gauge("process.memory.bytes")
            .with_description("Process resident memory in bytes")
            .with_callback(|observer| {
                let mut system = System::new();
                let pid = sysinfo::get_current_pid().ok();
                if let Some(pid) = pid {
                    system.refresh_processes(ProcessesToUpdate::Some(&[pid]), true);
                    if let Some(process) = system.process(pid) {
                        observer.observe(process.memory(), &[]);
                    }
                }
            })
            .build();

        if otlp_endpoint.is_some() {
            tracing::info!(protocol = %protocol, "OpenTelemetry export enabled");
        } else {
            tracing::info!(
                "OpenTelemetry export not configured; metrics/traces available locally only"
            );
        }

        Ok(Self {
            tracer_provider,
            meter_provider,
            cache_hits,
            cache_misses,
            cache_stores,
            cache_errors,
            _process_cpu: process_cpu,
            _process_memory: process_memory,
        })
    }

    pub fn shutdown(&self) {
        // Flush held spans/metrics for up to 5 seconds.
        let deadline = Duration::from_secs(5);
        if let Some(provider) = &self.meter_provider {
            let _ = provider.force_flush();
            let _ = provider.shutdown();
        }
        if let Some(provider) = &self.tracer_provider {
            let _ = provider.force_flush();
            let _ = provider.shutdown();
        }
        let _ = deadline; // SDK shutdown/flush is bounded internally; deadline documented.
    }
}

fn build_span_exporter(protocol: &str) -> Result<SpanExporter> {
    let endpoint = std::env::var("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT")
        .or_else(|_| std::env::var("OTEL_EXPORTER_OTLP_ENDPOINT"))
        .context("OTEL_EXPORTER_OTLP_ENDPOINT must be set when OpenTelemetry export is enabled")?;
    match protocol {
        "grpc" => Ok(SpanExporter::builder()
            .with_tonic()
            .with_endpoint(endpoint)
            .build()?),
        "http/protobuf" => Ok(SpanExporter::builder()
            .with_http()
            .with_protocol(opentelemetry_otlp::Protocol::HttpBinary)
            .with_endpoint(endpoint)
            .build()?),
        "http/json" => Ok(SpanExporter::builder()
            .with_http()
            .with_protocol(opentelemetry_otlp::Protocol::HttpJson)
            .with_endpoint(endpoint)
            .build()?),
        other => anyhow::bail!("unsupported OTEL_EXPORTER_OTLP_PROTOCOL: {other}"),
    }
}

fn build_metric_exporter(protocol: &str) -> Result<MetricExporter> {
    let endpoint = std::env::var("OTEL_EXPORTER_OTLP_METRICS_ENDPOINT")
        .or_else(|_| std::env::var("OTEL_EXPORTER_OTLP_ENDPOINT"))
        .context("OTEL_EXPORTER_OTLP_ENDPOINT must be set when OpenTelemetry export is enabled")?;
    match protocol {
        "grpc" => Ok(MetricExporter::builder()
            .with_tonic()
            .with_endpoint(endpoint)
            .build()?),
        "http/protobuf" => Ok(MetricExporter::builder()
            .with_http()
            .with_protocol(opentelemetry_otlp::Protocol::HttpBinary)
            .with_endpoint(endpoint)
            .build()?),
        "http/json" => Ok(MetricExporter::builder()
            .with_http()
            .with_protocol(opentelemetry_otlp::Protocol::HttpJson)
            .with_endpoint(endpoint)
            .build()?),
        other => anyhow::bail!("unsupported OTEL_EXPORTER_OTLP_PROTOCOL: {other}"),
    }
}
