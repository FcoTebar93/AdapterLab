from adapterlab_worker.hardware import probe_hardware


def test_probe_hardware_shape() -> None:
    payload = probe_hardware()
    assert "os" in payload
    assert "cpu" in payload
    assert "memory" in payload
    assert "python" in payload
    assert "torch" in payload
    assert "cuda" in payload
    assert payload["cpu"]["logicalCores"] >= 1
    assert isinstance(payload["cuda"]["available"], bool)
    assert isinstance(payload["cuda"]["devices"], list)
    assert payload["probedAt"].endswith("Z")
    if not payload["cuda"]["available"]:
        assert payload["cuda"]["reasonUnavailable"]
