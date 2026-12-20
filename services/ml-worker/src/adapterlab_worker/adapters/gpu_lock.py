from __future__ import annotations

from pathlib import Path

from adapterlab_worker.gpu_lease import acquire_gpu_lease, release_gpu_lease


class FileGpuLock:
    def acquire(self, data_dir: Path, owner_type: str, owner_id: str) -> None:
        acquire_gpu_lease(data_dir, owner_type, owner_id)  # type: ignore[arg-type]

    def release(self, data_dir: Path, owner_type: str, owner_id: str) -> None:
        release_gpu_lease(data_dir, owner_type, owner_id)  # type: ignore[arg-type]
