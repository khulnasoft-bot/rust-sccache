use std::{env, net::SocketAddr};

use anyhow::{Context, Result, bail};

pub struct Config {
    pub bind: SocketAddr,
    pub database_url: String,
    pub admin_token: Option<String>,
    pub rachce_token: Option<String>,
    pub requests_per_minute: u32,
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let database_url = env::var("DATABASE_URL")
            .context("DATABASE_URL must be configured for the control plane")?;
        let bind = env::var("CONTROL_PLANE_BIND")
            .unwrap_or_else(|_| "0.0.0.0:8080".to_owned())
            .parse()
            .context("CONTROL_PLANE_BIND must be a valid socket address")?;
        let requests_per_minute = env::var("CONTROL_PLANE_RATE_LIMIT_PER_MINUTE")
            .unwrap_or_else(|_| "300".to_owned())
            .parse::<u32>()
            .context("CONTROL_PLANE_RATE_LIMIT_PER_MINUTE must be an integer")?;
        if !(1..=10_000).contains(&requests_per_minute) {
            bail!("CONTROL_PLANE_RATE_LIMIT_PER_MINUTE must be between 1 and 10000");
        }

        let admin_token = match env::var("CONTROL_PLANE_ADMIN_TOKEN") {
            Ok(token) if token.len() >= 32 => Some(token),
            Ok(_) => {
                tracing::warn!(
                    "CONTROL_PLANE_ADMIN_TOKEN is too short; privileged API routes will fail closed"
                );
                None
            }
            Err(env::VarError::NotPresent) => None,
            Err(error) => {
                return Err(error).context("CONTROL_PLANE_ADMIN_TOKEN is not valid Unicode");
            }
        };

        let rachce_token = match env::var("RACHCE_TOKEN") {
            Ok(token) if !token.trim().is_empty() => Some(token),
            Ok(_) => None,
            Err(env::VarError::NotPresent) => None,
            Err(error) => {
                return Err(error).context("RACHCE_TOKEN is not valid Unicode");
            }
        };

        Ok(Self {
            bind,
            database_url,
            admin_token,
            rachce_token,
            requests_per_minute,
        })
    }
}
