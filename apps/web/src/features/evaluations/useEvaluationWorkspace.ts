import type {
  Adapter,
  AdapterVersion,
  ComputeTarget,
  Dataset,
  DatasetVersion,
  EvaluationReportResponse,
  EvaluationRun,
} from '@adapterlab/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import { listAdapterVersions, listAdapters } from '../../api/adapters';
import { listComputeTargets } from '../../api/agents';
import { listDatasetVersions, listDatasets } from '../../api/datasets';
import {
  createEvaluationRun,
  getEvaluationReport,
  listEvaluationRuns,
} from '../../api/evaluations';
import { useProject } from '../../state/project';

export function useEvaluationWorkspace() {
  const { selectedId } = useProject();
  const [runs, setRuns] = useState<EvaluationRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [report, setReport] = useState<EvaluationReportResponse | null>(null);
  const [adapters, setAdapters] = useState<Adapter[]>([]);
  const [versions, setVersions] = useState<AdapterVersion[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [datasetVersions, setDatasetVersions] = useState<DatasetVersion[]>([]);
  const [name, setName] = useState('Base vs adapter eval');
  const [adapterId, setAdapterId] = useState('');
  const [adapterVersionId, setAdapterVersionId] = useState('');
  const [datasetId, setDatasetId] = useState('');
  const [datasetVersionId, setDatasetVersionId] = useState('');
  const [maxSamples, setMaxSamples] = useState('8');
  const [maxNewTokens, setMaxNewTokens] = useState('64');
  const [seed, setSeed] = useState('42');
  const [compatibilityMode, setCompatibilityMode] = useState(false);
  const [computeLoss, setComputeLoss] = useState(false);
  const [computeTargets, setComputeTargets] = useState<ComputeTarget[]>([]);
  const [computeTargetId, setComputeTargetId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedRun = runs.find((run) => run.id === selectedRunId) ?? null;
  const readyVersions = versions.filter((item) => item.status === 'READY');

  async function refresh(signal?: AbortSignal) {
    if (!selectedId) {
      setRuns([]);
      setSelectedRunId(null);
      return;
    }
    const [runItems, adapterItems, datasetItems, targets] = await Promise.all([
      listEvaluationRuns(selectedId, undefined, signal),
      listAdapters(selectedId, signal),
      listDatasets(selectedId, signal),
      listComputeTargets(signal),
    ]);
    setRuns(runItems);
    setAdapters(adapterItems);
    setDatasets(datasetItems);
    const usable = targets.filter((item) => item.status !== 'REVOKED');
    setComputeTargets(usable);
    if (!computeTargetId) {
      const local = usable.find((item) => item.providerType === 'LOCAL');
      setComputeTargetId(local?.id ?? usable[0]?.id ?? '');
    }
    if (selectedRunId && runItems.some((item) => item.id === selectedRunId)) return;
    setSelectedRunId(runItems[0]?.id ?? null);
  }

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load evaluations');
    });
    return () => controller.abort();
  }, [selectedId]);

  useEffect(() => {
    if (!adapterId) {
      setVersions([]);
      setAdapterVersionId('');
      return;
    }
    const controller = new AbortController();
    void listAdapterVersions(adapterId, controller.signal)
      .then((items) => {
        setVersions(items);
        const ready = items.find((item) => item.status === 'READY');
        setAdapterVersionId(ready?.id ?? '');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load adapter versions');
      });
    return () => controller.abort();
  }, [adapterId]);

  useEffect(() => {
    if (!datasetId || !selectedId) {
      setDatasetVersions([]);
      setDatasetVersionId('');
      return;
    }
    const controller = new AbortController();
    void listDatasetVersions(datasetId, controller.signal)
      .then((items) => {
        setDatasetVersions(items);
        const ready = items.find((item) => item.status === 'READY');
        setDatasetVersionId(ready?.id ?? '');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load dataset versions');
      });
    return () => controller.abort();
  }, [datasetId, selectedId]);

  useEffect(() => {
    if (!selectedRunId) {
      setReport(null);
      return;
    }
    const controller = new AbortController();
    void getEvaluationReport(selectedRunId, controller.signal)
      .then((payload) => setReport(payload))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setReport(null);
        setError(err instanceof Error ? err.message : 'Failed to load report');
      });
    return () => controller.abort();
  }, [selectedRunId, selectedRun?.status]);

  useEffect(() => {
    if (!selectedRun || ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(selectedRun.status)) return;
    const timer = window.setInterval(() => {
      void refresh().catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [selectedRun?.id, selectedRun?.status]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const run = await createEvaluationRun(selectedId, {
        name: name.trim(),
        adapterVersionId,
        datasetVersionId,
        seed: Number(seed) || 42,
        maxSamples: Number(maxSamples) || 8,
        maxNewTokens: Number(maxNewTokens) || 64,
        temperature: 0,
        topP: 1,
        doSample: false,
        compatibilityMode,
        computeLoss,
        computeTargetId: computeTargetId || null,
      });
      setMessage(`Evaluation queued (${run.id.slice(0, 8)}…)`);
      await refresh();
      setSelectedRunId(run.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create evaluation');
    } finally {
      setBusy(false);
    }
  }

  return {
    runs,
    selectedRunId,
    setSelectedRunId,
    report,
    adapters,
    versions,
    datasets,
    datasetVersions,
    name,
    setName,
    adapterId,
    setAdapterId,
    adapterVersionId,
    setAdapterVersionId,
    datasetId,
    setDatasetId,
    datasetVersionId,
    setDatasetVersionId,
    maxSamples,
    setMaxSamples,
    maxNewTokens,
    setMaxNewTokens,
    seed,
    setSeed,
    compatibilityMode,
    setCompatibilityMode,
    computeLoss,
    setComputeLoss,
    computeTargets,
    computeTargetId,
    setComputeTargetId,
    error,
    message,
    busy,
    selectedRun,
    readyVersions,
    onSubmit,
  };
}
