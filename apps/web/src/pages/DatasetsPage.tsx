import type {
  Dataset,
  DatasetPreviewResponse,
  DatasetSchemaType,
  DatasetSplitMode,
  DatasetVersion,
} from '@adapterlab/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import {
  createDataset,
  deleteDataset,
  listDatasetVersions,
  listDatasets,
  previewDatasetVersion,
  tombstoneDatasetVersion,
  uploadDatasetVersion,
} from '../api/datasets';
import { getSelectedProjectId, listProjects } from '../api/projects';

export function DatasetsPage() {
  const [projectId, setProjectId] = useState<string | null>(getSelectedProjectId());
  const [projectName, setProjectName] = useState<string | null>(null);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(null);
  const [versions, setVersions] = useState<DatasetVersion[]>([]);
  const [preview, setPreview] = useState<DatasetPreviewResponse | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [schemaType, setSchemaType] = useState<DatasetSchemaType>('CONVERSATIONAL');
  const [splitMode, setSplitMode] = useState<DatasetSplitMode>('NONE');
  const [validationRatio, setValidationRatio] = useState('0.1');
  const [seed, setSeed] = useState('42');
  const [trainFile, setTrainFile] = useState<File | null>(null);
  const [validationFile, setValidationFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refreshDatasets(signal?: AbortSignal) {
    const selected = getSelectedProjectId();
    setProjectId(selected);
    if (!selected) {
      setDatasets([]);
      setSelectedDatasetId(null);
      setVersions([]);
      setProjectName(null);
      return;
    }
    const projects = await listProjects(signal);
    setProjectName(projects.find((item) => item.id === selected)?.name ?? null);
    const items = await listDatasets(selected, signal);
    setDatasets(items);
    if (selectedDatasetId && items.some((item) => item.id === selectedDatasetId)) {
      return;
    }
    setSelectedDatasetId(items[0]?.id ?? null);
  }

  async function refreshVersions(datasetId: string, signal?: AbortSignal) {
    const items = await listDatasetVersions(datasetId, signal);
    setVersions(items);
  }

  useEffect(() => {
    const controller = new AbortController();
    void refreshDatasets(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load datasets');
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!selectedDatasetId) {
      setVersions([]);
      setPreview(null);
      return;
    }
    const controller = new AbortController();
    void refreshVersions(selectedDatasetId, controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load versions');
    });
    return () => controller.abort();
  }, [selectedDatasetId]);

  async function onCreateDataset(event: FormEvent) {
    event.preventDefault();
    if (!projectId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const dataset = await createDataset(projectId, {
        name,
        description: description.trim() ? description.trim() : null,
      });
      setName('');
      setDescription('');
      setSelectedDatasetId(dataset.id);
      setMessage(`Created dataset ${dataset.name}`);
      await refreshDatasets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create dataset');
    } finally {
      setBusy(false);
    }
  }

  async function onUploadVersion(event: FormEvent) {
    event.preventDefault();
    if (!selectedDatasetId || !trainFile) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const effectiveSplit: DatasetSplitMode =
        validationFile ? 'EXPLICIT' : splitMode === 'DETERMINISTIC' ? 'DETERMINISTIC' : 'NONE';
      const version = await uploadDatasetVersion(selectedDatasetId, trainFile, {
        schemaType,
        splitMode: effectiveSplit,
        validationRatio:
          effectiveSplit === 'DETERMINISTIC' ? Number(validationRatio) : null,
        seed: effectiveSplit === 'DETERMINISTIC' ? Number(seed) : null,
        validationFile,
      });
      setTrainFile(null);
      setValidationFile(null);
      setMessage(
        version.status === 'READY'
          ? `Version v${version.versionNumber} is READY (${version.rowCount} rows)`
          : `Version v${version.versionNumber} is ${version.status} — see validation report`,
      );
      await refreshVersions(selectedDatasetId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  }

  async function onPreview(versionId: string) {
    setBusy(true);
    setError(null);
    try {
      setPreview(await previewDatasetVersion(versionId, 8));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setBusy(false);
    }
  }

  async function onTombstone(versionId: string) {
    setBusy(true);
    setError(null);
    try {
      await tombstoneDatasetVersion(versionId);
      setPreview(null);
      if (selectedDatasetId) {
        await refreshVersions(selectedDatasetId);
      }
      setMessage('Version tombstoned; artifacts removed');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not tombstone version');
    } finally {
      setBusy(false);
    }
  }

  async function onDeleteDataset(id: string) {
    setBusy(true);
    setError(null);
    try {
      await deleteDataset(id);
      if (selectedDatasetId === id) {
        setSelectedDatasetId(null);
      }
      await refreshDatasets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete dataset');
    } finally {
      setBusy(false);
    }
  }

  if (!projectId) {
    return (
      <main className="page">
        <section className="hero">
          <p className="eyebrow">Phase 2</p>
          <h1>Datasets</h1>
          <p className="lede">
            Select a project first. Datasets are scoped to the locally selected project.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="page">
      <section className="hero">
        <p className="eyebrow">Phase 2</p>
        <h1>Datasets</h1>
        <p className="lede">
          Import JSONL, validate conversational or prompt-completion schemas, and pin immutable
          versions for project <strong>{projectName ?? projectId}</strong>.
        </p>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Create dataset</h2>
        </div>
        <form className="stack-form" onSubmit={onCreateDataset}>
          <label>
            Name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={160}
              required
              placeholder="sft-chat"
            />
          </label>
          <label>
            Description
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={2}
              placeholder="Optional notes"
            />
          </label>
          <button type="submit" disabled={busy || !name.trim()}>
            Create dataset
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Project datasets</h2>
          <span className="muted">{datasets.length} total</span>
        </div>
        {datasets.length === 0 ? (
          <p className="muted">No datasets yet.</p>
        ) : (
          <ul className="entity-list">
            {datasets.map((dataset) => {
              const selected = dataset.id === selectedDatasetId;
              return (
                <li key={dataset.id} className={selected ? 'entity-item selected' : 'entity-item'}>
                  <div>
                    <strong>{dataset.name}</strong>
                    <p className="muted">{dataset.description || 'No description'}</p>
                    {selected && <span className="badge status-ok">Selected</span>}
                  </div>
                  <div className="entity-actions">
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => setSelectedDatasetId(dataset.id)}
                      disabled={selected}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => void onDeleteDataset(dataset.id)}
                      disabled={busy}
                    >
                      Soft-delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {selectedDatasetId && (
        <section className="panel">
          <div className="panel-header">
            <h2>Upload version</h2>
          </div>
          <form className="stack-form" onSubmit={onUploadVersion}>
            <label>
              Schema
              <select
                value={schemaType}
                onChange={(event) => setSchemaType(event.target.value as DatasetSchemaType)}
              >
                <option value="CONVERSATIONAL">Conversational messages</option>
                <option value="PROMPT_COMPLETION">Prompt / completion</option>
              </select>
            </label>
            <label>
              Train JSONL
              <input
                type="file"
                accept=".jsonl,application/x-ndjson,application/jsonl,text/plain"
                onChange={(event) => setTrainFile(event.target.files?.[0] ?? null)}
                required
              />
            </label>
            <label>
              Optional validation JSONL (explicit split)
              <input
                type="file"
                accept=".jsonl,application/x-ndjson,application/jsonl,text/plain"
                onChange={(event) => setValidationFile(event.target.files?.[0] ?? null)}
              />
            </label>
            {!validationFile && (
              <>
                <label>
                  Split mode
                  <select
                    value={splitMode}
                    onChange={(event) => setSplitMode(event.target.value as DatasetSplitMode)}
                  >
                    <option value="NONE">Train only</option>
                    <option value="DETERMINISTIC">Deterministic train/validation split</option>
                  </select>
                </label>
                {splitMode === 'DETERMINISTIC' && (
                  <>
                    <label>
                      Validation ratio (0.05–0.5)
                      <input
                        type="number"
                        min={0.05}
                        max={0.5}
                        step={0.01}
                        value={validationRatio}
                        onChange={(event) => setValidationRatio(event.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Seed
                      <input
                        type="number"
                        min={0}
                        value={seed}
                        onChange={(event) => setSeed(event.target.value)}
                        required
                      />
                    </label>
                  </>
                )}
              </>
            )}
            <button type="submit" disabled={busy || !trainFile}>
              Validate & create version
            </button>
          </form>
        </section>
      )}

      {selectedDatasetId && (
        <section className="panel">
          <div className="panel-header">
            <h2>Versions</h2>
            <span className="muted">{versions.length} total</span>
          </div>
          {versions.length === 0 ? (
            <p className="muted">No versions yet. Upload a JSONL file to create v1.</p>
          ) : (
            <ul className="entity-list">
              {versions.map((version) => (
                <li key={version.id} className="entity-item">
                  <div>
                    <strong>
                      v{version.versionNumber} · {version.status}
                    </strong>
                    <p className="muted">
                      {version.schemaType} · {version.trainRowCount} train /{' '}
                      {version.validationRowCount} validation · fingerprint{' '}
                      {version.contentFingerprint.slice(0, 12)}…
                    </p>
                    {version.status === 'INVALID' && version.validationReport.errors[0] && (
                      <p className="form-error">
                        {version.validationReport.errors[0].message}
                        {version.validationReport.errors.length > 1
                          ? ` (+${version.validationReport.errors.length - 1} more)`
                          : ''}
                      </p>
                    )}
                    {version.status === 'READY' && (
                      <span className="badge status-ok">READY</span>
                    )}
                    {version.status === 'INVALID' && (
                      <span className="badge status-error">INVALID</span>
                    )}
                    {version.status === 'DELETING' && (
                      <span className="badge status-degraded">TOMBSTONED</span>
                    )}
                  </div>
                  <div className="entity-actions">
                    <button
                      type="button"
                      className="ghost"
                      disabled={busy || version.status !== 'READY'}
                      onClick={() => void onPreview(version.id)}
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      className="danger"
                      disabled={busy || version.status === 'DELETING'}
                      onClick={() => void onTombstone(version.id)}
                    >
                      Tombstone
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {preview && (
        <section className="panel">
          <div className="panel-header">
            <h2>Preview</h2>
            <span className="muted">
              {preview.items.length} rows{preview.truncated ? ' (truncated)' : ''}
            </span>
          </div>
          <pre className="code-block">{JSON.stringify(preview.items, null, 2)}</pre>
        </section>
      )}

      {message && <p className="muted">{message}</p>}
      {error && <p className="form-error">{error}</p>}
    </main>
  );
}
