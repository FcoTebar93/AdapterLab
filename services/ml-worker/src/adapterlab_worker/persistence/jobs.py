from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from adapterlab_worker.domain.records import JobRecord

TERMINAL_STATUSES = frozenset({"SUCCEEDED", "FAILED", "CANCELLED"})


def connect(database_url: str) -> psycopg.Connection:
    return psycopg.connect(database_url, row_factory=dict_row)


def fetch_job(conn: psycopg.Connection, job_id: str) -> JobRecord | None:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, project_id, kind, status, payload_json, schema_version,
                   attempt, max_attempts, worker_id, cancel_requested_at, lease_expires_at,
                   compute_target_id
            FROM jobs
            WHERE id = %s
            """,
            (job_id,),
        )
        row = cur.fetchone()
    if row is None:
        return None
    return JobRecord(
        id=str(row["id"]),
        project_id=str(row["project_id"]),
        kind=str(row["kind"]),
        status=str(row["status"]),
        payload_json=dict(row["payload_json"] or {}),
        schema_version=int(row["schema_version"]),
        attempt=int(row["attempt"]),
        max_attempts=int(row["max_attempts"]),
        worker_id=row["worker_id"],
        cancel_requested_at=row["cancel_requested_at"],
        lease_expires_at=row["lease_expires_at"],
        compute_target_id=str(row["compute_target_id"]) if row.get("compute_target_id") else None,
    )


def is_remote_agent_target(conn: psycopg.Connection, compute_target_id: str | None) -> bool:
    if not compute_target_id:
        return False
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT provider_type
            FROM compute_targets
            WHERE id = %s
            """,
            (compute_target_id,),
        )
        row = cur.fetchone()
    if row is None:
        return False
    return str(row["provider_type"]) == "REMOTE_AGENT"


def claim_job(
    conn: psycopg.Connection,
    job_id: str,
    worker_id: str,
    lease_seconds: int,
) -> JobRecord | None:
    now = datetime.now(UTC)
    lease = now + timedelta(seconds=lease_seconds)
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE jobs
            SET status = CASE
                    WHEN status = 'QUEUED' THEN 'PREPARING'
                    WHEN status = 'CANCEL_REQUESTED' THEN 'CANCEL_REQUESTED'
                    ELSE status
                END,
                worker_id = %s,
                attempt = attempt + 1,
                heartbeat_at = %s,
                lease_expires_at = %s,
                started_at = COALESCE(started_at, %s),
                updated_at = %s
            WHERE id = %s
              AND status IN ('QUEUED', 'PREPARING', 'RUNNING', 'CANCEL_REQUESTED')
              AND attempt < max_attempts
              AND (
                worker_id IS NULL
                OR worker_id = %s
                OR lease_expires_at IS NULL
                OR lease_expires_at < %s
              )
            RETURNING id, project_id, kind, status, payload_json, schema_version,
                      attempt, max_attempts, worker_id, cancel_requested_at, lease_expires_at,
                      compute_target_id
            """,
            (worker_id, now, lease, now, now, job_id, worker_id, now),
        )
        row = cur.fetchone()
    conn.commit()
    if row is None:
        return None
    return JobRecord(
        id=str(row["id"]),
        project_id=str(row["project_id"]),
        kind=str(row["kind"]),
        status=str(row["status"]),
        payload_json=dict(row["payload_json"] or {}),
        schema_version=int(row["schema_version"]),
        attempt=int(row["attempt"]),
        max_attempts=int(row["max_attempts"]),
        worker_id=row["worker_id"],
        cancel_requested_at=row["cancel_requested_at"],
        lease_expires_at=row["lease_expires_at"],
        compute_target_id=str(row["compute_target_id"]) if row.get("compute_target_id") else None,
    )


def _next_sequence(cur: Any, job_id: str) -> int:
    cur.execute(
        "SELECT COALESCE(MAX(sequence), 0) AS max_seq FROM job_events WHERE job_id = %s",
        (job_id,),
    )
    row = cur.fetchone()
    return int(row["max_seq"]) + 1


def append_event(
    conn: psycopg.Connection,
    job_id: str,
    event_type: str,
    payload: dict[str, Any],
) -> None:
    with conn.cursor() as cur:
        sequence = _next_sequence(cur, job_id)
        cur.execute(
            """
            INSERT INTO job_events (job_id, event_type, sequence, payload_json)
            VALUES (%s, %s, %s, %s)
            """,
            (job_id, event_type, sequence, Jsonb(payload)),
        )
    conn.commit()


def append_metric(
    conn: psycopg.Connection,
    job_id: str,
    metric_name: str,
    metric_value: float,
    step: int | None = None,
) -> None:
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO job_metrics (job_id, step, metric_name, metric_value)
            VALUES (%s, %s, %s, %s)
            """,
            (job_id, step, metric_name, metric_value),
        )
        sequence = _next_sequence(cur, job_id)
        cur.execute(
            """
            INSERT INTO job_events (job_id, event_type, sequence, payload_json)
            VALUES (%s, 'METRIC', %s, %s)
            """,
            (
                job_id,
                sequence,
                Jsonb({"metricName": metric_name, "metricValue": metric_value, "step": step}),
            ),
        )
    conn.commit()


