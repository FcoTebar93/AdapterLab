from adapterlab_runtime import __version__
from adapterlab_runtime.__main__ import main


def test_runtime_version() -> None:
    assert __version__ == "0.0.0"


def test_main_exits_zero() -> None:
    assert main() == 0
