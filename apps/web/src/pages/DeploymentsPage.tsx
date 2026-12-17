import type { Adapter, AdapterVersion, Deployment } from '@adapterlab/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import { listAdapterVersions, listAdapters } from '../api/adapters';
import {
  chatCompletions,
  createDeployment,
  listDeployments,
  stopDeployment,
} from '../api/deployments';
import { getSelectedProjectId, listProjects } from '../api/projects';

export function DeploymentsPage() {
  const [projectId, setProjectId] = useState<string | null>(getSelectedProjectId());
  const [projectName, setProjectName] = useState<string | null>(null);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adapters, setAdapters] = useState<Adapter[]>([]);
  const [versions, setVersions] = useState<AdapterVersion[]>([]);
  const [adapterId, setAdapterId] = useState('');
  const [adapterVersionId, setAdapterVersionId] = useState('');
  const [prompt, setPrompt] = useState('Say hello in one short sentence.');
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selected = deployments.find((item) => item.id === selectedId) ?? null;
  const readyVersions = versions.filter((item) => item.status === 'READY');

  async function refresh(signal?: AbortSignal) {
    const selectedProject = getSelectedProjectId();
    setProjectId(selectedProject);
    if (!selectedProject) {
      setDeployments([]);
      setSelectedId(null);
      setProjectName(null);
      return;
    }
    const projects = await listProjects(signal);
    setProjectName(projects.find((item) => item.id === selectedProject)?.name ?? null);
    const [items, adapterItems] = await Promise.all([
      listDeployments(selectedProject, signal),
      listAdapters(selectedProject, signal),
    ]);
    setDeployments(items);
    setAdapters(adapterItems);
    if (selectedId && items.some((item) => item.id === selectedId)) return;
    setSelectedId(items[0]?.id ?? null);
  }

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load deployments');
    });
    return () => controller.abort();
  }, []);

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
    if (!projectId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const deployment = await createDeployment(projectId, { adapterVersionId });
      setMessage(`Deployment queued on port ${deployment.port ?? '…'}`);
      await refresh();
      setSelectedId(deployment.id);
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

  if (!projectId) {
    return (
      <main className="page">
        <section className="hero">
          <p className="eyebrow">Phase 8</p>
          <h1>Deployments</h1>
          <p className="lede">Select a project first to launch a local inference endpoint.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="page">
      <section className="hero">
        <p className="eyebrow">Phase 8 · {projectName}</p>
        <h1>Deployments</h1>
        <p className="lede">
          Launch a loopback Transformers + PEFT endpoint for a READY adapter. One active
          GPU-backed deployment per project; training and inference share a GPU lease.
        </p>
      </section>

      {error ? <p className="banner error">{error}</p> : null}
      {message ? <p className="banner ok">{message}</p> : null}

      <section className="panel">
        <h2>Start deployment</h2>
        <form className="stack-form" onSubmit={(event) => void onDeploy(event)}>
          <label>
            Adapter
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
            Adapter version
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
            {busy ? 'Starting…' : 'Start local endpoint'}
          </button>
        </form>
      </section>

      <section className="panel">
        <h2>History</h2>
        {deployments.length === 0 ? (
          <p className="muted">No deployments yet.</p>
        ) : (
          <ul className="list">
            {deployments.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={item.id === selectedId ? 'list-item active' : 'list-item'}
                  onClick={() => setSelectedId(item.id)}
                >
                  <strong>
                    {item.status} · {item.endpointUrl ?? 'no endpoint'}
                  </strong>
                  <span>
                    pid {item.processId ?? '—'} ·{' '}
                    {item.health?.ok ? `healthy ${item.health.latencyMs?.toFixed(0)} ms` : '—'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {selected ? (
        <section className="panel">
          <h2>Deployment detail</h2>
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
          <div className="stack">
            <button
              type="button"
              onClick={() => void onStop()}
              disabled={busy || ['STOPPED', 'FAILED', 'STOPPING'].includes(selected.status)}
            >
              Stop deployment
            </button>
          </div>
        </section>
      ) : null}

      {selected && selected.status === 'RUNNING' ? (
        <section className="panel">
          <h2>Playground</h2>
          <form className="stack-form" onSubmit={(event) => void onChat(event)}>
            <label>
              User message
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                required
              />
            </label>
            <button type="submit" disabled={busy}>
              {busy ? 'Generating…' : 'Send chat completion'}
            </button>
          </form>
          {reply !== null ? (
            <div>
              <h3>Assistant</h3>
              <pre>{reply || '∅'}</pre>
            </div>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
