from __future__ import annotations

from typing import Any

import psycopg

from adapterlab_worker.domain.ports import GpuLock, TrainingEngine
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
        conn: psycopg.Connection,
        settings: WorkerSettings,
        *,
        job_id: str,
        worker_id: str,
        payload: dict[str, Any],
    ) -> None:
        execute_training_job(
            conn,
            settings,
            job_id=job_id,
            worker_id=worker_id,
            payload=payload,
            engine=self._engine,
            gpu_lock=self._gpu_lock,
        )
