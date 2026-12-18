import type { Adapter, AdapterVersion, Deployment } from '@adapterlab/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import { listAdapterVersions, listAdapters } from '../api/adapters';
import {
  chatCompletions,
  createDeployment,
  listDeployments,
  stopDeployment,
} from '../api/deployments';
import { Banner } from '../components/Banner';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { ProjectGate } from '../components/ProjectGate';
import { useT } from '../state/locale';
import { useProject } from '../state/project';

export function DeploymentsPage() {
  const t = useT();
  const { selectedId } = useProject();
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [selectedDeploymentId, setSelectedDeploymentId] = useState<string | null>(null);
  const [adapters, setAdapters] = useState<Adapter[]>([]);
  const [versions, setVersions] = useState<AdapterVersion[]>([]);
  const [adapterId, setAdapterId] = useState('');
  const [adapterVersionId, setAdapterVersionId] = useState('');
  const [prompt, setPrompt] = useState('Say hello in one short sentence.');
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selected = deployments.find((item) => item.id === selectedDeploymentId) ?? null;
  const readyVersions = versions.filter((item) => item.status === 'READY');

  async function refresh(signal?: AbortSignal) {
    if (!selectedId) {
      setDeployments([]);
      setSelectedDeploymentId(null);
      return;
    }
    const [items, adapterItems] = await Promise.all([
      listDeployments(selectedId, signal),
      listAdapters(selectedId, signal),
    ]);
    setDeployments(items);
    setAdapters(adapterItems);
    if (selectedDeploymentId && items.some((item) => item.id === selectedDeploymentId)) return;
    setSelectedDeploymentId(items[0]?.id ?? null);
  }

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load deployments');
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
        setAdapterVersionId(items.find((item) => item.status === 'READY')?.id ?? '');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load versions');
      });
    return () => controller.abort();
  }, [adapterId]);

  useEffect(() => {
    if (!selected || ['STOPPED', 'FAILED'].includes(selected.status)) return;
    const timer = window.setInterval(() => {
      void refresh().catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [selected?.id, selected?.status]);

  async function onDeploy(event: FormEvent) {
    event.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const deployment = await createDeployment(selectedId, { adapterVersionId });
      setMessage(`Deployment queued on port ${deployment.port ?? '…'}`);
      await refresh();
      setSelectedDeploymentId(deployment.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Deploy failed');
    } finally {
      setBusy(false);
    }
  }

  async function onStop() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await stopDeployment(selected.id);
      setMessage('Stop requested');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stop failed');
    } finally {
      setBusy(false);
    }
  }

  async function onChat(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError(null);
    setReply(null);
    try {
      const response = await chatCompletions(selected.id, {
        messages: [{ role: 'user', content: prompt }],
      });
      setReply(response.choices[0]?.message.content ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chat failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ProjectGate>
      <main className="page">
        <PageHeader title={t('deployments.title')} lede={t('deployments.lede')} />

        {error ? <Banner tone="error">{error}</Banner> : null}
        {message ? <Banner tone="ok">{message}</Banner> : null}

        <section className="panel">
          <div className="panel-header">
            <h2>{t('deployments.start')}</h2>
          </div>
          <form className="stack-form" onSubmit={(event) => void onDeploy(event)}>
            <label>
              {t('adapters.title')}
              <select value={adapterId} onChange={(e) => setAdapterId(e.target.value)} required>
                <option value="">Select adapter</option>
                {adapters.map((adapter) => (
                  <option key={adapter.id} value={adapter.id}>
                    {adapter.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('training.version')}
              <select
                value={adapterVersionId}
                onChange={(e) => setAdapterVersionId(e.target.value)}
                required
              >
                <option value="">Select READY version</option>
                {readyVersions.map((version) => (
                  <option key={version.id} value={version.id}>
                    v{version.versionNumber} · {version.lineage.baseModelRevision.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={busy || !adapterVersionId}>
              {busy ? t('common.loading') : t('deployments.start')}
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>{t('training.tabRuns')}</h2>
            <span className="muted">{t('common.total', { count: deployments.length })}</span>
          </div>
          {deployments.length === 0 ? (
            <EmptyState title={t('empty.noDeployments')} />
          ) : (
            <ul className="entity-list">
              {deployments.map((item) => {
                const active = item.id === selectedDeploymentId;
                return (
                  <li key={item.id} className={active ? 'entity-item selected' : 'entity-item'}>
                    <div>
                      <strong>
                        {item.status} · {item.endpointUrl ?? 'no endpoint'}
                      </strong>
                      <p className="muted">
                        pid {item.processId ?? '—'} ·{' '}
                        {item.health?.ok
                          ? `healthy ${item.health.latencyMs?.toFixed(0)} ms`
                          : '—'}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => setSelectedDeploymentId(item.id)}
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

        {selected ? (
          <section className="panel">
            <div className="panel-header">
              <h2>{t('common.details')}</h2>
            </div>
            <dl className="meta">
              <div>
                <dt>Status</dt>
                <dd>{selected.status}</dd>
              </div>
              <div>
                <dt>Endpoint</dt>
                <dd>
                  <code>{selected.endpointUrl ?? '—'}</code>
                </dd>
              </div>
              <div>
                <dt>Runtime</dt>
                <dd>{selected.runtime}</dd>
              </div>
              <div>
                <dt>Health</dt>
                <dd>
                  {selected.health
                    ? `${selected.health.ok ? 'ok' : 'down'} · ${selected.health.detail ?? ''}`
                    : '—'}
                </dd>
              </div>
              {selected.failureMessage ? (
                <div>
                  <dt>Failure</dt>
                  <dd>
                    {selected.failureCode}: {selected.failureMessage}
                  </dd>
                </div>
              ) : null}
            </dl>
            <div className="button-row">
              <button
                type="button"
                onClick={() => void onStop()}
                disabled={busy || ['STOPPED', 'FAILED', 'STOPPING'].includes(selected.status)}
              >
                {t('deployments.stop')}
              </button>
            </div>
          </section>
        ) : null}

        {selected && selected.status === 'RUNNING' ? (
          <section className="panel">
            <div className="panel-header">
              <h2>{t('deployments.chat')}</h2>
            </div>
            <form className="stack-form" onSubmit={(event) => void onChat(event)}>
              <label>
                {t('deployments.prompt')}
                <textarea
                  rows={4}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  required
                />
              </label>
              <button type="submit" disabled={busy}>
                {busy ? t('common.loading') : t('deployments.send')}
              </button>
            </form>
            {reply !== null ? (
              <div>
                <h3>Assistant</h3>
                <pre className="code-block">{reply || '∅'}</pre>
              </div>
            ) : null}
          </section>
        ) : null}
      </main>
    </ProjectGate>
  );
}