from __future__ import annotations

import argparse
import logging
import time

from adapterlab_worker.hardware import probe_hardware
from adapterlab_worker.training.engine import TransformersPeftSftEngine

from adapterlab_remote_agent import __version__
from adapterlab_remote_agent.client import AgentApiClient
from adapterlab_remote_agent.evaluation_runner import run_evaluation_job
from adapterlab_remote_agent.settings import AgentSettings
from adapterlab_remote_agent.training_runner import run_training_job


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="adapterlab-remote-agent")
    parser.add_argument("--version", action="store_true")
    parser.add_argument("--once", action="store_true", help="Claim at most one job then exit")
    return parser


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    args = build_parser().parse_args(argv)
    if args.version:
        print(f"adapterlab-remote-agent {__version__}")
        return 0

    settings = AgentSettings()  # type: ignore[call-arg]
    if args.once:
        settings = settings.model_copy(update={"once": True})

    client = AgentApiClient(settings.api_base_url, settings.agent_token)
    engine = TransformersPeftSftEngine()
    logger = logging.getLogger("adapterlab_remote_agent")
    try:
        while True:
            capabilities = probe_hardware()
            client.heartbeat(capabilities, status="AVAILABLE")
            job = client.claim_job()
            if job is None:
                if settings.once:
                    logger.info("No job available; exiting (--once)")
                    return 0
                time.sleep(settings.poll_interval_seconds)
                continue

            logger.info("Claimed job %s kind=%s", job.get("id"), job.get("kind"))
            client.heartbeat(capabilities, status="BUSY")
            kind = str(job.get("kind"))
            if kind == "TRAINING":
                run_training_job(client, job=job, data_dir=settings.data_dir, engine=engine)
            elif kind == "EVALUATION":
                run_evaluation_job(client, job=job, data_dir=settings.data_dir)
            else:
                client.update_status(
                    str(job["id"]),
                    "FAILED",
                    error_code="UNSUPPORTED_JOB_KIND",
                    error_message=f"Remote agent v1 executes TRAINING and EVALUATION (got {kind})",
                )

            if settings.once:
                return 0
    finally:
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
