from __future__ import annotations

import logging
import socket
import time
from typing import Any

import redis
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import ResponseError
from redis.exceptions import TimeoutError as RedisTimeoutError

from adapterlab_worker.adapters.postgres_stores import PostgresWorkerStores
from adapterlab_worker.application.claim_and_dispatch import ClaimAndDispatchJob
from adapterlab_worker.contracts import JobStreamMessage
from adapterlab_worker.persistence.jobs import connect
from adapterlab_worker.settings import WorkerSettings

logger = logging.getLogger(__name__)

STREAM = "adapterlab:jobs"
GROUP = "ml-workers"
REDIS_TRANSIENT_ERRORS = (RedisTimeoutError, RedisConnectionError, OSError)


def default_worker_id(explicit: str | None = None) -> str:
    if explicit:
        return explicit
    return f"{socket.gethostname()}-{os_getpid()}"


def os_getpid() -> int:
    import os

    return os.getpid()


def acknowledge_cancel_wakeup(client: redis.Redis, message_id: str) -> None:
    client.xack(STREAM, GROUP, message_id)


def acknowledge_supervised_deployment_job(job_id: str, kind: str) -> None:
    logger.info(
        "Job %s (%s) is supervised by the API process; acknowledging without execution",
        job_id,
        kind,
    )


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
    dispatcher: ClaimAndDispatchJob | None = None,
) -> None:
    message = parse_stream_fields(fields)
    worker_id = default_worker_id(settings.worker_id)
    dispatcher = dispatcher or ClaimAndDispatchJob()

    with connect(settings.database_url) as conn:
        stores = PostgresWorkerStores.from_connection(conn)
        result = dispatcher.execute(
            stores,
            settings,
            job_id=message.job_id,
            worker_id=worker_id,
            event_type=message.event_type,
        )
        if result.cancel_wakeup:
            acknowledge_cancel_wakeup(client, message_id)
            return
        if result.supervised_deployment:
            job_id, kind = result.supervised_deployment
            acknowledge_supervised_deployment_job(job_id, kind)
        if result.acknowledge:
            client.xack(STREAM, GROUP, message_id)


def reclaim_stale_pending(
    client: redis.Redis, consumer: str, min_idle_ms: int
) -> list[tuple[str, dict[Any, Any]]]:
    try:
        result = client.xautoclaim(
            STREAM, GROUP, consumer, min_idle_time=min_idle_ms, start_id="0-0", count=10
        )
    except ResponseError:
        return []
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


STREAM_BLOCK_MS = 2000
REDIS_SOCKET_TIMEOUT_SECONDS = 10


def _redis_client(redis_url: str) -> redis.Redis:
    return redis.Redis.from_url(
        redis_url,
        decode_responses=False,
        socket_connect_timeout=5,
        socket_timeout=REDIS_SOCKET_TIMEOUT_SECONDS,
        health_check_interval=30,
    )


def _close_quietly(client: redis.Redis | None) -> None:
    if client is None:
        return
    try:
        client.close()
    except Exception:
        pass


def connect_redis(redis_url: str, *, once: bool = False) -> redis.Redis:
    client = _redis_client(redis_url)
    try:
        ensure_consumer_group(client)
        return client
    except REDIS_TRANSIENT_ERRORS:
        _close_quietly(client)
        if once:
            raise
        return reconnect_redis(redis_url)


def reconnect_redis(redis_url: str, previous: redis.Redis | None = None) -> redis.Redis:
    _close_quietly(previous)
    while True:
        time.sleep(1.0)
        client = _redis_client(redis_url)
        try:
            ensure_consumer_group(client)
            return client
        except REDIS_TRANSIENT_ERRORS as exc:
            logger.warning("Redis reconnect failed (%s); retrying…", exc)
            _close_quietly(client)


def run_worker_loop(
    settings: WorkerSettings,
    *,
    once: bool = False,
    dispatcher: ClaimAndDispatchJob | None = None,
) -> int:
    worker_id = default_worker_id(settings.worker_id)
    client = connect_redis(settings.redis_url, once=once)
    dispatcher = dispatcher or ClaimAndDispatchJob()
    try:
        logger.info("Worker %s listening on stream %s group %s", worker_id, STREAM, GROUP)
        while True:
            try:
                for msg_id, fields in reclaim_stale_pending(
                    client,
                    worker_id,
                    settings.job_lease_seconds * 1000,
                ):
                    process_message(settings, client, msg_id, fields, dispatcher)

                response = client.xreadgroup(
                    GROUP,
                    worker_id,
                    streams={STREAM: ">"},
                    count=1,
                    block=STREAM_BLOCK_MS,
                )
                if response:
                    for _stream_name, messages in response:
                        for message_id, fields in messages:
                            msg_id = (
                                message_id.decode()
                                if isinstance(message_id, bytes)
                                else str(message_id)
                            )
                            process_message(settings, client, msg_id, fields, dispatcher)

                if once:
                    return 0
                time.sleep(0.05)
            except REDIS_TRANSIENT_ERRORS as exc:
                if once:
                    raise
                logger.warning("Redis stream poll failed (%s); reconnecting…", exc)
                client = reconnect_redis(settings.redis_url, previous=client)
    finally:
        _close_quietly(client)
