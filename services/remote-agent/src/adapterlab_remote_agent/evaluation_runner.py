from __future__ import annotations

import hashlib
import logging
import shutil
from pathlib import Path
from typing import Any

from adapterlab_worker.contracts import EvaluationJobSpec
from adapterlab_worker.evaluation.engine import EvaluationEngine
from adapterlab_worker.evaluation.report import build_summary, write_report_jsonl

from adapterlab_remote_agent.ports import AgentApi

logger = logging.getLogger(__name__)

DEFAULT_ADAPTER_FILES = (
    "adapter_config.json",
    "adapter_model.safetensors",
    "adapter_model.bin",
    "tokenizer.json",
    "tokenizer_config.json",
    "special_tokens_map.json",
    "adapterlab_manifest.json",
)


def _sha256(path: Path) -> tuple[str, int]:
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(1024 * 1024)
            if not chunk:
                break
            size += len(chunk)
            digest.update(chunk)
    return digest.hexdigest(), size


def _adapter_relative_paths(spec: EvaluationJobSpec) -> list[str]:
    files = spec.adapter.get("files")
    if isinstance(files, list) and files:
        paths: list[str] = []
        for item in files:
            if isinstance(item, dict) and item.get("relativePath"):
                paths.append(str(item["relativePath"]))
        if paths:
            return paths
    return list(DEFAULT_ADAPTER_FILES)


def run_evaluation_job(
    client: AgentApi,
    *,
    job: dict[str, Any],
    data_dir: Path,
    engine: EvaluationEngine | None = None,
) -> None:
    spec = EvaluationJobSpec.model_validate(job["payload"])
    job_id = str(job["id"])
    engine = engine or EvaluationEngine()
    staging_root = data_dir / "staging" / "evaluations" / spec.evaluation_run_id

    def fail(failure_code: str, failure_message: str) -> None:
        client.update_evaluation_run(
            spec.evaluation_run_id,
            {
                "status": "FAILED",
                "failureCode": failure_code,
                "failureMessage": failure_message,
                "finished": True,
            },
        )
        client.update_status(
            job_id,
            "FAILED",
            error_code=failure_code,
            error_message=failure_message,
        )

    try:
        client.update_evaluation_run(
            spec.evaluation_run_id, {"status": "PREPARING", "started": True}
        )
        client.update_status(job_id, "PREPARING")
        client.append_event(job_id, "LOG", {"message": "Remote agent preparing evaluation"})

        eval_key = str(spec.dataset["evalStorageKey"])
        grant = client.create_grant(job_id=job_id, storage_key=eval_key, direction="DOWNLOAD")
        client.download_grant(grant["transferUrl"], data_dir / eval_key)

        adapter_root = str(spec.adapter["rootStorageKey"])
        listed_files = spec.adapter.get("files")
        required = bool(isinstance(listed_files, list) and listed_files)
        downloaded: set[str] = set()
        for relative in _adapter_relative_paths(spec):
            storage_key = f"{adapter_root}/{relative}"
            dest = data_dir / adapter_root / relative
            try:
                file_grant = client.create_grant(
                    job_id=job_id, storage_key=storage_key, direction="DOWNLOAD"
                )
                client.download_grant(file_grant["transferUrl"], dest)
                downloaded.add(relative)
            except Exception:
                if required or relative == "adapter_config.json":
                    raise
                logger.info("Optional adapter file missing remotely: %s", relative)

        if "adapter_config.json" not in downloaded:
            raise RuntimeError("adapter_config.json was not downloaded for remote evaluation")
        if not any(name.startswith("adapter_model.") for name in downloaded):
            raise RuntimeError("Adapter weights were not downloaded for remote evaluation")

        ok, message, error_code = engine.validate(spec, data_dir=data_dir)
        if not ok:
            fail(error_code or "PREFLIGHT_FAILED", message or "Evaluation preflight failed")
            return

        if staging_root.exists():
            shutil.rmtree(staging_root, ignore_errors=True)
        staging_root.mkdir(parents=True, exist_ok=True)
        report_path = staging_root / "report.jsonl"

        def cancel_check() -> bool:
            return False

        def on_progress(payload: dict[str, Any]) -> None:
            client.append_event(job_id, "PROGRESS", payload)

        client.update_evaluation_run(spec.evaluation_run_id, {"status": "RUNNING"})
        client.update_status(job_id, "RUNNING")

        result = engine.run(
            spec=spec,
            data_dir=data_dir,
            cancel_check=cancel_check,
            on_progress=on_progress,
        )

        if result.cancelled:
            client.update_evaluation_run(
                spec.evaluation_run_id, {"status": "CANCELLED", "finished": True}
            )
            client.update_status(job_id, "CANCELLED")
            return

        client.update_status(job_id, "FINALIZING")
        client.update_evaluation_run(spec.evaluation_run_id, {"status": "FINALIZING"})

        write_report_jsonl(report_path, result.rows)
        summary = build_summary(result.rows, notes=result.notes)
        checksum, size = _sha256(report_path)
        report_key = str(spec.output["reportKey"])
        upload = client.create_grant(
            job_id=job_id,
            storage_key=report_key,
            direction="UPLOAD",
            expected_checksum=checksum,
            max_bytes=size + 1024,
        )
        client.upload_grant(upload["transferUrl"], report_path)
        registered = client.register_evaluation_report(
            {
                "jobId": job_id,
                "evaluationRunId": spec.evaluation_run_id,
                "reportKey": report_key,
                "checksumSha256": checksum,
                "sizeBytes": size,
                "summary": summary,
            }
        )
        client.append_event(job_id, "ARTIFACT_CREATED", registered)
        client.append_metric(job_id, "sample_count", float(summary["sampleCount"]))
        client.append_metric(job_id, "base_latency_ms_avg", float(summary["baseLatencyMsAvg"]))
        client.append_metric(
            job_id, "adapter_latency_ms_avg", float(summary["adapterLatencyMsAvg"])
        )
        client.update_evaluation_run(
            spec.evaluation_run_id,
            {"status": "SUCCEEDED", "summary": summary, "finished": True},
        )
        client.update_status(job_id, "SUCCEEDED")
        client.append_event(job_id, "LOG", {"message": "Remote evaluation succeeded"})
    except Exception as exc:  # noqa: BLE001
        logger.exception("Remote evaluation failed")
        fail("EVALUATION_EXCEPTION", str(exc)[:1000])
    finally:
        shutil.rmtree(staging_root, ignore_errors=True)
