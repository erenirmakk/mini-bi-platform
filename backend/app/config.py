from typing import Optional
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    DATABASE_URL: str
    READONLY_DATABASE_URL: str
    SYNC_DATABASE_URL: str
    REDIS_URL: str
    SECRET_KEY: str
    FERNET_KEY: str
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480

    APP_ENV: str = "development"
    ENABLE_DEMO_SEED: bool = False
    AUTO_CREATE_SCHEMA: bool = True
    ENABLE_BACKGROUND_WORKER: bool = True
    ALLOW_PRIVATE_NETWORK_CONNECTORS: bool = False
    ALLOWED_CONNECTOR_HOSTS: str = ""
    ALLOWED_HTTP_PORTS: str = "80,443,8080,8443"

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    INITIAL_ADMIN_EMAIL: Optional[str] = None
    INITIAL_ADMIN_PASSWORD: Optional[str] = None
    INITIAL_ADMIN_NAME: str = "Sistem Yöneticisi"

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()