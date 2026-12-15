from __future__ import annotations

from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def expand_home(path_value: str) -> Path:
    return Path(path_value).expanduser().resolve()


class WorkerSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = Field(alias="DATABASE_URL")
    redis_url: str = Field(alias="REDIS_URL")
    data_dir: Path = Field(default=Path("~/.adapterlab/data"), alias="ADAPTERLAB_DATA_DIR")
    api_base_url: str = Field(default="http://127.0.0.1:8787", alias="ADAPTERLAB_API_BASE_URL")
    worker_id: str | None = Field(default=None, alias="ADAPTERLAB_WORKER_ID")
    job_lease_seconds: int = Field(default=30, alias="ADAPTERLAB_JOB_LEASE_SECONDS", ge=5, le=3600)

    @field_validator("data_dir", mode="before")
    @classmethod
    def _expand_data_dir(cls, value: str | Path) -> Path:
        return expand_home(str(value))
