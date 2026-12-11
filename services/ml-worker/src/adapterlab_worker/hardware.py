from __future__ import annotations

import os
import platform
import sys
from datetime import UTC, datetime
from typing import Any


def _cpu_model() -> str | None:
    if platform.system() == "Windows":
        return platform.processor() or os.environ.get("PROCESSOR_IDENTIFIER")
    try:
        with open("/proc/cpuinfo", encoding="utf-8") as handle:
            for line in handle:
                if line.lower().startswith("model name"):
                    return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or None


def _memory_stats() -> tuple[float, float | None]:
    """Return (total_mb, available_mb)."""
    if hasattr(os, "sysconf"):
        try:
            page_size = os.sysconf("SC_PAGE_SIZE")
            total_pages = os.sysconf("SC_PHYS_PAGES")
            available_pages = os.sysconf("SC_AVPHYS_PAGES")
            total_mb = (page_size * total_pages) / (1024 * 1024)
            available_mb = (page_size * available_pages) / (1024 * 1024)
            return float(total_mb), float(available_mb)
        except (ValueError, OSError, AttributeError):
            pass

    if platform.system() == "Windows":
        try:
            import ctypes

            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [
                    ("dwLength", ctypes.c_ulong),
                    ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong),
                    ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong),
                    ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong),
                    ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
                ]

            stat = MEMORYSTATUSEX()
            stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):
                total_mb = stat.ullTotalPhys / (1024 * 1024)
                available_mb = stat.ullAvailPhys / (1024 * 1024)
                return float(total_mb), float(available_mb)
        except Exception:  # noqa: BLE001 - best-effort probe
            pass

    return 0.0, None


def _probe_torch() -> dict[str, Any]:
    try:
        import torch
    except Exception as exc:  # noqa: BLE001 - optional dependency
        return {
            "available": False,
            "version": None,
            "cuda_build": None,
            "import_error": str(exc),
        }

    cuda_build = None
    try:
        cuda_build = getattr(torch.version, "cuda", None)
    except Exception:  # noqa: BLE001
        cuda_build = None

    return {
        "available": True,
        "version": getattr(torch, "__version__", None),
        "cuda_build": cuda_build,
        "torch": torch,
    }


def _probe_cuda(torch_info: dict[str, Any]) -> dict[str, Any]:
    torch_mod = torch_info.get("torch")
    if torch_mod is None:
        reason = torch_info.get("import_error") or "PyTorch is not installed in this environment."
        return {
            "available": False,
            "device_count": 0,
            "reason_unavailable": (
                f"{reason} Install a CPU or CUDA PyTorch build before GPU training."
            ),
            "devices": [],
        }

    try:
        cuda_available = bool(torch_mod.cuda.is_available())
    except Exception as exc:  # noqa: BLE001
        return {
            "available": False,
            "device_count": 0,
            "reason_unavailable": f"Failed to query CUDA availability: {exc}",
            "devices": [],
        }

    if not cuda_available:
        reason_parts = [
            "torch.cuda.is_available() returned False.",
        ]
        if not torch_info.get("cuda_build"):
            reason_parts.append("This PyTorch build was compiled without CUDA.")
        else:
            reason_parts.append(
                "A CUDA-enabled PyTorch build is present, but no usable NVIDIA "
                "driver/GPU was detected."
            )
        return {
            "available": False,
            "device_count": 0,
            "reason_unavailable": " ".join(reason_parts),
            "devices": [],
        }

    devices: list[dict[str, Any]] = []
    try:
        count = int(torch_mod.cuda.device_count())
    except Exception as exc:  # noqa: BLE001
        return {
            "available": False,
            "device_count": 0,
            "reason_unavailable": f"CUDA reported available but device_count failed: {exc}",
            "devices": [],
        }

    for index in range(count):
        name = None
        total_memory_mb = None
        compute_capability = None
        try:
            name = torch_mod.cuda.get_device_name(index)
        except Exception:  # noqa: BLE001
            name = f"cuda:{index}"
        try:
            props = torch_mod.cuda.get_device_properties(index)
            total_memory_mb = float(getattr(props, "total_memory", 0) / (1024 * 1024))
            major = getattr(props, "major", None)
            minor = getattr(props, "minor", None)
            if major is not None and minor is not None:
                compute_capability = f"{major}.{minor}"
        except Exception:  # noqa: BLE001
            pass
        devices.append(
            {
                "index": index,
                "name": name or f"cuda:{index}",
                "totalMemoryMb": total_memory_mb,
                "computeCapability": compute_capability,
            }
        )

    return {
        "available": True,
        "device_count": count,
        "reason_unavailable": None,
        "devices": devices,
    }


def probe_hardware() -> dict[str, Any]:
    """Collect an honest hardware capability snapshot without loading model weights."""
    total_mb, available_mb = _memory_stats()
    torch_info = _probe_torch()
    cuda_info = _probe_cuda(torch_info)

    logical_cores = os.cpu_count() or 1
    physical_cores = None
    try:
        import psutil  # type: ignore

        physical_cores = psutil.cpu_count(logical=False)
        if available_mb is None:
            vm = psutil.virtual_memory()
            total_mb = vm.total / (1024 * 1024)
            available_mb = vm.available / (1024 * 1024)
    except Exception:  # noqa: BLE001 - psutil is optional
        physical_cores = None

    return {
        "os": {
            "platform": platform.system() or "unknown",
            "release": platform.release() or "unknown",
            "arch": platform.machine() or "unknown",
        },
        "cpu": {
            "model": _cpu_model(),
            "physicalCores": physical_cores,
            "logicalCores": int(logical_cores),
        },
        "memory": {
            "totalMb": round(float(total_mb), 2),
            "availableMb": None if available_mb is None else round(float(available_mb), 2),
        },
        "python": {
            "version": platform.python_version(),
            "executable": sys.executable,
        },
        "torch": {
            "available": bool(torch_info.get("available")),
            "version": torch_info.get("version"),
            "cudaBuild": torch_info.get("cuda_build"),
        },
        "cuda": {
            "available": bool(cuda_info.get("available")),
            "deviceCount": int(cuda_info.get("device_count") or 0),
            "reasonUnavailable": cuda_info.get("reason_unavailable"),
            "devices": cuda_info.get("devices") or [],
        },
        "probedAt": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
    }
