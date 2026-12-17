from __future__ import annotations

from pathlib import Path

import pytest
from adapterlab_worker.gpu_lease import GpuLeaseError, acquire_gpu_lease, release_gpu_lease


def test_gpu_lease_roundtrip(tmp_path: Path) -> None:
    lease = acquire_gpu_lease(tmp_path, "TRAINING", "run-1", lease_seconds=60)
    assert lease.owner_id == "run-1"
    with pytest.raises(GpuLeaseError):
        acquire_gpu_lease(tmp_path, "DEPLOYMENT", "dep-1", lease_seconds=60)
    release_gpu_lease(tmp_path, "TRAINING", "run-1")
    acquire_gpu_lease(tmp_path, "DEPLOYMENT", "dep-1", lease_seconds=60)
