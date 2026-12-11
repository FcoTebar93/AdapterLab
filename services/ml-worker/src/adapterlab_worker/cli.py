from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence

from pydantic import ValidationError

from adapterlab_worker import __version__
from adapterlab_worker.hardware import probe_hardware
from adapterlab_worker.health import run_health_checks
from adapterlab_worker.heartbeat import post_local_heartbeat
from adapterlab_worker.settings import WorkerSettings


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="adapterlab-worker",
        description="AdapterLab ML worker (Phase 1: health, hardware probe, local heartbeat)",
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


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    selected = [args.health_check, args.probe, args.heartbeat]
    if sum(bool(flag) for flag in selected) > 1:
        parser.error("Choose only one of --health-check, --probe, or --heartbeat")

    if args.health_check:
        return run_health_check()
    if args.probe:
        return run_probe()
    if args.heartbeat:
        return run_heartbeat()

    parser.print_help()
    print(
        "\nPhase 1 note: the Redis Streams consumer loop is not implemented yet. "
        "Use --health-check, --probe or --heartbeat.",
        file=sys.stderr,
    )
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
