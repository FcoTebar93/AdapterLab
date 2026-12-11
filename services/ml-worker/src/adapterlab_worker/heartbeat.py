from __future__ import annotations

import json
import urllib.error
import urllib.request
from typing import Any

from adapterlab_worker.hardware import probe_hardware
from adapterlab_worker.settings import WorkerSettings


def post_local_heartbeat(settings: WorkerSettings, status: str = "AVAILABLE") -> dict[str, Any]:
    capabilities = probe_hardware()
    payload = {
        "capabilities": capabilities,
        "status": status,
    }
    url = f"{settings.api_base_url.rstrip('/')}/api/v1/system/compute-targets/local/heartbeat"
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "adapterlab-worker/0.1",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            body = response.read().decode("utf-8")
            return json.loads(body)
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Heartbeat failed with HTTP {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(
            f"Could not reach API at {url}. Is `pnpm dev:api` running? ({exc.reason})"
        ) from exc
