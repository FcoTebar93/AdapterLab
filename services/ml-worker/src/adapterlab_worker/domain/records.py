from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

TERMINAL_STATUSES = frozenset({"SUCCEEDED", "FAILED", "CANCELLED"})


@dataclass(frozen=True)
class JobRecord:
    id: str
    project_id: str
    kind: str
    status: str
    payload_json: dict[str, Any]
    schema_version: int
    attempt: int
    max_attempts: int
    worker_id: str | None
    cancel_requested_at: datetime | None
    lease_expires_at: datetime | None
    compute_target_id: str | None = None
