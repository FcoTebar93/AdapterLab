import type { BaseModel, ModelSearchHit } from '@adapterlab/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import { listResolvedModels, resolveModel, searchModels } from '../api/models';
import { Banner } from '../components/Banner';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { useT } from '../state/locale';

export function ModelsPage() {
  const t = useT();
  const [query, setQuery] = useState('Qwen2.5');
  const [revision, setRevision] = useState('');
  const [hits, setHits] = useState<ModelSearchHit[]>([]);
  const [resolved, setResolved] = useState<BaseModel[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  async function refreshResolved(signal?: AbortSignal) {
    const items = await listResolvedModels(signal);
    setResolved(items);
  }

  useEffect(() => {
    const controller = new AbortController();
    void refreshResolved(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load resolved models');
    });
    return () => controller.abort();
  }, []);

  async function onSearch(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await searchModels(query);
      setHits(response.items);
      setNote(response.note);
      setSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setBusy(false);
    }
  }

  async function onResolve(modelId: string, requestedRevision?: string | null) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await resolveModel({
        modelId,
        revision: requestedRevision?.trim() ? requestedRevision.trim() : null,
      });
      setMessage(
        `Pinned ${response.model.modelId}@${response.model.revision.slice(0, 12)}… (weights downloaded: ${response.downloadedWeights})`,
      );
      await refreshResolved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Resolve failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <PageHeader title={t('models.title')} lede={t('models.lede')} />

      {error ? <Banner tone="error">{error}</Banner> : null}
      {message ? <Banner tone="ok">{message}</Banner> : null}

      <section className="panel">
        <div className="panel-header">
          <h2>{t('models.search')}</h2>
        </div>
        <form className="stack-form" onSubmit={onSearch}>
          <label>
            {t('models.query')}
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Qwen/Qwen2.5-0.5B-Instruct"
              required
            />
          </label>
          <label>
            {t('models.revision')}
            <input
              value={revision}
              onChange={(event) => setRevision(event.target.value)}
              placeholder="main"
            />
          </label>
          <p className="muted">{t('models.revisionHelp')}</p>
          <div className="button-row">
            <button type="submit" disabled={busy || !query.trim()}>
              {t('models.search')}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={busy || !query.trim()}
              onClick={() => void onResolve(query.trim(), revision)}
            >
              {t('models.pin')}
            </button>
          </div>
        </form>
        {note ? <p className="muted">{note}</p> : null}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>{t('models.query')}</h2>
          <span className="muted">{t('common.total', { count: hits.length })}</span>
        </div>
        {hits.length === 0 ? (
          searched ? (
            <EmptyState title={t('models.search')} />
          ) : (
            <p className="muted">{t('models.lede')}</p>
          )
        ) : (
          <ul className="entity-list">
            {hits.map((hit) => (
              <li key={hit.modelId} className="entity-item">
                <div>
                  <strong>{hit.modelId}</strong>
                  <p className="muted">
                    {hit.pipelineTag || 'unknown pipeline'}
                    {hit.gated ? ` · ${t('models.gated')}` : ''}
                    {hit.supportNotes ? ` · ${hit.supportNotes}` : ''}
                  </p>
                  <span
                    className={`badge ${
                      hit.supportStatus === 'SUPPORTED'
                        ? 'status-ok'
                        : hit.supportStatus === 'EXPERIMENTAL'
                          ? 'status-degraded'
                          : 'status-error'
                    }`}
                  >
                    {hit.supportStatus}
                  </span>
                </div>
                <button
                  type="button"
                  className="ghost"
                  disabled={busy}
                  onClick={() => void onResolve(hit.modelId, revision)}
                >
                  {t('models.pin')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>{t('models.catalog')}</h2>
          <span className="muted">{t('common.total', { count: resolved.length })}</span>
        </div>
        {resolved.length === 0 ? (
          <EmptyState title={t('empty.noModels')} />
        ) : (
          <ul className="entity-list">
            {resolved.map((model) => (
              <li key={model.id} className="entity-item">
                <div>
                  <strong>
                    {model.modelId}@{model.revision.slice(0, 12)}
                  </strong>
                  <p className="muted">
                    {model.architecture || 'architecture unknown'} · {model.supportStatus}
                    {model.license ? ` · ${model.license}` : ''}
                  </p>
                  {model.supportNotes ? <p className="muted">{model.supportNotes}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}