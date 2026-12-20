import type {
  BaseModel,
  ComputeTarget,
  Dataset,
  DatasetVersion,
  JobEvent,
  QuantizationMode,
  QloraCapabilityResponse,
  TrainingPreset,
  TrainingRun,
} from '@adapterlab/contracts';
import { useEffect, useState } from 'react';
import { listComputeTargets } from '../../api/agents';
import { listDatasetVersions, listDatasets } from '../../api/datasets';
import { cancelJob, listJobEvents, openJobEventStream } from '../../api/jobs';
import { listResolvedModels } from '../../api/models';
import {
  createTrainingRun,
  fetchQloraCapability,
  listTrainingPresets,
  listTrainingRuns,
} from '../../api/training';
import { useProject } from '../../state/project';

export type WizardStep = 0 | 1 | 2 | 3;

export function useTrainingWizard() {
  const { selectedId } = useProject();
  const [tab, setTab] = useState<'wizard' | 'runs'>('wizard');
  const [step, setStep] = useState<WizardStep>(0);
  const [runs, setRuns] = useState<TrainingRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [models, setModels] = useState<BaseModel[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [versions, setVersions] = useState<DatasetVersion[]>([]);
  const [events, setEvents] = useState<JobEvent[]>([]);
  const [name, setName] = useState('LoRA SFT');
  const [adapterName, setAdapterName] = useState('my-adapter');
  const [baseModelId, setBaseModelId] = useState('');
  const [datasetId, setDatasetId] = useState('');
  const [datasetVersionId, setDatasetVersionId] = useState('');
  const [preset, setPreset] = useState<TrainingPreset>('QUICK');
  const [quantizationMode, setQuantizationMode] = useState<QuantizationMode>('NONE');
  const [qloraCapability, setQloraCapability] = useState<QloraCapabilityResponse | null>(null);
  const [seed, setSeed] = useState('42');
  const [maxSteps, setMaxSteps] = useState('20');
  const [presetNotes, setPresetNotes] = useState('');
  const [computeTargets, setComputeTargets] = useState<ComputeTarget[]>([]);
  const [computeTargetId, setComputeTargetId] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedRun = runs.find((run) => run.id === selectedRunId) ?? null;
  const selectedModel = models.find((model) => model.id === baseModelId) ?? null;

  async function refresh(signal?: AbortSignal) {
    if (!selectedId) return;
    const [runItems, modelItems, datasetItems, presets, targets] = await Promise.all([
      listTrainingRuns(selectedId, signal),
      listResolvedModels(signal),
      listDatasets(selectedId, signal),
      listTrainingPresets(signal),
      listComputeTargets(signal),
    ]);
    setRuns(runItems);
    setModels(modelItems);
    setDatasets(datasetItems);
    setComputeTargets(targets.filter((item) => item.status !== 'REVOKED'));
    if (!computeTargetId) {
      const local = targets.find((item) => item.providerType === 'LOCAL');
      setComputeTargetId(local?.id ?? targets[0]?.id ?? '');
    }
    setPresetNotes(presets.find((item) => item.preset === preset)?.description ?? '');
    if (!baseModelId && modelItems[0]) setBaseModelId(modelItems[0].id);
    if (!datasetId && datasetItems[0]) setDatasetId(datasetItems[0].id);
    if (!(selectedRunId && runItems.some((item) => item.id === selectedRunId))) {
      setSelectedRunId(runItems[0]?.id ?? null);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load training');
    });
    return () => controller.abort();
  }, [selectedId]);

  useEffect(() => {
    if (!datasetId) {
      setVersions([]);
      setDatasetVersionId('');
      return;
    }
    const controller = new AbortController();
    void listDatasetVersions(datasetId, controller.signal)
      .then((items) => {
        const ready = items.filter((item) => item.status === 'READY');
        setVersions(ready);
        setDatasetVersionId(ready[0]?.id ?? '');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load dataset versions');
      });
    return () => controller.abort();
  }, [datasetId]);

  useEffect(() => {
    if (!selectedModel) {
      setQloraCapability(null);
      return;
    }
    const controller = new AbortController();
    void fetchQloraCapability(selectedModel.modelId, '4BIT_NF4', controller.signal)
      .then((capability) => {
        if (!controller.signal.aborted) setQloraCapability(capability);
      })
      .catch(() => {
        if (!controller.signal.aborted) setQloraCapability(null);
      });
    return () => controller.abort();
  }, [selectedModel?.modelId]);

  useEffect(() => {
    if (!selectedRun?.jobId) {
      setEvents([]);
      return;
    }
    let closed = false;
    const controller = new AbortController();
    void listJobEvents(selectedRun.jobId, 0, controller.signal)
      .then((items) => {
        if (!closed) setEvents(items);
      })
      .catch(() => undefined);

    const stop = openJobEventStream(selectedRun.jobId, {
      onEvent: (event) => {
        setEvents((prev) => (prev.some((item) => item.id === event.id) ? prev : [...prev, event]));
      },
      onEnd: () => {
        void refresh();
      },
    });

    return () => {
      closed = true;
      controller.abort();
      stop();
    };
  }, [selectedRun?.jobId]);

  async function onLaunch() {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const body = {
        name,
        adapterName,
        baseModelId,
        datasetVersionId,
        preset,
        seed: Number(seed) || 42,
        quantizationMode,
        computeTargetId: computeTargetId || null,
        ...(preset === 'CUSTOM'
          ? {
              custom: {
                optimization: {
                  maxSteps: Number(maxSteps) > 0 ? Number(maxSteps) : null,
                },
              },
            }
          : {}),
      };
      const run = await createTrainingRun(selectedId, body);
      setMessage(run.id);
      setSelectedRunId(run.id);
      setTab('runs');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create training run');
    } finally {
      setBusy(false);
    }
  }

  async function onCancel() {
    if (!selectedRun?.jobId) return;
    setBusy(true);
    try {
      await cancelJob(selectedRun.jobId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setBusy(false);
    }
  }

  const canNext =
    step === 0
      ? Boolean(baseModelId)
      : step === 1
        ? Boolean(datasetVersionId)
        : step === 2
          ? Boolean(preset && computeTargetId)
          : true;

  return {
    tab,
    setTab,
    step,
    setStep,
    runs,
    selectedRunId,
    setSelectedRunId,
    models,
    datasets,
    versions,
    events,
    name,
    setName,
    adapterName,
    setAdapterName,
    baseModelId,
    setBaseModelId,
    datasetId,
    setDatasetId,
    datasetVersionId,
    setDatasetVersionId,
    preset,
    setPreset,
    quantizationMode,
    setQuantizationMode,
    qloraCapability,
    seed,
    setSeed,
    maxSteps,
    setMaxSteps,
    presetNotes,
    computeTargets,
    computeTargetId,
    setComputeTargetId,
    showAdvanced,
    setShowAdvanced,
    error,
    message,
    busy,
    selectedRun,
    selectedModel,
    onLaunch,
    onCancel,
    canNext,
  };
}
