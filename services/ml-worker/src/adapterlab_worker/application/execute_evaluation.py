from __future__ import annotations

from typing import Any

from adapterlab_worker.domain.ports import ArtifactStore, EvaluationEnginePort, WorkerStores
from adapterlab_worker.evaluation.executor import execute_evaluation_job
from adapterlab_worker.settings import WorkerSettings


class ExecuteEvaluationJob:
    def __init__(
        self,
        engine: EvaluationEnginePort | None = None,
        artifacts: ArtifactStore | None = None,
    ) -> None:
        self._engine = engine
        self._artifacts = artifacts

    def execute(
        self,
        stores: WorkerStores,
        settings: WorkerSettings,
        *,
        job_id: str,
        worker_id: str,
        payload: dict[str, Any],
    ) -> None:
        execute_evaluation_job(
            settings,
            job_id=job_id,
            worker_id=worker_id,
            payload=payload,
            jobs=stores.jobs,
            evaluations=stores.evaluations,
            engine=self._engine,
            artifacts=self._artifacts,
        )
