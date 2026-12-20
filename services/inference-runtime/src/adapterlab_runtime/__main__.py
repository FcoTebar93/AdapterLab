from __future__ import annotations

import argparse
import logging
import sys

from adapterlab_runtime import __version__


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="adapterlab-runtime")
    parser.add_argument("--version", action="store_true", help="Print version and exit")
    sub = parser.add_subparsers(dest="command")

    serve = sub.add_parser("serve", help="Serve a local Transformers+PEFT endpoint")
    serve.add_argument("--host", default="127.0.0.1")
    serve.add_argument("--port", type=int, required=True)
    serve.add_argument("--base-model", required=True)
    serve.add_argument("--revision", required=True)
    serve.add_argument("--adapter-path", required=True)
    serve.add_argument(
        "--dtype",
        default="auto",
        choices=["auto", "float16", "bfloat16", "float32"],
    )
    serve.add_argument("--cors-origin", default="http://127.0.0.1:5173")
    return parser


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.version or args.command is None:
        print(f"adapterlab-runtime {__version__}")
        if args.command is None and not args.version:
            print("Use `serve` to start the local inference endpoint.")
        return 0

    if args.command == "serve":
        if args.host != "127.0.0.1":
            print("Refusing to bind non-loopback host in v1; use 127.0.0.1", file=sys.stderr)
            return 2

        import uvicorn

        from adapterlab_runtime.model_loader import STATE, load_model
        from adapterlab_runtime.server import create_app

        app = create_app(cors_origin=args.cors_origin)

        @app.on_event("startup")
        def _startup() -> None:  # noqa: ANN202
            try:
                load_model(
                    base_model=args.base_model,
                    revision=args.revision,
                    adapter_path=args.adapter_path,
                    dtype=args.dtype,
                )
            except Exception as exc:  # noqa: BLE001
                STATE.load_error = str(exc)
                logging.getLogger(__name__).exception("Model load failed")

        uvicorn.run(app, host=args.host, port=args.port, log_level="info")
        return 0

    parser.print_help()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
