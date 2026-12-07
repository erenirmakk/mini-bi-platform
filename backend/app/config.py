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

    # Ortam ve Güvenlik Bayrakları
    APP_ENV: str = "production"  # "development" | "production"
    ENABLE_DEMO_SEED: bool = False
    ALLOW_PUBLIC_REGISTRATION: bool = False
    CORS_ORIGINS: str = ""  # Virgülle ayrılmış izinli adresler (örn: https://bi.samsun.bel.tr)

    # Üretim ortamı ilk yönetici kurulumu (Opsiyonel)
    INITIAL_ADMIN_EMAIL: Optional[str] = None
    INITIAL_ADMIN_PASSWORD: Optional[str] = None
    INITIAL_ADMIN_NAME: str = "Sistem Yöneticisi (Bilgi İşlem)"

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()