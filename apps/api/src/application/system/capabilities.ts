import type { EngineCapability, SystemCapabilitiesResponse } from '@adapterlab/contracts';
import type { ComputeTargetUseCases } from './compute-targets.js';
import { mapComputeTarget, parseStoredHardware } from './compute-targets.js';

function buildEngineNotes(hardware: SystemCapabilitiesResponse['hardware']): EngineCapability[] {
  const cudaAvailable = hardware?.cuda.available === true;
  const torchAvailable = hardware?.torch.available === true;
  const offlineReason =
    hardware == null
      ? 'No worker heartbeat yet. Run `uv run --package adapterlab-worker python -m adapterlab_worker --heartbeat`.'
      : null;

  return [
    {
      id: 'transformers_peft_sft',
      label: 'Transformers + PEFT SFT (LoRA)',
      available: torchAvailable,
      notes: torchAvailable
        ? cudaAvailable
          ? 'PyTorch detected with CUDA — GPU LoRA/QLoRA training is available for registry-approved models.'
          : 'PyTorch detected without CUDA — CPU/tiny-model path only until a GPU is available.'
        : offlineReason ??
          (hardware?.torch.available === false
            ? (hardware.cuda.reasonUnavailable ??
              'PyTorch is not installed in the worker environment.')
            : 'PyTorch not reported by the latest probe.'),
    },
    {
      id: 'qlora_bnb_4bit',
      label: 'QLoRA (bitsandbytes 4-bit NF4)',
      available: Boolean(cudaAvailable && torchAvailable && hardware?.os.platform.toLowerCase() !== 'darwin'),
      notes: !torchAvailable
        ? (offlineReason ?? 'PyTorch is required for QLoRA.')
        : hardware?.os.platform.toLowerCase() === 'darwin'
          ? 'QLoRA is not supported on macOS in AdapterLab v1.'
          : cudaAvailable
            ? 'CUDA visible — QLoRA (4BIT_NF4) is available for registry-approved models when bitsandbytes is installed in the worker.'
            : (hardware?.cuda.reasonUnavailable ??
              'CUDA is not available, so QLoRA cannot run on this machine.'),
    },
    {
      id: 'local_transformers_inference',
      label: 'Local Transformers + PEFT inference',
      available: torchAvailable,
      notes: torchAvailable
        ? 'Local Transformers + PEFT chat runtime is available for READY adapter versions.'
        : 'Requires PyTorch in the worker/runtime environment.',
    },
  ];
}

export class SystemCapabilitiesUseCases {
  constructor(private readonly computeTargets: ComputeTargetUseCases) {}

  async getSystemCapabilities(): Promise<SystemCapabilitiesResponse> {
    const target = await this.computeTargets.getLocalComputeTarget();
    const hardware = target ? parseStoredHardware(target.capabilitiesJson) : null;
    const notes: string[] = [];

    if (!target || !hardware) {
      notes.push(
        'Local compute target has not reported hardware yet. Start the worker heartbeat to refresh diagnostics.',
      );
    } else if (!hardware.cuda.available) {
      notes.push(
        hardware.cuda.reasonUnavailable ??
          'CUDA is unavailable on this machine. Training will be limited to CPU/tiny-model paths.',
      );
    }

    if (hardware?.torch.available === false) {
      notes.push(
        'PyTorch is not installed for the worker. Install a CPU or CUDA PyTorch build before training phases.',
      );
    }

    return {
      hardware,
      computeTarget: target ? mapComputeTarget(target) : null,
      engines: buildEngineNotes(hardware),
      notes,
    };
  }
}
