from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import psycopg
from psycopg.types.json import Jsonb


def update_training_run(
    conn: psycopg.Connection,
    training_run_id: str,
    *,
    status: str,
    environment: dict[str, Any] | None = None,
    failure_code: str | None = None,
    failure_message: str | None = None,
    started: bool = False,
    finished: bool = False,
) -> None:
    now = datetime.now(UTC)
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE training_runs
            SET status = %s,
                environment_json = COALESCE(%s, environment_json),
                failure_code = COALESCE(%s, failure_code),
                failure_message = COALESCE(%s, failure_message),
                started_at = CASE WHEN %s THEN COALESCE(started_at, %s) ELSE started_at END,
                finished_at = CASE WHEN %s THEN %s ELSE finished_at END,
                updated_at = %s
            WHERE id = %s
            """,
            (
                status,
                Jsonb(environment) if environment is not None else None,
                failure_code,
                failure_message,
                started,
                now,
                finished,
                now if finished else None,
                now,
                training_run_id,
            ),
        )
    conn.commit()


