from __future__ import annotations

from typing import Any

from adapterlab_worker.domain.ports import GpuLock, TrainingEngine, WorkerStores
from adapterlab_worker.settings import WorkerSettings
from adapterlab_worker.training.executor import execute_training_job


class ExecuteTrainingJob:
    def __init__(
        self,
        engine: TrainingEngine | None = None,
        gpu_lock: GpuLock | None = None,
    ) -> None:
        self._engine = engine
        self._gpu_lock = gpu_lock

    def execute(
        self,
        stores: WorkerStores,
        settings: WorkerSettings,
        *,
        job_id: str,
        worker_id: str,
        payload: dict[str, Any],
    ) -> None:
        execute_training_job(
            settings,
            job_id=job_id,
            worker_id=worker_id,
            payload=payload,
            jobs=stores.jobs,
            training_runs=stores.training_runs,
            adapters=stores.adapters,
            engine=self._engine,
            gpu_lock=self._gpu_lock,
        )
