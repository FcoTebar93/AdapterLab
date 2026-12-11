import type { BaseModel, ModelSearchHit } from '@adapterlab/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import { listResolvedModels, resolveModel, searchModels } from '../api/models';

export function ModelsPage() {
  const [query, setQuery] = useState('Qwen2.5');
  const [revision, setRevision] = useState('');
  const [hits, setHits] = useState<ModelSearchHit[]>([]);
  const [resolved, setResolved] = useState<BaseModel[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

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
      <section className="hero">
        <p className="eyebrow">Models</p>
        <h1>Base models</h1>
        <p className="lede">
          Search Hugging Face metadata and pin an immutable revision. Browsing never downloads model
          weights.
        </p>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Search & resolve</h2>
        </div>
        <form className="stack-form" onSubmit={onSearch}>
          <label>
            Query or model id
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Qwen/Qwen2.5-0.5B-Instruct"
              required
            />
          </label>
          <label>
            Optional revision (branch/tag/sha)
            <input
              value={revision}
              onChange={(event) => setRevision(event.target.value)}
              placeholder="main"
            />
          </label>
          <div className="button-row">
            <button type="submit" disabled={busy || !query.trim()}>
              Search metadata
            </button>
            <button
              type="button"
              className="ghost"
              disabled={busy || !query.trim()}
              onClick={() => void onResolve(query.trim(), revision)}
            >
              Resolve & pin
            </button>
          </div>
        </form>
        {note && <p className="muted">{note}</p>}
        {message && <p className="ok-text">{message}</p>}
        {error && <p className="form-error">{error}</p>}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Search results</h2>
          <span className="muted">{hits.length} hits</span>
        </div>
        {hits.length === 0 ? (
          <p className="muted">Run a search to list Hugging Face text-generation models.</p>
        ) : (
          <ul className="entity-list">
            {hits.map((hit) => (
              <li key={hit.modelId} className="entity-item">
                <div>
                  <strong>{hit.modelId}</strong>
                  <p className="muted">
                    {hit.pipelineTag || 'unknown pipeline'}
                    {hit.gated ? ' · gated' : ''}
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
                  Pin revision
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Pinned catalogue</h2>
          <span className="muted">{resolved.length} revisions</span>
        </div>
        {resolved.length === 0 ? (
          <p className="muted">No revisions pinned yet.</p>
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
                  {model.supportNotes && <p className="muted">{model.supportNotes}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
