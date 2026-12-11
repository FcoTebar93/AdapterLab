from __future__ import annotations

from adapterlab_runtime import __version__


def main() -> int:
    print(f"adapterlab-runtime {__version__}")
    print(
        "Phase 0 skeleton only. Local Transformers+PEFT serving is implemented in a later phase."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
