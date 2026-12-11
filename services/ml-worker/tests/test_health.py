from pathlib import Path

from adapterlab_worker.health import check_data_dir
from adapterlab_worker.settings import WorkerSettings


def test_check_data_dir_creates_directory(tmp_path: Path) -> None:
    settings = WorkerSettings(
        DATABASE_URL="postgresql://adapterlab:adapterlab@127.0.0.1:5432/adapterlab",
        REDIS_URL="redis://127.0.0.1:6379/0",
        ADAPTERLAB_DATA_DIR=str(tmp_path / "data"),
    )
    result = check_data_dir(settings)
    assert result.ok is True
    assert settings.data_dir.exists()


def test_settings_expand_home(monkeypatch) -> None:
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql://adapterlab:adapterlab@127.0.0.1:5432/adapterlab",
    )
    monkeypatch.setenv("REDIS_URL", "redis://127.0.0.1:6379/0")
    monkeypatch.setenv("ADAPTERLAB_DATA_DIR", "~/.adapterlab/data")
    settings = WorkerSettings()
    assert settings.data_dir.is_absolute()
    assert ".adapterlab" in str(settings.data_dir)
