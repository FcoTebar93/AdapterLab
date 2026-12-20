from __future__ import annotations

import shutil
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import psycopg
from psycopg.types.json import Jsonb


def register_adapter_version(
    conn: psycopg.Connection,
    *,
    project_id: str,
    training_run_id: str,
    adapter_name: str,
    base_model_id: str,
    peft_config: dict[str, Any],
    training_manifest: dict[str, Any],
    artifact_files: list[dict[str, Any]],
    total_bytes: int,
    staging_adapter_dir: Any,
    data_dir: Any,
) -> dict[str, Any]:
    """Register Adapter + AdapterVersion and move artifacts into the durable storage key."""
    staging_adapter_dir = Path(staging_adapter_dir)
    data_dir = Path(data_dir)
    now = datetime.now(UTC)

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, adapter_id, version_number, total_bytes, status
            FROM adapter_versions
            WHERE training_run_id = %s
            LIMIT 1
            """,
            (training_run_id,),
        )
        existing = cur.fetchone()
        if existing is not None:
            return {
                "adapter_id": str(existing["adapter_id"]),
                "adapter_version_id": str(existing["id"]),
                "version_number": int(existing["version_number"]),
                "total_bytes": int(existing["total_bytes"]),
            }

        cur.execute(
            """
            SELECT id FROM adapters
            WHERE project_id = %s AND lower(name) = lower(%s)
            LIMIT 1
            """,
            (project_id, adapter_name),
        )
        adapter_row = cur.fetchone()
        if adapter_row is None:
            adapter_id = str(uuid.uuid4())
            cur.execute(
                """
                INSERT INTO adapters (
                    id, project_id, name, description, base_model_id, created_at, updated_at
                )
                VALUES (%s, %s, %s, NULL, %s, %s, %s)
                """,
                (adapter_id, project_id, adapter_name, base_model_id, now, now),
            )
        else:
            adapter_id = str(adapter_row["id"])
            cur.execute(
                """
                UPDATE adapters SET updated_at = %s, base_model_id = %s WHERE id = %s
                """,
                (now, base_model_id, adapter_id),
            )

        cur.execute(
            """
            SELECT COALESCE(MAX(version_number), 0) AS max_version
            FROM adapter_versions
            WHERE adapter_id = %s
            """,
            (adapter_id,),
        )
        version_number = int(cur.fetchone()["max_version"]) + 1
        adapter_version_id = str(uuid.uuid4())
        root_key = (
            f"projects/{project_id}/adapters/{adapter_id}/versions/{adapter_version_id}/adapter"
        )
        dest_dir = data_dir / root_key
        dest_dir.parent.mkdir(parents=True, exist_ok=True)
        if dest_dir.exists():
            shutil.rmtree(dest_dir)
        shutil.copytree(staging_adapter_dir, dest_dir)

        artifact_manifest = {
            "files": artifact_files,
            "rootStorageKey": root_key,
        }

        cur.execute(
            """
            INSERT INTO adapter_versions (
                id, adapter_id, version_number, training_run_id, base_model_id, peft_type,
                adapter_config_json, training_manifest_json, artifact_manifest_json,
                status, total_bytes, created_at
            )
            VALUES (%s, %s, %s, %s, %s, 'LORA', %s, %s, %s, 'READY', %s, %s)
            """,
            (
                adapter_version_id,
                adapter_id,
                version_number,
                training_run_id,
                base_model_id,
                Jsonb(peft_config),
                Jsonb(training_manifest),
                Jsonb(artifact_manifest),
                total_bytes,
                now,
            ),
        )

        for item in artifact_files:
            relative = str(item["relativePath"])
            storage_key = f"{root_key}/{relative}"
            file_path = dest_dir / relative
            cur.execute(
                """
                INSERT INTO artifacts (
                    id, project_id, owner_type, owner_id, kind, storage_key, filename,
                    content_type, format, checksum_sha256, size_bytes, created_at
                )
                VALUES (
                    %s, %s, 'ADAPTER_VERSION', %s, 'ADAPTER_FILE', %s, %s, NULL, NULL, %s, %s, %s
                )
                """,
                (
                    str(uuid.uuid4()),
                    project_id,
                    adapter_version_id,
                    storage_key,
                    Path(relative).name,
                    item["checksumSha256"],
                    int(item["sizeBytes"]),
                    now,
                ),
            )
            if not file_path.exists():
                raise FileNotFoundError(f"Expected adapter file missing after copy: {file_path}")

    conn.commit()
    return {
        "adapter_id": adapter_id,
        "adapter_version_id": adapter_version_id,
        "version_number": version_number,
        "total_bytes": total_bytes,
    }

