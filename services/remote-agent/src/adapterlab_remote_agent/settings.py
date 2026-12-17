from __future__ import annotations

from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def expand_home(path_value: str) -> Path:
    return Path(path_value).expanduser().resolve()


class AgentSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    api_base_url: str = Field(alias="ADAPTERLAB_API_BASE_URL")
    agent_token: str = Field(alias="ADAPTERLAB_AGENT_TOKEN")
    data_dir: Path = Field(default=Path("~/.adapterlab/remote-data"), alias="ADAPTERLAB_DATA_DIR")
    poll_interval_seconds: float = Field(default=3.0, alias="ADAPTERLAB_AGENT_POLL_SECONDS", ge=0.5)
    once: bool = Field(default=False, alias="ADAPTERLAB_AGENT_ONCE")

    @field_validator("data_dir", mode="before")
    @classmethod
    def _expand(cls, value: str | Path) -> Path:
        return expand_home(str(value))
