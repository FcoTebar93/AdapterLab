from __future__ import annotations

from pathlib import Path
from typing import Any, Protocol


class AgentApi(Protocol):
    def heartbeat(
        self, capabilities: dict[str, Any], status: str = "AVAILABLE"
    ) -> dict[str, Any]: ...

    def claim_job(self) -> dict[str, Any] | None: ...

    def update_status(
        self,
        job_id: str,
        status: str,
        *,
        error_code: str | None = None,
        error_message: str | None = None,
    ) -> None: ...

    def append_event(self, job_id: str, event_type: str, payload: dict[str, Any]) -> None: ...

    def append_metric(
        self,
        job_id: str,
        name: str,
        value: float,
        step: int | None = None,
    ) -> None: ...

    def update_training_run(self, training_run_id: str, body: dict[str, Any]) -> None: ...

    def update_evaluation_run(self, evaluation_run_id: str, body: dict[str, Any]) -> None: ...

    def create_grant(
        self,
        *,
        job_id: str,
        storage_key: str,
        direction: str,
        expected_checksum: str | None = None,
        max_bytes: int | None = None,
    ) -> dict[str, Any]: ...

    def download_grant(self, transfer_url: str, dest: Path) -> None: ...

    def upload_grant(self, transfer_url: str, source: Path) -> dict[str, Any]: ...

    def register_adapter(self, body: dict[str, Any]) -> dict[str, Any]: ...

    def register_evaluation_report(self, body: dict[str, Any]) -> dict[str, Any]: ...


class TrainingEngine(Protocol):
    def run(
        self,
        *,
        spec: Any,
        data_dir: Path,
        output_dir: Path,
        cancel_check: Any,
        on_progress: Any,
        on_metric: Any,
        resolved_quantization: dict[str, Any] | None = None,
    ) -> Any: ...