def update_job_status(
    conn: psycopg.Connection,
    job_id: str,
    status: str,
    *,
    error_code: str | None = None,
    error_message: str | None = None,
    heartbeat: bool = False,
    lease_seconds: int = 30,
    worker_id: str | None = None,
) -> None:
    now = datetime.now(UTC)
    finished = status in TERMINAL_STATUSES
    lease = now + timedelta(seconds=lease_seconds) if not finished else None
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE jobs
            SET status = %s,
                error_code = COALESCE(%s, error_code),
                error_message = COALESCE(%s, error_message),
                heartbeat_at = CASE WHEN %s THEN %s ELSE heartbeat_at END,
                lease_expires_at = CASE WHEN %s THEN NULL ELSE COALESCE(%s, lease_expires_at) END,
                worker_id = COALESCE(%s, worker_id),
                finished_at = CASE WHEN %s THEN %s ELSE finished_at END,
                updated_at = %s
            WHERE id = %s
            """,
            (
                status,
                error_code,
                error_message,
                heartbeat,
                now,
                finished,
                lease,
                worker_id,
                finished,
                now if finished else None,
                now,
                job_id,
            ),
        )
        sequence = _next_sequence(cur, job_id)
        cur.execute(
            """
            INSERT INTO job_events (job_id, event_type, sequence, payload_json)
            VALUES (%s, 'STATE_CHANGED', %s, %s)
            """,
            (
                job_id,
                sequence,
                Jsonb(
                    {
                        "status": status,
                        "errorCode": error_code,
                        "errorMessage": error_message,
                    }
                ),
            ),
        )
    conn.commit()


def is_cancel_requested(conn: psycopg.Connection, job_id: str) -> bool:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT cancel_requested_at, status
            FROM jobs
            WHERE id = %s
            """,
            (job_id,),
        )
        row = cur.fetchone()
    if row is None:
        return False
    return row["cancel_requested_at"] is not None or row["status"] == "CANCEL_REQUESTED"


def heartbeat(conn: psycopg.Connection, job_id: str, worker_id: str, lease_seconds: int) -> None:
    now = datetime.now(UTC)
    lease = now + timedelta(seconds=lease_seconds)
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE jobs
            SET heartbeat_at = %s,
                lease_expires_at = %s,
                worker_id = %s,
                updated_at = %s
            WHERE id = %s AND worker_id = %s AND status NOT IN ('SUCCEEDED', 'FAILED', 'CANCELLED')
            """,
            (now, lease, worker_id, now, job_id, worker_id),
        )
    conn.commit()


