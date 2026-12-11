from __future__ import annotations

from dataclasses import dataclass

import psycopg
import redis

from adapterlab_worker.settings import WorkerSettings


@dataclass(frozen=True)
class CheckResult:
    name: str
    ok: bool
    detail: str


def check_postgres(settings: WorkerSettings) -> CheckResult:
    try:
        with psycopg.connect(settings.database_url, connect_timeout=3) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
                cur.fetchone()
        return CheckResult("postgres", True, "ok")
    except Exception as exc:  # noqa: BLE001 - surfaced to CLI
        return CheckResult("postgres", False, str(exc))


def check_redis(settings: WorkerSettings) -> CheckResult:
    client: redis.Redis | None = None
    try:
        client = redis.Redis.from_url(settings.redis_url, socket_connect_timeout=2)
        pong = client.ping()
        if pong is not True:
            return CheckResult("redis", False, f"unexpected PING response: {pong!r}")
        return CheckResult("redis", True, "ok")
    except Exception as exc:  # noqa: BLE001 - surfaced to CLI
        return CheckResult("redis", False, str(exc))
    finally:
        if client is not None:
            client.close()


def check_data_dir(settings: WorkerSettings) -> CheckResult:
    path = settings.data_dir
    try:
        path.mkdir(parents=True, exist_ok=True)
        probe = path / ".adapterlab-write-probe"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return CheckResult("data_dir", True, str(path))
    except Exception as exc:  # noqa: BLE001 - surfaced to CLI
        return CheckResult("data_dir", False, str(exc))


def run_health_checks(settings: WorkerSettings) -> list[CheckResult]:
    return [check_data_dir(settings), check_postgres(settings), check_redis(settings)]
