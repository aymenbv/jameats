use serde::Serialize;
use worker::{Cors, Response};

#[derive(Debug)]
pub struct ApiError {
    pub status: u16,
    pub code: &'static str,
    pub message: String,
    pub details: Option<serde_json::Value>,
}

#[derive(Serialize)]
struct ErrorEnvelope<'a> {
    error: ErrorBody<'a>,
}

#[derive(Serialize)]
struct ErrorBody<'a> {
    code: &'a str,
    message: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    details: &'a Option<serde_json::Value>,
}

impl ApiError {
    pub fn bad_request(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status: 400,
            code,
            message: message.into(),
            details: None,
        }
    }

    pub fn unauthorized(message: impl Into<String>) -> Self {
        Self::unauthorized_code("UNAUTHORIZED", message)
    }

    pub fn unauthorized_code(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status: 401,
            code,
            message: message.into(),
            details: None,
        }
    }

    pub fn forbidden(message: impl Into<String>) -> Self {
        Self {
            status: 403,
            code: "FORBIDDEN",
            message: message.into(),
            details: None,
        }
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self {
            status: 404,
            code: "NOT_FOUND",
            message: message.into(),
            details: None,
        }
    }

    pub fn conflict(
        code: &'static str,
        message: impl Into<String>,
        details: Option<serde_json::Value>,
    ) -> Self {
        Self {
            status: 409,
            code,
            message: message.into(),
            details,
        }
    }

    pub fn payload_too_large(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status: 413,
            code,
            message: message.into(),
            details: None,
        }
    }

    pub fn internal(message: impl Into<String>) -> Self {
        let detail = message.into();
        #[cfg(target_arch = "wasm32")]
        worker::console_error!("[api] internal error: {}", detail);
        #[cfg(not(target_arch = "wasm32"))]
        let _ = detail;
        Self {
            status: 500,
            code: "INTERNAL_ERROR",
            message: "حدث خطأ داخلي في الخادم، يرجى المحاولة لاحقاً".to_string(),
            details: None,
        }
    }

    pub fn service_unavailable(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status: 503,
            code,
            message: message.into(),
            details: None,
        }
    }

    pub fn into_response(self, cors: &Cors) -> worker::Result<Response> {
        let safe_message = if self.status == 500 {
            "حدث خطأ داخلي في الخادم، يرجى المحاولة لاحقاً"
        } else {
            self.message.as_str()
        };
        let safe_details = if self.status == 500 {
            None
        } else {
            self.details
        };
        let body = ErrorEnvelope {
            error: ErrorBody {
                code: self.code,
                message: safe_message,
                details: &safe_details,
            },
        };
        let mut resp = Response::from_json(&body)?;
        resp = resp.with_status(self.status);
        resp.with_cors(cors)
    }
}

impl From<worker::Error> for ApiError {
    fn from(err: worker::Error) -> Self {
        #[cfg(target_arch = "wasm32")]
        worker::console_error!("[api] worker error: {}", err);
        #[cfg(not(target_arch = "wasm32"))]
        let _ = err;
        Self::internal("worker error")
    }
}

impl From<serde_json::Error> for ApiError {
    fn from(err: serde_json::Error) -> Self {
        #[cfg(target_arch = "wasm32")]
        worker::console_error!("[api] JSON error: {}", err);
        #[cfg(not(target_arch = "wasm32"))]
        let _ = err;
        Self::bad_request("INVALID_JSON", "Invalid JSON payload")
    }
}

pub type ApiResult<T> = std::result::Result<T, ApiError>;

pub fn json_ok<T: Serialize>(data: &T, status: u16, cors: &Cors) -> worker::Result<Response> {
    let mut resp = Response::from_json(data)?;
    resp = resp.with_status(status);
    resp.with_cors(cors)
}

#[cfg(test)]
mod tests {
    use super::ApiError;

    #[test]
    fn internal_errors_redact_sensitive_details() {
        let err = ApiError::internal("D1_ERROR: UNIQUE constraint failed: users.email row_id=99");
        assert_eq!(err.status, 500);
        assert_eq!(err.code, "INTERNAL_ERROR");
        assert!(!err.message.contains("D1_ERROR"));
        assert!(!err.message.contains("users.email"));
        assert!(err.details.is_none());
    }
}
