import type {
  BaseModel,
  Dataset,
  DatasetVersion,
  JobEvent,
  TrainingPreset,
  TrainingRun,
} from '@adapterlab/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import { listDatasetVersions, listDatasets } from '../api/datasets';
import { cancelJob, listJobEvents, openJobEventStream } from '../api/jobs';
import { listResolvedModels } from '../api/models';
import { getSelectedProjectId, listProjects } from '../api/projects';
import { createTrainingRun, listTrainingPresets, listTrainingRuns } from '../api/training';

export function TrainingPage() {
  const [projectId, setProjectId] = useState<string | null>(getSelectedProjectId());
  const [projectName, setProjectName] = useState<string | null>(null);
  const [runs, setRuns] = useState<TrainingRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [models, setModels] = useState<BaseModel[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [versions, setVersions] = useState<DatasetVersion[]>([]);
  const [events, setEvents] = useState<JobEvent[]>([]);
  const [name, setName] = useState('LoRA SFT run');
  const [adapterName, setAdapterName] = useState('my-adapter');
  const [baseModelId, setBaseModelId] = useState('');
  const [datasetId, setDatasetId] = useState('');
  const [datasetVersionId, setDatasetVersionId] = useState('');
  const [preset, setPreset] = useState<TrainingPreset>('QUICK');
  const [seed, setSeed] = useState('42');
  const [maxSteps, setMaxSteps] = useState('20');
  const [presetNotes, setPresetNotes] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedRun = runs.find((run) => run.id === selectedRunId) ?? null;

  async function refresh(signal?: AbortSignal) {
    const selected = getSelectedProjectId();
    setProjectId(selected);
    if (!selected) {
      setRuns([]);
      setSelectedRunId(null);
      setProjectName(null);
      return;
    }
    const projects = await listProjects(signal);
    setProjectName(projects.find((item) => item.id === selected)?.name ?? null);
    const [runItems, modelItems, datasetItems, presets] = await Promise.all([
      listTrainingRuns(selected, signal),
      listResolvedModels(signal),
      listDatasets(selected, signal),
      listTrainingPresets(signal),
    ]);
    setRuns(runItems);
    setModels(modelItems);
    setDatasets(datasetItems);
    const note = presets.find((item) => item.preset === preset);
    setPresetNotes(note?.description ?? '');
    if (!baseModelId && modelItems[0]) setBaseModelId(modelItems[0].id);
    if (!datasetId && datasetItems[0]) setDatasetId(datasetItems[0].id);
    if (selectedRunId && runItems.some((item) => item.id === selectedRunId)) return;
    setSelectedRunId(runItems[0]?.id ?? null);
  }

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load training');
    });
    return () => controller.abort();
  }, []);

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

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!projectId) return;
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
        quantizationMode: 'NONE' as const,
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
      const run = await createTrainingRun(projectId, body);
      setMessage(`Queued training run ${run.id}`);
      setSelectedRunId(run.id);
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
      setMessage('Cancellation requested');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setBusy(false);
    }
  }

  if (!projectId) {
    return (
      <main className="page">
        <section className="hero">
          <p className="eyebrow">Phase 4</p>
          <h1>Training</h1>
          <p className="lede">Select a project first to configure LoRA SFT runs.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="page">
      <section className="hero">
        <p className="eyebrow">Phase 4 · {projectName}</p>
        <h1>Training</h1>
        <p className="lede">
          Configure SFT + LoRA against a pinned base model and a READY dataset version. Progress
          streams from the job timeline.
        </p>
      </section>

      {error ? <p className="banner error">{error}</p> : null}
      {message ? <p className="banner ok">{message}</p> : null}

      <section className="panel">
        <h2>New run</h2>
        <form className="stack" onSubmit={onSubmit}>
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={160} />
          </label>
          <label>
            Adapter name
            <input
              value={adapterName}
              onChange={(e) => setAdapterName(e.target.value)}
              required
              maxLength={160}
            />
          </label>
          <label>
            Base model
            <select value={baseModelId} onChange={(e) => setBaseModelId(e.target.value)} required>
              {models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.modelId}@{model.revision.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Dataset
            <select value={datasetId} onChange={(e) => setDatasetId(e.target.value)} required>
              {datasets.map((dataset) => (
                <option key={dataset.id} value={dataset.id}>
                  {dataset.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Dataset version (READY)
            <select
              value={datasetVersionId}
              onChange={(e) => setDatasetVersionId(e.target.value)}
              required
            >
              {versions.map((version) => (
                <option key={version.id} value={version.id}>
                  v{version.versionNumber} · {version.trainRowCount} train rows
                </option>
              ))}
            </select>
          </label>
          <label>
            Preset
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value as TrainingPreset)}
            >
              <option value="QUICK">Quick</option>
              <option value="BALANCED">Balanced</option>
              <option value="CUSTOM">Custom</option>
            </select>
          </label>
          {presetNotes ? <p className="muted">{presetNotes}</p> : null}
          <label>
            Seed
            <input value={seed} onChange={(e) => setSeed(e.target.value)} inputMode="numeric" />
          </label>
          {preset === 'CUSTOM' ? (
            <label>
              Max steps (optional)
              <input value={maxSteps} onChange={(e) => setMaxSteps(e.target.value)} />
            </label>
          ) : null}
          <p className="muted">Quantization: NONE (QLoRA arrives in Phase 5).</p>
          <button type="submit" disabled={busy || !baseModelId || !datasetVersionId}>
            {busy ? 'Queueing…' : 'Start training'}
          </button>
        </form>
      </section>

      <section className="panel">
        <h2>Runs</h2>
        {runs.length === 0 ? (
          <p className="muted">No training runs yet.</p>
        ) : (
          <ul className="list">
            {runs.map((run) => (
              <li key={run.id}>
                <button
                  type="button"
                  className={run.id === selectedRunId ? 'list-item active' : 'list-item'}
                  onClick={() => setSelectedRunId(run.id)}
                >
                  <strong>{run.name}</strong>
                  <span>
                    {run.status} · {run.preset} · seed {run.seed}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {selectedRun ? (
        <section className="panel">
          <h2>Run detail</h2>
          <dl className="meta">
            <div>
              <dt>Status</dt>
              <dd>{selectedRun.status}</dd>
            </div>
            <div>
              <dt>Job</dt>
              <dd>{selectedRun.jobId ?? '—'}</dd>
            </div>
            <div>
              <dt>Adapter version</dt>
              <dd>{selectedRun.adapterVersionId ?? '—'}</dd>
            </div>
            <div>
              <dt>Config</dt>
              <dd>
                rank {selectedRun.config.adapter.rank} · lr{' '}
                {selectedRun.config.optimization.learningRate} · maxSteps{' '}
                {selectedRun.config.optimization.maxSteps ?? '∞'}
              </dd>
            </div>
            {selectedRun.failureMessage ? (
              <div>
                <dt>Failure</dt>
                <dd>
                  {selectedRun.failureCode}: {selectedRun.failureMessage}
                </dd>
              </div>
            ) : null}
          </dl>
          {selectedRun.jobId &&
          !['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(selectedRun.status) ? (
            <button type="button" onClick={() => void onCancel()} disabled={busy}>
              Request cancel
            </button>
          ) : null}
          <h3>Timeline</h3>
          {events.length === 0 ? (
            <p className="muted">Waiting for worker events…</p>
          ) : (
            <ol className="timeline">
              {events.map((event) => (
                <li key={event.id}>
                  <code>{event.eventType}</code>{' '}
                  <span className="muted">{new Date(event.createdAt).toLocaleTimeString()}</span>
                  <pre>{JSON.stringify(event.payload, null, 2)}</pre>
                </li>
              ))}
            </ol>
          )}
        </section>
      ) : null}
    </main>
  );
}
