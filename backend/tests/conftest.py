import os
import sys
from pathlib import Path

# backend/ dizinini Python import yoluna ekle
BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

_TEST_FERNET_KEY = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost:5432/test_db")
os.environ.setdefault("READONLY_DATABASE_URL", "postgresql://test:test@localhost:5432/test_db")
os.environ.setdefault("SYNC_DATABASE_URL", "postgresql://test:test@localhost:5432/test_db")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379/15")
os.environ.setdefault("SECRET_KEY", "test-secret-key-at-least-32-characters-long-1234")
os.environ.setdefault("FERNET_KEY", _TEST_FERNET_KEY)
os.environ.setdefault("CREDENTIALS_ENCRYPTION_KEY", _TEST_FERNET_KEY)