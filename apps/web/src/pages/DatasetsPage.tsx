import type { DatasetSchemaType, DatasetSplitMode } from '@adapterlab/contracts';
import { Banner } from '../components/Banner';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { ProjectGate } from '../components/ProjectGate';
import { useDatasetWorkspace } from '../features/datasets/useDatasetWorkspace';
import { useT } from '../state/locale';

export function DatasetsPage() {
  const t = useT();
  const workspace = useDatasetWorkspace();
  const {
    datasets,
    selectedDatasetId,
    setSelectedDatasetId,
    versions,
    preview,
    name,
    setName,
    description,
    setDescription,
    schemaType,
    setSchemaType,
    splitMode,
    setSplitMode,
    validationRatio,
    setValidationRatio,
    seed,
    setSeed,
    trainFile,
    setTrainFile,
    validationFile,
    setValidationFile,
    error,
    message,
    busy,
    pendingDelete,
    setPendingDelete,
    pendingTombstone,
    setPendingTombstone,
    onCreateDataset,
    onUploadVersion,
    onPreview,
    onConfirmTombstone,
    onConfirmDeleteDataset,
  } = workspace;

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
