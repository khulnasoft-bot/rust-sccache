use axum::http::HeaderMap;
use sha2::{Digest, Sha256};
use sqlx::Row;
use subtle::ConstantTimeEq;
use uuid::Uuid;

use crate::{error::ApiError, state::AppState};

pub fn require_admin(headers: &HeaderMap, state: &AppState) -> Result<(), ApiError> {
    if state.admin_token_hash.is_none() && state.rachce_token_hash.is_none() {
        return Err(ApiError::AuthenticationNotConfigured);
    }
    let token = bearer_token(headers).ok_or(ApiError::Unauthorized)?;
    let supplied_hash: [u8; 32] = Sha256::digest(token.as_bytes()).into();

    if let Some(expected_hash) = state.admin_token_hash.as_ref()
        && bool::from(expected_hash.ct_eq(&supplied_hash))
    {
        return Ok(());
    }
    // When RACHCE_TOKEN is configured as the global gate, it also grants admin access.
    if let Some(expected_hash) = state.rachce_token_hash.as_ref()
        && bool::from(expected_hash.ct_eq(&supplied_hash))
    {
        return Ok(());
    }
    Err(ApiError::Unauthorized)
}

pub async fn require_worker(headers: &HeaderMap, state: &AppState) -> Result<Uuid, ApiError> {
    let token = bearer_token(headers).ok_or(ApiError::Unauthorized)?;
    if token.len() != 68 || !token.starts_with("rcw_") {
        return Err(ApiError::Unauthorized);
    }
    let digest: [u8; 32] = Sha256::digest(token.as_bytes()).into();
    let row = sqlx::query(
        "SELECT id FROM public.control_plane_workers WHERE token_hash = $1 AND revoked_at IS NULL",
    )
    .bind(digest.as_slice())
    .fetch_optional(&state.db)
    .await
    .map_err(crate::error::database_error)?
    .ok_or(ApiError::Unauthorized)?;
    row.try_get("id").map_err(crate::error::database_error)
}

fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    let value = headers
        .get(axum::http::header::AUTHORIZATION)?
        .to_str()
        .ok()?;
    let token = value.strip_prefix("Bearer ")?;
    if token.is_empty() || token.bytes().any(|byte| byte.is_ascii_whitespace()) {
        return None;
    }
    Some(token)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::postgres::PgPoolOptions;

    fn test_state(token: Option<&str>) -> AppState {
        let db = PgPoolOptions::new()
            .connect_lazy("postgres://user:pass@localhost/database")
            .expect("valid lazy pool URL");
        AppState::new(db, token, None, 300)
    }

    #[tokio::test]
    async fn admin_token_is_required_and_verified() {
        let state = test_state(Some("twelve-character-secret"));
        let mut headers = HeaderMap::new();
        headers.insert(
            "authorization",
            "Bearer twelve-character-secret".parse().unwrap(),
        );
        assert!(require_admin(&headers, &state).is_ok());
        headers.insert("authorization", "Bearer wrong-token".parse().unwrap());
        assert!(matches!(
            require_admin(&headers, &state),
            Err(ApiError::Unauthorized)
        ));
    }

    #[tokio::test]
    async fn missing_admin_secret_disables_privileged_operations() {
        let state = test_state(None);
        assert!(matches!(
            require_admin(&HeaderMap::new(), &state),
            Err(ApiError::AuthenticationNotConfigured)
        ));
    }
}
