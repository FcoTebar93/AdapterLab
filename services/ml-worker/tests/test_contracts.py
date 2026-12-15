from __future__ import annotations

import json
from pathlib import Path

from adapterlab_worker.contracts import JobStreamMessage

FIXTURES = Path(__file__).resolve().parents[3] / "packages" / "contracts" / "fixtures"


def test_job_stream_message_fixture_parity() -> None:
    payload = json.loads((FIXTURES / "job-stream-message.v1.json").read_text(encoding="utf-8"))
    message = JobStreamMessage.model_validate(payload)
    assert message.job_id == "11111111-1111-1111-1111-111111111111"
    assert message.schema_version == 1
    assert message.event_type == "JOB_SUBMITTED"
