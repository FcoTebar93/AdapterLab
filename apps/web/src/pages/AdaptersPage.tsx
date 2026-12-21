import type { Adapter, AdapterVersion, BaseModel } from '@adapterlab/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import {
  adapterZipDownloadUrl,
  exportAdapterFolder,
  importAdapterVersion,
  listAdapterVersions,
  listAdapters,
  tombstoneAdapterVersion,
} from '../api/adapters';
import { listResolvedModels } from '../api/models';
import { Banner } from '../components/Banner';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { ProjectGate } from '../components/ProjectGate';
import { useT } from '../state/locale';
import { useProject } from '../state/project';

export function AdaptersPage() {
  const t = useT();
  const { selectedId } = useProject();
  const [adapters, setAdapters] = useState<Adapter[]>([]);
  const [selectedAdapterId, setSelectedAdapterId] = useState<string | null>(null);
  const [versions, setVersions] = useState<AdapterVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingTombstone, setPendingTombstone] = useState(false);
  const [models, setModels] = useState<BaseModel[]>([]);
  const [importName, setImportName] = useState('imported-adapter');
  const [importModelId, setImportModelId] = useState('');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importFileKey, setImportFileKey] = useState(0);

  const selectedVersion = versions.find((item) => item.id === selectedVersionId) ?? null;

  async function refreshAdapters(signal?: AbortSignal) {
    if (!selectedId) {
      setAdapters([]);
      setSelectedAdapterId(null);
      setVersions([]);
      return;
    }
    const [items, resolved] = await Promise.all([
      listAdapters(selectedId, signal),
      listResolvedModels(signal),
    ]);
    setAdapters(items);
    setModels(resolved);
    setImportModelId((current) => current || resolved[0]?.id || '');
    if (selectedAdapterId && items.some((item) => item.id === selectedAdapterId)) return;
    setSelectedAdapterId(items[0]?.id ?? null);
  }

  useEffect(() => {
    const controller = new AbortController();
    void refreshAdapters(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load adapters');
    });
    return () => controller.abort();
  }, [selectedId]);

  useEffect(() => {
    if (!selectedAdapterId) {
      setVersions([]);
      setSelectedVersionId(null);
      return;
    }
    const controller = new AbortController();
    void listAdapterVersions(selectedAdapterId, controller.signal)
      .then((items) => {
        setVersions(items);
        setSelectedVersionId(items[0]?.id ?? null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load versions');
      });
    return () => controller.abort();
  }, [selectedAdapterId]);

  async function onExportFolder() {
    if (!selectedVersion) return;
    setBusy(true);
    setError(null);
    try {
      const result = await exportAdapterFolder(selectedVersion.id);
      setMessage(
        `Folder export ready (${result.fileCount} files). Path: ${result.localPath ?? 'n/a'} · fingerprint ${result.contentFingerprint.slice(0, 12)}…`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Folder export failed');
    } finally {
      setBusy(false);
    }
  }

  async function onImport(event: FormEvent) {
    event.preventDefault();
    if (!selectedId || !importFile || !importModelId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const version = await importAdapterVersion(selectedId, {
        adapterName: importName.trim(),
        baseModelId: importModelId,
        file: importFile,
      });
      setMessage(`Imported ${version.adapterName} v${version.versionNumber}`);
      setImportFile(null);
      setImportFileKey((current) => current + 1);
      await refreshAdapters();
      setSelectedAdapterId(version.adapterId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  }

  async function onConfirmTombstone() {
    if (!selectedVersion) return;
    setBusy(true);
    setError(null);
    try {
      await tombstoneAdapterVersion(selectedVersion.id);
      setPendingTombstone(false);
      setMessage('Adapter version archived and artifacts removed');
      if (selectedAdapterId) {
        const items = await listAdapterVersions(selectedAdapterId);
        setVersions(items);
        setSelectedVersionId(items[0]?.id ?? null);
      }
      await refreshAdapters();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ProjectGate>
      <main className="page">
        <PageHeader title={t('adapters.title')} lede={t('adapters.lede')} />

        {error ? <Banner tone="error">{error}</Banner> : null}
        {message ? <Banner tone="ok">{message}</Banner> : null}

        <section className="panel">
          <div className="panel-header">
            <h2>{t('adapters.importTitle')}</h2>
          </div>
          <p className="muted">{t('adapters.importLede')}</p>
          <form className="stack-form" onSubmit={(event) => void onImport(event)}>
            <label>
              {t('adapters.importName')}
              <input
                value={importName}
                onChange={(e) => setImportName(e.target.value)}
                required
                maxLength={160}
              />
            </label>
            <label>
              {t('adapters.importModel')}
              <select
                value={importModelId}
                onChange={(e) => setImportModelId(e.target.value)}
                required
              >
                <option value="">Select pinned model</option>
                {models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.modelId}@{model.revision.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('adapters.importFile')}
              <input
                key={importFileKey}
                type="file"
                accept=".zip,application/zip"
                onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                required
              />
            </label>
            <button type="submit" disabled={busy || !importFile || !importModelId}>
              {busy ? t('common.loading') : t('adapters.importSubmit')}
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>{t('adapters.title')}</h2>
            <span className="muted">{t('common.total', { count: adapters.length })}</span>
          </div>
          {adapters.length === 0 ? (
            <EmptyState
              title={t('empty.noAdapters')}
              actionLabel={t('empty.noAdaptersCta')}
              actionTo="/training"
            />
          ) : (
            <ul className="entity-list">
              {adapters.map((adapter) => {
                const active = adapter.id === selectedAdapterId;
                return (
                  <li key={adapter.id} className={active ? 'entity-item selected' : 'entity-item'}>
                    <div>
                      <strong>{adapter.name}</strong>
                      <p className="muted">
                        {adapter.versionCount} version(s) ·{' '}
                        {adapter.baseModelIdLabel ?? adapter.baseModelId}
                        {adapter.baseModelRevision
                          ? `@${adapter.baseModelRevision.slice(0, 8)}`
                          : ''}
                      </p>
                      {active ? <span className="badge status-ok">{t('common.selected')}</span> : null}
                    </div>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => setSelectedAdapterId(adapter.id)}
                      disabled={active}
                    >
                      {t('common.open')}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>{t('datasets.versions')}</h2>
            <span className="muted">{t('common.total', { count: versions.length })}</span>
          </div>
          {versions.length === 0 ? (
            <EmptyState title={t('empty.noAdapters')} />
          ) : (
            <ul className="entity-list">
              {versions.map((version) => {
                const active = version.id === selectedVersionId;
                return (
                  <li key={version.id} className={active ? 'entity-item selected' : 'entity-item'}>
                    <div>
                      <strong>
                        v{version.versionNumber} · {version.status}
                      </strong>
                      <p className="muted">
                        {(version.totalBytes / 1024).toFixed(1)} KB · fingerprint{' '}
                        {version.contentFingerprint.slice(0, 10)}…
                      </p>
                    </div>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => setSelectedVersionId(version.id)}
                      disabled={active}
                    >
                      {t('common.select')}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {selectedVersion ? (
          <section className="panel">
            <div className="panel-header">
              <h2>{t('common.details')}</h2>
            </div>
            <dl className="meta">
              <div>
                <dt>Status</dt>
                <dd>{selectedVersion.status}</dd>
              </div>
              <div>
                <dt>PEFT</dt>
                <dd>{selectedVersion.peftType}</dd>
              </div>
              <div>
                <dt>Base model</dt>
                <dd>
                  {selectedVersion.lineage.baseModelIdLabel ?? selectedVersion.baseModelId}@
                  {selectedVersion.lineage.baseModelRevision.slice(0, 12)}
                </dd>
              </div>
              <div>
                <dt>Training run</dt>
                <dd>
                  {selectedVersion.lineage.trainingRunName ?? '—'} (
                  {selectedVersion.lineage.trainingRunId ?? 'imported/none'})
                </dd>
              </div>
              <div>
                <dt>Dataset</dt>
                <dd>
                  {selectedVersion.lineage.datasetVersionId ?? '—'} ·{' '}
                  {selectedVersion.lineage.datasetFingerprint?.slice(0, 16) ?? '—'}
                </dd>
              </div>
              <div>
                <dt>Config</dt>
                <dd>
                  {selectedVersion.lineage.preset ?? '—'} ·{' '}
                  {selectedVersion.lineage.quantizationMode ?? '—'} · seed{' '}
                  {selectedVersion.lineage.seed ?? '—'}
                </dd>
              </div>
              <div>
                <dt>Artifacts</dt>
                <dd>
                  {selectedVersion.artifactManifest.files.length} files · root{' '}
                  <code>{selectedVersion.artifactManifest.rootStorageKey}</code>
                </dd>
              </div>
            </dl>

            <h3>Manifest files</h3>
            <ul className="entity-list">
              {selectedVersion.artifactManifest.files.map((file) => (
                <li key={file.relativePath} className="entity-item">
                  <div>
                    <code>{file.relativePath}</code>
                    <p className="muted">
                      {file.sizeBytes} B · {file.checksumSha256.slice(0, 12)}…
                    </p>
                  </div>
                </li>
              ))}
            </ul>

            <div className="button-row">
              <a className="button" href={adapterZipDownloadUrl(selectedVersion.id)}>
                {t('adapters.exportZip')}
              </a>
              <button type="button" onClick={() => void onExportFolder()} disabled={busy}>
                {t('adapters.exportFolder')}
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => setPendingTombstone(true)}
                disabled={busy}
              >
                {t('adapters.remove')}
              </button>
            </div>

            <h3>Training manifest</h3>
            <pre className="code-block">{JSON.stringify(selectedVersion.trainingManifest, null, 2)}</pre>
          </section>
        ) : null}

        <ConfirmDialog
          open={pendingTombstone}
          message={t('adapters.remove')}
          confirmLabel={t('adapters.remove')}
          danger
          busy={busy}
          onCancel={() => setPendingTombstone(false)}
          onConfirm={() => void onConfirmTombstone()}
        />
      </main>
    </ProjectGate>
  );
}