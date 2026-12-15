use axum::{Json, http::StatusCode, response::IntoResponse};
use serde::Serialize;

#[derive(Debug)]
pub enum ApiError {
    Unauthorized,
    AuthenticationNotConfigured,
    InvalidJson,
    InvalidInput(&'static str),
    NotFound,
    RateLimited,
    ServiceUnavailable(&'static str, &'static str),
    Internal,
}

#[derive(Serialize)]
struct ErrorEnvelope {
    error: ErrorDetail,
}

#[derive(Serialize)]
struct ErrorDetail {
    code: &'static str,
    message: &'static str,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> axum::response::Response {
        let (status, code, message) = match self {
            Self::Unauthorized => (
                StatusCode::UNAUTHORIZED,
                "unauthorized",
                "A valid bearer credential is required.",
            ),
            Self::AuthenticationNotConfigured => (
                StatusCode::SERVICE_UNAVAILABLE,
                "authentication_not_configured",
                "Administrative operations are disabled until the admin token is configured.",
            ),
            Self::InvalidJson => (
                StatusCode::BAD_REQUEST,
                "invalid_json",
                "The request body is not valid JSON.",
            ),
            Self::InvalidInput(message) => {
                (StatusCode::UNPROCESSABLE_ENTITY, "invalid_input", message)
            }
            Self::NotFound => (
                StatusCode::NOT_FOUND,
                "not_found",
                "The requested resource was not found.",
            ),
            Self::RateLimited => (
                StatusCode::TOO_MANY_REQUESTS,
                "rate_limited",
                "Request rate limit exceeded. Retry later.",
            ),
            Self::ServiceUnavailable(code, message) => {
                (StatusCode::SERVICE_UNAVAILABLE, code, message)
            }
            Self::Internal => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal_error",
                "The request could not be completed.",
            ),
        };

        (
            status,
            Json(ErrorEnvelope {
                error: ErrorDetail { code, message },
            }),
        )
            .into_response()
    }
}

pub fn database_error(error: sqlx::Error) -> ApiError {
    tracing::error!(error = %error, "control-plane database operation failed");
    ApiError::Internal
}
