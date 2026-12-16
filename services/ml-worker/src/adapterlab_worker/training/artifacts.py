from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def build_file_manifest(root: Path) -> list[dict[str, Any]]:
    files: list[dict[str, Any]] = []
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(root).as_posix()
        files.append(
            {
                "relativePath": relative,
                "checksumSha256": sha256_file(path),
                "sizeBytes": path.stat().st_size,
            }
        )
    return files


def write_adapterlab_manifest(
    adapter_dir: Path,
    *,
    training_run_id: str,
    base_model: dict[str, Any],
    dataset: dict[str, Any],
    config: dict[str, Any],
    peft_config: dict[str, Any],
    environment: dict[str, Any],
) -> dict[str, Any]:
    files = build_file_manifest(adapter_dir)
    manifest = {
        "schemaVersion": 1,
        "kind": "ADAPTER_ARTIFACT",
        "trainingRunId": training_run_id,
        "baseModel": {
            "provider": base_model.get("provider"),
            "modelId": base_model.get("modelId"),
            "revision": base_model.get("revision"),
            "architecture": base_model.get("architecture"),
        },
        "dataset": {
            "datasetVersionId": dataset.get("datasetVersionId"),
            "contentFingerprint": dataset.get("contentFingerprint"),
        },
        "config": config,
        "peftConfig": peft_config,
        "environment": environment,
        "files": files,
        "totalBytes": sum(int(item["sizeBytes"]) for item in files),
    }
    (adapter_dir / "adapterlab_manifest.json").write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    # Rebuild after writing the manifest itself.
    files = build_file_manifest(adapter_dir)
    manifest["files"] = files
    manifest["totalBytes"] = sum(int(item["sizeBytes"]) for item in files)
    (adapter_dir / "adapterlab_manifest.json").write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    return manifest
