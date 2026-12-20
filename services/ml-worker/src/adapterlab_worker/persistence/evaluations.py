from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import psycopg
from psycopg.types.json import Jsonb


def update_evaluation_run(
    conn: psycopg.Connection,
    evaluation_run_id: str,
    *,
    status: str,
    summary: dict[str, Any] | None = None,
    report_artifact_id: str | None = None,
    failure_code: str | None = None,
    failure_message: str | None = None,
    started: bool = False,
    finished: bool = False,
) -> None:
    now = datetime.now(UTC)
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE evaluation_runs
            SET status = %s,
                summary_json = COALESCE(%s, summary_json),
                report_artifact_id = COALESCE(%s, report_artifact_id),
                failure_code = COALESCE(%s, failure_code),
                failure_message = COALESCE(%s, failure_message),
                started_at = CASE WHEN %s THEN COALESCE(started_at, %s) ELSE started_at END,
                finished_at = CASE WHEN %s THEN %s ELSE finished_at END,
                updated_at = %s
            WHERE id = %s
            """,
            (
                status,
                Jsonb(summary) if summary is not None else None,
                report_artifact_id,
                failure_code,
                failure_message,
                started,
                now,
                finished,
                now if finished else None,
                now,
                evaluation_run_id,
            ),
        )
    conn.commit()


def register_evaluation_report(
    conn: psycopg.Connection,
    *,
    project_id: str,
    evaluation_run_id: str,
    storage_key: str,
    checksum_sha256: str,
    size_bytes: int,
    summary: dict[str, Any],
) -> dict[str, Any]:
    now = datetime.now(UTC)
    artifact_id = str(uuid.uuid4())
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO artifacts (
                id, project_id, owner_type, owner_id, kind, storage_key, filename,
                content_type, format, checksum_sha256, size_bytes, created_at
            )
            VALUES (
                %s, %s, 'EVALUATION_RUN', %s, 'EVALUATION_REPORT', %s, 'report.jsonl',
                'application/x-ndjson', 'jsonl', %s, %s, %s
            )
            """,
            (
                artifact_id,
                project_id,
                evaluation_run_id,
                storage_key,
                checksum_sha256,
                size_bytes,
                now,
            ),
        )
        cur.execute(
            """
            UPDATE evaluation_runs
            SET summary_json = %s,
                report_artifact_id = %s,
                updated_at = %s
            WHERE id = %s
            """,
            (Jsonb(summary), artifact_id, now, evaluation_run_id),
        )
    conn.commit()
    return {"artifact_id": artifact_id}


