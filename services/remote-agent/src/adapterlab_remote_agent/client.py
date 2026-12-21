from __future__ import annotations

from pathlib import Path
from typing import Any

import httpx


class AgentApiClient:
    def __init__(self, base_url: str, token: str) -> None:
        self._base = base_url.rstrip("/")
        self._client = httpx.Client(
            base_url=self._base,
            headers={"Authorization": f"Bearer {token}"},
            timeout=httpx.Timeout(120.0, connect=30.0),
        )

    def close(self) -> None:
        self._client.close()

    def heartbeat(self, capabilities: dict[str, Any], status: str = "AVAILABLE") -> dict[str, Any]:
        response = self._client.post(
            "/api/v1/agent/heartbeat",
            json={"capabilities": capabilities, "status": status},
        )
        response.raise_for_status()
        return response.json()

    def claim_job(self) -> dict[str, Any] | None:
        response = self._client.post("/api/v1/agent/jobs/claim")
        response.raise_for_status()
        payload = response.json()
        return payload.get("job")

    def update_status(
        self,
        job_id: str,
        status: str,
        *,
        error_code: str | None = None,
        error_message: str | None = None,
    ) -> None:
        response = self._client.post(
            f"/api/v1/agent/jobs/{job_id}/status",
            json={
                "status": status,
                "errorCode": error_code,
                "errorMessage": error_message,
            },
        )
        response.raise_for_status()

    def append_event(self, job_id: str, event_type: str, payload: dict[str, Any]) -> None:
        response = self._client.post(
            f"/api/v1/agent/jobs/{job_id}/events",
            json={"eventType": event_type, "payload": payload},
        )
        response.raise_for_status()

    def append_metric(
        self,
        job_id: str,
        name: str,
        value: float,
        step: int | None = None,
    ) -> None:
        response = self._client.post(
            f"/api/v1/agent/jobs/{job_id}/metrics",
            json={"metricName": name, "metricValue": value, "step": step},
        )
        response.raise_for_status()

    def update_training_run(self, training_run_id: str, body: dict[str, Any]) -> None:
        response = self._client.post(f"/api/v1/agent/training-runs/{training_run_id}", json=body)
        response.raise_for_status()

    def update_evaluation_run(self, evaluation_run_id: str, body: dict[str, Any]) -> None:
        response = self._client.post(
            f"/api/v1/agent/evaluation-runs/{evaluation_run_id}",
            json=body,
        )
        response.raise_for_status()

    def create_grant(
        self,
        *,
        job_id: str,
        storage_key: str,
        direction: str,
        expected_checksum: str | None = None,
        max_bytes: int | None = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "jobId": job_id,
            "storageKey": storage_key,
            "direction": direction,
        }
        if expected_checksum:
            body["expectedChecksumSha256"] = expected_checksum
        if max_bytes:
            body["maxBytes"] = max_bytes
        response = self._client.post("/api/v1/agent/artifacts/grants", json=body)
        response.raise_for_status()
        return response.json()

    def download_grant(self, transfer_url: str, dest: Path) -> None:
        dest.parent.mkdir(parents=True, exist_ok=True)
        with self._client.stream("GET", transfer_url) as response:
            response.raise_for_status()
            with dest.open("wb") as handle:
                for chunk in response.iter_bytes():
                    handle.write(chunk)

    def upload_grant(self, transfer_url: str, source: Path) -> dict[str, Any]:
        with source.open("rb") as handle:
            response = self._client.put(
                transfer_url,
                content=handle,
                headers={"Content-Type": "application/octet-stream"},
            )
        response.raise_for_status()
        return response.json()

    def register_adapter(self, body: dict[str, Any]) -> dict[str, Any]:
        response = self._client.post("/api/v1/agent/adapters/register", json=body)
        response.raise_for_status()
        return response.json()

    def register_evaluation_report(self, body: dict[str, Any]) -> dict[str, Any]:
        response = self._client.post("/api/v1/agent/evaluations/register-report", json=body)
        response.raise_for_status()
        return response.json()
