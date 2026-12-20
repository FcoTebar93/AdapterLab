from __future__ import annotations

import json
import os
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal

OwnerType = Literal["TRAINING", "DEPLOYMENT"]


@dataclass(frozen=True)
class GpuLease:
    owner_type: OwnerType
    owner_id: str
    acquired_at: str
    expires_at: str


class GpuLeaseError(RuntimeError):
    pass


def _lease_path(data_dir: Path) -> Path:
    return data_dir / "locks" / "gpu.lease"


def _read(data_dir: Path) -> GpuLease | None:
    path = _lease_path(data_dir)
    if not path.exists():
        return None
    payload = json.loads(path.read_text(encoding="utf-8"))
    return GpuLease(
        owner_type=payload["ownerType"],
        owner_id=payload["ownerId"],
        acquired_at=payload["acquiredAt"],
        expires_at=payload["expiresAt"],
    )


def _expired(lease: GpuLease) -> bool:
    return datetime.fromisoformat(lease.expires_at.replace("Z", "+00:00")) <= datetime.now(UTC)


def acquire_gpu_lease(
    data_dir: Path,
    owner_type: OwnerType,
    owner_id: str,
    lease_seconds: int = 86_400,
) -> GpuLease:
    path = _lease_path(data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    existing = _read(data_dir)
    if existing and not _expired(existing):
        if existing.owner_type == owner_type and existing.owner_id == owner_id:
            return existing
        raise GpuLeaseError(
            f"GPU lease held by {existing.owner_type} {existing.owner_id} "
            f"until {existing.expires_at}"
        )

    now = datetime.now(UTC)
    lease = GpuLease(
        owner_type=owner_type,
        owner_id=owner_id,
        acquired_at=now.isoformat(),
        expires_at=(now + timedelta(seconds=lease_seconds)).isoformat(),
    )
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(
        json.dumps(
            {
                "ownerType": lease.owner_type,
                "ownerId": lease.owner_id,
                "acquiredAt": lease.acquired_at,
                "expiresAt": lease.expires_at,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    raced = _read(data_dir)
    if (
        raced
        and not _expired(raced)
        and not (raced.owner_type == owner_type and raced.owner_id == owner_id)
    ):
        tmp.unlink(missing_ok=True)
        raise GpuLeaseError(
            f"GPU lease held by {raced.owner_type} {raced.owner_id} "
            f"until {raced.expires_at}"
        )
    tmp.replace(path)
    return lease


def release_gpu_lease(data_dir: Path, owner_type: OwnerType, owner_id: str) -> None:
    existing = _read(data_dir)
    if existing is None:
        return
    if existing.owner_type != owner_type or existing.owner_id != owner_id:
        raise GpuLeaseError(
            f"Cannot release GPU lease owned by {existing.owner_type} {existing.owner_id}"
        )
    _lease_path(data_dir).unlink(missing_ok=True)
