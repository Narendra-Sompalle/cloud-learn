from functools import lru_cache
from typing import Literal
from urllib.parse import urlsplit
from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    database_url: str = "postgresql+psycopg://cloudpath:cloudpath@localhost:5432/cloudpath"
    migration_database_url: str | None = None
    public_writes_enabled: bool = True
    ai_generation_enabled: bool = True
    ai_timeout_seconds: int = 60
    max_request_bytes: int = 2_097_152
    max_certificate_zip_bytes: int = 52_428_800
    max_certificate_expanded_bytes: int = 104_857_600
    max_certificate_onboarding_bytes: int = 83_886_080
    rate_limit: str = "60/minute"
    gemini_model_id: str = "gemini-flash-latest"
    gemini_avatar_model_id: str = "gemini-2.5-flash-image"
    google_api_key: str | None = None
    payment_provider: Literal["razorpay"] | None = None
    razorpay_key_id: str | None = None
    razorpay_key_secret: str | None = None
    razorpay_webhook_secret: str | None = None
    razorpay_api_base_url: str = "https://api.razorpay.com/v1"
    payment_supported_currencies: str = "INR"
    payment_supported_methods: str = "upi,debit_card"
    premium_lesson_tokens: int = 30000
    premium_review_tokens: int = 20000
    premium_daily_avatars: int = 2
    storage_provider: Literal["local"] = "local"
    web_dist_dir: str | None = None
    storage_local_dir: str = "./var/objects"
    storage_public_base_url: str = "/media"
    public_certificate_base_url: str = ""

    @field_validator("public_certificate_base_url")
    @classmethod
    def validate_public_certificate_origin(cls, value: str):
        value = value.strip().rstrip("/")
        if value:
            parts = urlsplit(value)
            if parts.scheme not in {"http", "https"} or not parts.hostname or parts.username or parts.password or parts.query or parts.fragment:
                raise ValueError("PUBLIC_CERTIFICATE_BASE_URL must be an HTTP(S) origin without credentials, query, or fragment")
        return value
    max_logo_bytes: int = 5_242_880
    log_level: str = "INFO"
    pass_percent: int = 70
    final_exam_pass_percent: int = 70
    auth_session_ttl_hours: int = Field(default=720, gt=0, le=8760)
    oauth_frontend_url: str = "http://localhost:5173"
    oauth_callback_base_url: str = "http://localhost:5173"
    smtp_host: str | None = None
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_username: str | None = None
    smtp_app_password: SecretStr | None = None
    smtp_from_email: str | None = None
    brevo_api_key: SecretStr | None = None
    brevo_from_email: str | None = None
    google_oauth_client_id: str | None = None
    google_oauth_client_secret: str | None = None
    facebook_oauth_client_id: str | None = None
    facebook_oauth_client_secret: str | None = None
    facebook_graph_version: str = "v25.0"
    apple_oauth_client_id: str | None = None
    apple_team_id: str | None = None
    apple_key_id: str | None = None
    apple_private_key: str | None = None

    @field_validator("oauth_frontend_url", "oauth_callback_base_url")
    @classmethod
    def validate_oauth_origin(cls, value: str):
        value = value.strip().rstrip("/")
        parts = urlsplit(value)
        if (not parts.hostname or parts.username or parts.password or parts.query or parts.fragment
                or parts.path or parts.scheme not in {"http", "https"}
                or (parts.scheme != "https" and parts.hostname not in {"localhost", "127.0.0.1", "::1"})):
            raise ValueError("OAuth URLs must be HTTPS origins (HTTP is allowed for localhost)")
        return value
    admin_email: str | None = None
    admin_password: str | None = None
    admin_display_name: str = "Cloudpath Administrator"
    cors_allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174"

@lru_cache
def get_settings() -> Settings:
    return Settings()

settings = get_settings()
