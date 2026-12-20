from __future__ import annotations

import shutil
from pathlib import Path


class LocalFilesystemArtifactStore:
    def __init__(self, data_dir: Path) -> None:
        self._data_dir = Path(data_dir)

    def resolve(self, storage_key: str) -> Path:
        return self._data_dir / storage_key

    def copy_file(self, source: Path, storage_key: str) -> Path:
        destination = self.resolve(storage_key)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, destination)
        return destination
