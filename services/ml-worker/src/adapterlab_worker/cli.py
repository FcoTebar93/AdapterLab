from __future__ import annotations

import argparse
import json
import logging
import sys
from collections.abc import Sequence

from pydantic import ValidationError

from adapterlab_worker import __version__
from adapterlab_worker.application.claim_and_dispatch import ClaimAndDispatchJob
from adapterlab_worker.application.execute_evaluation import ExecuteEvaluationJob
from adapterlab_worker.application.execute_training import ExecuteTrainingJob
from adapterlab_worker.evaluation.engine import EvaluationEngine
from adapterlab_worker.hardware import probe_hardware
from adapterlab_worker.health import run_health_checks
from adapterlab_worker.heartbeat import post_local_heartbeat
from adapterlab_worker.queue import run_worker_loop
from adapterlab_worker.settings import WorkerSettings
from adapterlab_worker.training.engine import TransformersPeftSftEngine


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="adapterlab-worker",
        description="AdapterLab ML worker (Phase 3: health, heartbeat, Redis Streams consumer)",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    parser.add_argument(
        "--health-check",
        action="store_true",
        help="Validate settings and connectivity without importing CUDA or loading models",
    )
    parser.add_argument(
        "--probe",
        action="store_true",
        help="Print a JSON hardware capability probe (does not download models)",
    )
    parser.add_argument(
        "--heartbeat",
        action="store_true",
        help="Probe hardware and POST a local compute-target heartbeat to the API",
    )
    parser.add_argument(
        "--run",
        action="store_true",
        help="Run the Redis Streams consumer loop",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="With --run, process at most one poll cycle then exit (useful for tests)",
    )
    return parser


def load_settings() -> WorkerSettings:
    return WorkerSettings()


def run_health_check() -> int:
    try:
        settings = load_settings()
    except ValidationError as exc:
        print("Invalid worker configuration.", file=sys.stderr)
        for error in exc.errors():
            loc = ".".join(str(part) for part in error.get("loc", ())) or "settings"
            print(f"  - {loc}: {error.get('msg')}", file=sys.stderr)
        print(
            "Ensure DATABASE_URL, REDIS_URL and optional ADAPTERLAB_DATA_DIR are set "
            "(see .env.example).",
            file=sys.stderr,
        )
        return 1

    results = run_health_checks(settings)
    failed = False
    for result in results:
        marker = "OK" if result.ok else "FAIL"
        print(f"[{marker}] {result.name}: {result.detail}")
        if not result.ok:
            failed = True

    if failed:
        print(
            "Health check failed. Start infrastructure with `pnpm infra:up` "
            "and verify .env values.",
            file=sys.stderr,
        )
        return 1

    print("Worker health check passed (no CUDA required).")
    return 0


def run_probe() -> int:
    payload = probe_hardware()
    print(json.dumps(payload, indent=2))
    if not payload["cuda"]["available"]:
        print(
            f"CUDA unavailable: {payload['cuda']['reasonUnavailable']}",
            file=sys.stderr,
        )
    return 0


def run_heartbeat() -> int:
    try:
        settings = load_settings()
    except ValidationError as exc:
        print("Invalid worker configuration.", file=sys.stderr)
        for error in exc.errors():
            loc = ".".join(str(part) for part in error.get("loc", ())) or "settings"
            print(f"  - {loc}: {error.get('msg')}", file=sys.stderr)
        return 1

    try:
        response = post_local_heartbeat(settings)
    except RuntimeError as exc:
        print(str(exc), file=sys.stderr)
        return 1

    target = response.get("computeTarget", {})
    print(
        "Local compute target heartbeat accepted: "
        f"id={target.get('id')} status={target.get('status')} "
        f"lastHeartbeatAt={target.get('lastHeartbeatAt')}"
    )
    probe = probe_hardware()
    if not probe["cuda"]["available"]:
        print(f"Note: {probe['cuda']['reasonUnavailable']}", file=sys.stderr)
    return 0


def run_consumer(once: bool = False) -> int:
    try:
        settings = load_settings()
    except ValidationError as exc:
        print("Invalid worker configuration.", file=sys.stderr)
        for error in exc.errors():
            loc = ".".join(str(part) for part in error.get("loc", ())) or "settings"
            print(f"  - {loc}: {error.get('msg')}", file=sys.stderr)
        return 1

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    try:
        dispatcher = ClaimAndDispatchJob(
            training=ExecuteTrainingJob(engine=TransformersPeftSftEngine()),
            evaluation=ExecuteEvaluationJob(engine=EvaluationEngine()),
        )
        return run_worker_loop(settings, once=once, dispatcher=dispatcher)
    except KeyboardInterrupt:
        print("Worker stopped.", file=sys.stderr)
        return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    selected = [args.health_check, args.probe, args.heartbeat, args.run]
    if sum(bool(flag) for flag in selected) > 1:
        parser.error("Choose only one of --health-check, --probe, --heartbeat, or --run")
    if args.once and not args.run:
        parser.error("--once requires --run")

    if args.health_check:
        return run_health_check()
    if args.probe:
        return run_probe()
    if args.heartbeat:
        return run_heartbeat()
    if args.run:
        return run_consumer(once=args.once)

    parser.print_help()
    print(
        "\nPhase 3: use --run to consume Redis Streams jobs.",
        file=sys.stderr,
    )
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
