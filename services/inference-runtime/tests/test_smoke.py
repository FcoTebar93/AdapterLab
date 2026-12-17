from __future__ import annotations

from fastapi.testclient import TestClient

from adapterlab_runtime import __version__
from adapterlab_runtime.server import STATE, create_app


def test_version_nonzero() -> None:
    assert __version__


def test_health_before_load() -> None:
    STATE.loaded = False
    STATE.load_error = None
    STATE.model = None
    STATE.tokenizer = None
    client = TestClient(create_app())
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["modelLoaded"] is False
    assert body["status"] == "starting"


def test_chat_rejects_when_not_loaded() -> None:
    STATE.loaded = False
    client = TestClient(create_app())
    response = client.post(
        "/v1/chat/completions",
        json={"messages": [{"role": "user", "content": "hi"}]},
    )
    assert response.status_code == 503
