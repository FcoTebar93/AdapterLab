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
import { Banner } from '../components/Banner';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { ProjectGate } from '../components/ProjectGate';
import { useT } from '../state/locale';
import { useProject } from '../state/project';

export function DatasetsPage() {
  const t = useT();
  const { selectedId } = useProject();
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
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);
  const [pendingTombstone, setPendingTombstone] = useState<string | null>(null);

  async function refreshDatasets(signal?: AbortSignal) {
    if (!selectedId) {
      setDatasets([]);
      setSelectedDatasetId(null);
      setVersions([]);
      return;
    }
    const items = await listDatasets(selectedId, signal);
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
  }, [selectedId]);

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
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const dataset = await createDataset(selectedId, {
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

  async function onConfirmTombstone() {
    if (!pendingTombstone) return;
    setBusy(true);
    setError(null);
    try {
      await tombstoneDatasetVersion(pendingTombstone);
      setPreview(null);
      setPendingTombstone(null);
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

  async function onConfirmDeleteDataset() {
    if (!pendingDelete) return;
    setBusy(true);
    setError(null);
    try {
      await deleteDataset(pendingDelete.id);
      if (selectedDatasetId === pendingDelete.id) {
        setSelectedDatasetId(null);
      }
      setPendingDelete(null);
      await refreshDatasets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete dataset');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ProjectGate>
      <main className="page">
        <PageHeader title={t('datasets.title')} lede={t('datasets.lede')} />

        {error ? <Banner tone="error">{error}</Banner> : null}
        {message ? <Banner tone="ok">{message}</Banner> : null}

        <section className="panel">
          <div className="panel-header">
            <h2>{t('datasets.create')}</h2>
          </div>
          <form className="stack-form" onSubmit={onCreateDataset}>
            <label>
              {t('projects.name')}
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={160}
                required
                placeholder="sft-chat"
              />
            </label>
            <label>
              {t('projects.description')}
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={2}
                placeholder={t('projects.descriptionPlaceholder')}
              />
            </label>
            <button type="submit" disabled={busy || !name.trim()}>
              {t('common.create')}
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>{t('datasets.title')}</h2>
            <span className="muted">{t('common.total', { count: datasets.length })}</span>
          </div>
          {datasets.length === 0 ? (
            <EmptyState title={t('empty.noDatasets')} />
          ) : (
            <ul className="entity-list">
              {datasets.map((dataset) => {
                const selected = dataset.id === selectedDatasetId;
                return (
                  <li key={dataset.id} className={selected ? 'entity-item selected' : 'entity-item'}>
                    <div>
                      <strong>{dataset.name}</strong>
                      <p className="muted">{dataset.description || t('common.noDescription')}</p>
                      {selected ? <span className="badge status-ok">{t('common.selected')}</span> : null}
                    </div>
                    <div className="entity-actions">
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => setSelectedDatasetId(dataset.id)}
                        disabled={selected}
                      >
                        {t('common.open')}
                      </button>
                      <button
                        type="button"
                        className="danger"
                        onClick={() => setPendingDelete({ id: dataset.id, name: dataset.name })}
                        disabled={busy}
                      >
                        {t('common.delete')}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {selectedDatasetId ? (
          <section className="panel">
            <div className="panel-header">
              <h2>{t('datasets.upload')}</h2>
            </div>
            <form className="stack-form" onSubmit={onUploadVersion}>
              <label>
                {t('datasets.schema')}
                <select
                  value={schemaType}
                  onChange={(event) => setSchemaType(event.target.value as DatasetSchemaType)}
                >
                  <option value="CONVERSATIONAL">Conversational messages</option>
                  <option value="PROMPT_COMPLETION">Prompt / completion</option>
                </select>
              </label>
              <p className="muted">{t('datasets.schemaHelp')}</p>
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
                        {t('training.seed')}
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
        ) : null}

        {selectedDatasetId ? (
          <section className="panel">
            <div className="panel-header">
              <h2>{t('datasets.versions')}</h2>
              <span className="muted">{t('common.total', { count: versions.length })}</span>
            </div>
            {versions.length === 0 ? (
              <EmptyState title={t('empty.noReadyDataset')} actionLabel={t('empty.noDatasetsCta')} />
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
                      {version.status === 'INVALID' && version.validationReport.errors[0] ? (
                        <p className="form-error">
                          {version.validationReport.errors[0].message}
                          {version.validationReport.errors.length > 1
                            ? ` (+${version.validationReport.errors.length - 1} more)`
                            : ''}
                        </p>
                      ) : null}
                      {version.status === 'READY' ? (
                        <span className="badge status-ok">{t('datasets.ready')}</span>
                      ) : null}
                      {version.status === 'INVALID' ? (
                        <span className="badge status-error">INVALID</span>
                      ) : null}
                      {version.status === 'DELETING' ? (
                        <span className="badge status-degraded">TOMBSTONED</span>
                      ) : null}
                    </div>
                    <div className="entity-actions">
                      <button
                        type="button"
                        className="ghost"
                        disabled={busy || version.status !== 'READY'}
                        onClick={() => void onPreview(version.id)}
                      >
                        {t('datasets.preview')}
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={busy || version.status === 'DELETING'}
                        onClick={() => setPendingTombstone(version.id)}
                      >
                        {t('datasets.removeVersion')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {preview ? (
          <section className="panel">
            <div className="panel-header">
              <h2>{t('datasets.preview')}</h2>
              <span className="muted">
                {preview.items.length} rows{preview.truncated ? ' (truncated)' : ''}
              </span>
            </div>
            <pre className="code-block">{JSON.stringify(preview.items, null, 2)}</pre>
          </section>
        ) : null}

        <ConfirmDialog
          open={Boolean(pendingDelete)}
          message={t('datasets.confirmDelete', { name: pendingDelete?.name ?? '' })}
          confirmLabel={t('common.delete')}
          danger
          busy={busy}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void onConfirmDeleteDataset()}
        />
        <ConfirmDialog
          open={Boolean(pendingTombstone)}
          message={t('datasets.removeVersion')}
          confirmLabel={t('datasets.removeVersion')}
          danger
          busy={busy}
          onCancel={() => setPendingTombstone(null)}
          onConfirm={() => void onConfirmTombstone()}
        />
      </main>
    </ProjectGate>
  );
}