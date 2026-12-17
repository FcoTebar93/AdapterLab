import type { Adapter, AdapterVersion } from '@adapterlab/contracts';
import { useEffect, useState } from 'react';
import {
  adapterZipDownloadUrl,
  exportAdapterFolder,
  listAdapterVersions,
  listAdapters,
  tombstoneAdapterVersion,
} from '../api/adapters';
import { getSelectedProjectId, listProjects } from '../api/projects';

export function AdaptersPage() {
  const [projectId, setProjectId] = useState<string | null>(getSelectedProjectId());
  const [projectName, setProjectName] = useState<string | null>(null);
  const [adapters, setAdapters] = useState<Adapter[]>([]);
  const [selectedAdapterId, setSelectedAdapterId] = useState<string | null>(null);
  const [versions, setVersions] = useState<AdapterVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedVersion = versions.find((item) => item.id === selectedVersionId) ?? null;

  async function refreshAdapters(signal?: AbortSignal) {
    const selected = getSelectedProjectId();
    setProjectId(selected);
    if (!selected) {
      setAdapters([]);
      setSelectedAdapterId(null);
      setVersions([]);
      setProjectName(null);
      return;
    }
    const projects = await listProjects(signal);
    setProjectName(projects.find((item) => item.id === selected)?.name ?? null);
    const items = await listAdapters(selected, signal);
    setAdapters(items);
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
  }, []);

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

  async function onTombstone() {
    if (!selectedVersion) return;
    setBusy(true);
    setError(null);
    try {
      await tombstoneAdapterVersion(selectedVersion.id);
      setMessage('Adapter version marked DELETED');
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

  if (!projectId) {
    return (
      <main className="page">
        <section className="hero">
          <p className="eyebrow">Phase 6</p>
          <h1>Adapters</h1>
          <p className="lede">Select a project first to browse the adapter registry.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="page">
      <section className="hero">
        <p className="eyebrow">Phase 6 · {projectName}</p>
        <h1>Adapters</h1>
        <p className="lede">
          Immutable PEFT versions with training lineage. Export as deterministic ZIP or local
          folder — base model weights are never bundled.
        </p>
      </section>

      {error ? <p className="banner error">{error}</p> : null}
      {message ? <p className="banner ok">{message}</p> : null}

      <section className="panel">
        <h2>Registry</h2>
        {adapters.length === 0 ? (
          <p className="muted">No adapters yet. Complete a successful training run first.</p>
        ) : (
          <ul className="list">
            {adapters.map((adapter) => (
              <li key={adapter.id}>
                <button
                  type="button"
                  className={adapter.id === selectedAdapterId ? 'list-item active' : 'list-item'}
                  onClick={() => setSelectedAdapterId(adapter.id)}
                >
                  <strong>{adapter.name}</strong>
                  <span>
                    {adapter.versionCount} version(s) · {adapter.baseModelIdLabel ?? adapter.baseModelId}
                    {adapter.baseModelRevision
                      ? `@${adapter.baseModelRevision.slice(0, 8)}`
                      : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2>Versions</h2>
        {versions.length === 0 ? (
          <p className="muted">No READY versions for this adapter.</p>
        ) : (
          <ul className="list">
            {versions.map((version) => (
              <li key={version.id}>
                <button
                  type="button"
                  className={version.id === selectedVersionId ? 'list-item active' : 'list-item'}
                  onClick={() => setSelectedVersionId(version.id)}
                >
                  <strong>
                    v{version.versionNumber} · {version.status}
                  </strong>
                  <span>
                    {(version.totalBytes / 1024).toFixed(1)} KB · fingerprint{' '}
                    {version.contentFingerprint.slice(0, 10)}…
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {selectedVersion ? (
        <section className="panel">
          <h2>Version detail</h2>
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
          <ul className="list">
            {selectedVersion.artifactManifest.files.map((file) => (
              <li key={file.relativePath}>
                <code>{file.relativePath}</code> · {file.sizeBytes} B · {file.checksumSha256.slice(0, 12)}…
              </li>
            ))}
          </ul>

          <div className="stack">
            <a className="button" href={adapterZipDownloadUrl(selectedVersion.id)}>
              Download ZIP
            </a>
            <button type="button" onClick={() => void onExportFolder()} disabled={busy}>
              Materialize folder export
            </button>
            <button type="button" onClick={() => void onTombstone()} disabled={busy}>
              Tombstone version
            </button>
          </div>

          <h3>Training manifest</h3>
          <pre>{JSON.stringify(selectedVersion.trainingManifest, null, 2)}</pre>
        </section>
      ) : null}
    </main>
  );
}
