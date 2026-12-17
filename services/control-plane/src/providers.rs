//! Environment-driven provider configuration.
//!
//! The control plane reports which backends are configured and refuses to invent
//! metrics for backends it cannot observe. Actual cache/EC2/ElastiCache telemetry
//! is collected by the dashboard's server-side Vercel OIDC provider.

use std::env;

#[derive(Clone, Debug, Default)]
pub struct Providers {
    pub cache: Option<String>,
    pub memory_server: Option<String>,
    pub s3_bucket: Option<String>,
    #[allow(dead_code)]
    pub s3_endpoint: Option<String>,
    #[allow(dead_code)]
    pub s3_region: Option<String>,
    #[allow(dead_code)]
    pub s3_force_path_style: bool,
    pub aws_region: Option<String>,
    pub aws_role_arn: Option<String>,
    pub aurora_dsql_endpoint: Option<String>,
    pub aurora_postgres_url: Option<String>,
    pub dynamodb_table: Option<String>,
    pub opensearch_serverless_endpoint: Option<String>,
    pub s3_tables_bucket: Option<String>,
    pub s3_vectors_bucket: Option<String>,
}

impl Providers {
    pub fn from_env() -> Self {
        Self {
            cache: non_empty("RUSTCACHE_CACHE_PROVIDER"),
            memory_server: non_empty("RUSTCACHE_MEMORY_SERVER"),
            s3_bucket: non_empty("S3_BUCKET_NAME"),
            s3_endpoint: non_empty("S3_ENDPOINT"),
            s3_region: non_empty("S3_REGION").or_else(|| non_empty("AWS_REGION")),
            s3_force_path_style: non_empty("S3_FORCE_PATH_STYLE")
                .map(|value| value == "true" || value == "1")
                .unwrap_or(false),
            aws_region: non_empty("AWS_REGION"),
            aws_role_arn: non_empty("AWS_ROLE_ARN"),
            aurora_dsql_endpoint: non_empty("AURORA_DSQL_ENDPOINT"),
            aurora_postgres_url: non_empty("AURORA_POSTGRES_URL"),
            dynamodb_table: non_empty("DYNAMODB_TABLE"),
            opensearch_serverless_endpoint: non_empty("OPENSEARCH_SERVERLESS_ENDPOINT"),
            s3_tables_bucket: non_empty("S3_TABLES_BUCKET"),
            s3_vectors_bucket: non_empty("S3_VECTORS_BUCKET"),
        }
    }

    pub fn cache_configured(&self) -> bool {
        self.cache.is_some()
    }

    pub fn s3_configured(&self) -> bool {
        self.s3_bucket.is_some()
    }

    pub fn aws_configured(&self) -> bool {
        self.aws_role_arn.is_some()
    }

    pub fn aws_region(&self) -> Option<&str> {
        self.aws_region.as_deref()
    }

    pub fn cache_status(&self) -> &'static str {
        if self.cache_configured() {
            "configured_no_telemetry"
        } else {
            "not_configured"
        }
    }

    pub fn memory_status(&self) -> &'static str {
        if self.memory_server.is_some() {
            "configured_no_telemetry"
        } else {
            "not_configured"
        }
    }

    pub fn s3_status(&self) -> &'static str {
        if self.s3_configured() {
            "configured_no_telemetry"
        } else {
            "not_configured"
        }
    }

    pub fn aws_status(&self) -> &'static str {
        if self.aws_configured() {
            "configured_no_telemetry"
        } else {
            "not_configured"
        }
    }

    pub fn configured_status(value: &Option<String>) -> &'static str {
        if value.is_some() {
            "configured_no_telemetry"
        } else {
            "not_configured"
        }
    }

    pub fn aurora_dsql_configured(&self) -> bool {
        self.aurora_dsql_endpoint.is_some()
    }

    pub fn aurora_postgres_configured(&self) -> bool {
        self.aurora_postgres_url.is_some()
    }

    pub fn dynamodb_configured(&self) -> bool {
        self.dynamodb_table.is_some()
    }

    pub fn opensearch_serverless_configured(&self) -> bool {
        self.opensearch_serverless_endpoint.is_some()
    }

    pub fn s3_tables_configured(&self) -> bool {
        self.s3_tables_bucket.is_some()
    }

    pub fn s3_vectors_configured(&self) -> bool {
        self.s3_vectors_bucket.is_some()
    }
}

fn non_empty(name: &str) -> Option<String> {
    env::var(name)
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn statuses_are_honest_when_unconfigured() {
        let providers = Providers::default();
        assert_eq!(providers.cache_status(), "not_configured");
        assert_eq!(providers.memory_status(), "not_configured");
        assert_eq!(providers.s3_status(), "not_configured");
        assert_eq!(providers.aws_status(), "not_configured");
    }

    #[test]
    fn configured_providers_do_not_claim_telemetry() {
        let providers = Providers {
            cache: Some("redis".to_owned()),
            memory_server: Some("memory-server".to_owned()),
            s3_bucket: Some("bucket".to_owned()),
            s3_endpoint: Some("http://minio:9000".to_owned()),
            s3_region: Some("us-east-1".to_owned()),
            s3_force_path_style: true,
            aws_region: Some("us-east-1".to_owned()),
            aws_role_arn: Some("arn".to_owned()),
            aurora_dsql_endpoint: Some("dsql.example".to_owned()),
            aurora_postgres_url: Some("postgres://...".to_owned()),
            dynamodb_table: Some("table".to_owned()),
            opensearch_serverless_endpoint: Some("https://search.example".to_owned()),
            s3_tables_bucket: Some("tables".to_owned()),
            s3_vectors_bucket: Some("vectors".to_owned()),
        };
        assert!(providers.cache_configured());
        assert_eq!(providers.cache_status(), "configured_no_telemetry");
        assert_eq!(providers.memory_status(), "configured_no_telemetry");
        assert_eq!(providers.s3_status(), "configured_no_telemetry");
        assert_eq!(providers.aws_status(), "configured_no_telemetry");
        assert!(providers.aurora_dsql_configured());
        assert!(providers.aurora_postgres_configured());
        assert!(providers.dynamodb_configured());
        assert!(providers.opensearch_serverless_configured());
        assert!(providers.s3_tables_configured());
        assert!(providers.s3_vectors_configured());
    }
}
