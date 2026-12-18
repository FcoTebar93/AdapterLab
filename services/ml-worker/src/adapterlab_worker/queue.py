from __future__ import annotations

import logging
import socket
import time
from typing import Any

import redis
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import ResponseError
from redis.exceptions import TimeoutError as RedisTimeoutError

from adapterlab_worker.contracts import JobStreamMessage
from adapterlab_worker.db import (
    TERMINAL_STATUSES,
    claim_job,
    connect,
    fetch_job,
    is_remote_agent_target,
    update_job_status,
)
from adapterlab_worker.settings import WorkerSettings

logger = logging.getLogger(__name__)

STREAM = "adapterlab:jobs"
GROUP = "ml-workers"


def default_worker_id(explicit: str | None = None) -> str:
    if explicit:
        return explicit
    return f"{socket.gethostname()}-{os_getpid()}"


def os_getpid() -> int:
    import os

    return os.getpid()


def ensure_consumer_group(client: redis.Redis) -> None:
    try:
        client.xgroup_create(STREAM, GROUP, id="0", mkstream=True)
    except ResponseError as exc:
        if "BUSYGROUP" not in str(exc):
            raise


def parse_stream_fields(fields: dict[Any, Any]) -> JobStreamMessage:
    normalized = {
        (k.decode() if isinstance(k, bytes) else str(k)): (
            v.decode() if isinstance(v, bytes) else v
        )
        for k, v in fields.items()
    }
    return JobStreamMessage.model_validate(
        {
            "jobId": normalized["job_id"],
            "schemaVersion": int(normalized["schema_version"]),
            "createdAt": normalized["created_at"],
            "eventType": normalized["event_type"],
        }
    )


def process_message(
    settings: WorkerSettings,
    client: redis.Redis,
    message_id: str,
    fields: dict[Any, Any],
) -> None:
    message = parse_stream_fields(fields)
    worker_id = default_worker_id(settings.worker_id)

    with connect(settings.database_url) as conn:
        job = fetch_job(conn, message.job_id)
        if job is None:
            logger.warning("Job %s missing; acknowledging stream entry", message.job_id)
            client.xack(STREAM, GROUP, message_id)
            return

        if job.status in TERMINAL_STATUSES:
            logger.info("Job %s already terminal (%s); ack", job.id, job.status)
            client.xack(STREAM, GROUP, message_id)
            return

        if message.event_type == "JOB_CANCEL_REQUESTED":
            # Cancellation is polled from DB during execution; ack wake-up.
            client.xack(STREAM, GROUP, message_id)
            return

        if is_remote_agent_target(conn, job.compute_target_id):
            logger.info(
                "Job %s is assigned to a remote agent; local worker acknowledging without claim",
                job.id,
            )
            client.xack(STREAM, GROUP, message_id)
            return

        claimed = claim_job(conn, job.id, worker_id, settings.job_lease_seconds)
        if claimed is None:
            latest = fetch_job(conn, job.id)
            if latest and latest.status in TERMINAL_STATUSES:
                client.xack(STREAM, GROUP, message_id)
            else:
                logger.info("Job %s not claimable yet (active lease); leaving pending", job.id)
            return

        if claimed.status == "CANCEL_REQUESTED" or claimed.cancel_requested_at is not None:
            update_job_status(conn, claimed.id, "CANCELLED", worker_id=worker_id)
            client.xack(STREAM, GROUP, message_id)
            return

        try:
            if claimed.kind == "TRAINING":
                from adapterlab_worker.training import execute_training_job

                execute_training_job(
                    conn,
                    settings,
                    job_id=claimed.id,
                    worker_id=worker_id,
                    payload=claimed.payload_json,
                )
            elif claimed.kind == "EVALUATION":
                from adapterlab_worker.evaluation import execute_evaluation_job

                execute_evaluation_job(
                    conn,
                    settings,
                    job_id=claimed.id,
                    worker_id=worker_id,
                    payload=claimed.payload_json,
                )
            elif claimed.kind in {"DEPLOYMENT_START", "DEPLOYMENT_STOP"}:
                # Node deployment supervisor owns inference process lifecycle.
                logger.info(
                    "Job %s (%s) is supervised by the API process; acknowledging without execution",
                    claimed.id,
                    claimed.kind,
                )
            else:
                update_job_status(
                    conn,
                    claimed.id,
                    "FAILED",
                    error_code="UNSUPPORTED_JOB_KIND",
                    error_message=f"No executor registered for job kind {claimed.kind}.",
                    worker_id=worker_id,
                )
            client.xack(STREAM, GROUP, message_id)
        except Exception as exc:  # noqa: BLE001
            logger.exception("Job %s failed", claimed.id)
            update_job_status(
                conn,
                claimed.id,
                "FAILED",
                error_code="WORKER_EXCEPTION",
                error_message=str(exc)[:1000],
                worker_id=worker_id,
            )
            client.xack(STREAM, GROUP, message_id)


def reclaim_stale_pending(client: redis.Redis, consumer: str, min_idle_ms: int) -> list[tuple[str, dict[Any, Any]]]:
    try:
        result = client.xautoclaim(STREAM, GROUP, consumer, min_idle_time=min_idle_ms, start_id="0-0", count=10)
    except ResponseError:
        return []
    # redis-py returns (next_id, [(id, fields), ...], deleted_ids?) depending on version
    if not result:
        return []
    entries = result[1] if isinstance(result, (list, tuple)) and len(result) > 1 else []
    claimed: list[tuple[str, dict[Any, Any]]] = []
    for item in entries or []:
        if not item:
            continue
        msg_id, fields = item[0], item[1]
        if isinstance(msg_id, bytes):
            msg_id = msg_id.decode()
        claimed.append((msg_id, fields))
    return claimed


def _redis_client(redis_url: str) -> redis.Redis:
    # socket_timeout must exceed XREADGROUP block; otherwise idle polls raise TimeoutError.
    return redis.Redis.from_url(
        redis_url,
        decode_responses=False,
        socket_connect_timeout=5,
        socket_timeout=10,
        health_check_interval=30,
    )


def run_worker_loop(settings: WorkerSettings, *, once: bool = False) -> int:
    worker_id = default_worker_id(settings.worker_id)
    client = _redis_client(settings.redis_url)
    try:
        ensure_consumer_group(client)
        logger.info("Worker %s listening on stream %s group %s", worker_id, STREAM, GROUP)
        while True:
            try:
                for msg_id, fields in reclaim_stale_pending(
                    client,
                    worker_id,
                    settings.job_lease_seconds * 1000,
                ):
                    process_message(settings, client, msg_id, fields)

                response = client.xreadgroup(
                    GROUP,
                    worker_id,
                    streams={STREAM: ">"},
                    count=1,
                    block=2000,
                )
                if response:
                    for _stream_name, messages in response:
                        for message_id, fields in messages:
                            msg_id = message_id.decode() if isinstance(message_id, bytes) else str(message_id)
                            process_message(settings, client, msg_id, fields)

                if once:
                    return 0
                time.sleep(0.05)
            except (RedisTimeoutError, RedisConnectionError, OSError) as exc:
                if once:
                    raise
                logger.warning("Redis stream poll failed (%s); reconnecting…", exc)
                try:
                    client.close()
                except Exception:
                    pass
                time.sleep(1.0)
                client = _redis_client(settings.redis_url)
                ensure_consumer_group(client)
    finally:
        try:
            client.close()
        except Exception:
            pass
