import type { SystemHealthResponse } from '@adapterlab/contracts';
import { useEffect, useState } from 'react';
import { fetchSystemHealth, getApiBaseUrl } from '../api/health';

type HealthState =
  | { kind: 'loading' }
  | { kind: 'ok'; data: SystemHealthResponse }
  | { kind: 'error'; message: string };

function statusClass(status: string): string {
  if (status === 'ok' || status === 'up') return 'status-ok';
  if (status === 'degraded') return 'status-degraded';
  return 'status-error';
}

export function HomePage() {
  const [health, setHealth] = useState<HealthState>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const data = await fetchSystemHealth(controller.signal);
        setHealth({ kind: 'ok', data });
      } catch (error) {
        if (controller.signal.aborted) return;
        setHealth({
          kind: 'error',
          message: error instanceof Error ? error.message : 'Unable to reach API',
        });
      }
    }

    void load();
    const interval = window.setInterval(() => {
      void load();
    }, 5000);

    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, []);

  return (
    <main className="page">
      <section className="hero">
        <p className="eyebrow">Local-first adapter lifecycle</p>
        <h1>AdapterLab</h1>
        <p className="lede">
          Train, evaluate, register and serve LoRA/QLoRA adapters on your machine. Phase 1 adds
          projects, hardware diagnostics and pinned Hugging Face model revisions.
        </p>
      </section>

      <section className="panel" aria-live="polite">
        <div className="panel-header">
          <h2>API health</h2>
          <span className="muted">{getApiBaseUrl()}</span>
        </div>

        {health.kind === 'loading' && <p className="muted">Checking services…</p>}

        {health.kind === 'error' && (
          <div className="health-card status-error">
            <strong>API unreachable</strong>
            <p>{health.message}</p>
            <p className="muted">Start Postgres/Redis (`pnpm infra:up`) and the API (`pnpm dev:api`).</p>
          </div>
        )}

        {health.kind === 'ok' && (
          <div className={`health-card ${statusClass(health.data.status)}`}>
            <div className="health-row">
              <strong>Overall</strong>
              <span className={`badge ${statusClass(health.data.status)}`}>{health.data.status}</span>
            </div>
            <div className="health-row">
              <span>PostgreSQL</span>
              <span className={`badge ${statusClass(health.data.checks.postgres.status)}`}>
                {health.data.checks.postgres.status}
                {health.data.checks.postgres.latencyMs != null
                  ? ` · ${health.data.checks.postgres.latencyMs} ms`
                  : ''}
              </span>
            </div>
            <div className="health-row">
              <span>Redis</span>
              <span className={`badge ${statusClass(health.data.checks.redis.status)}`}>
                {health.data.checks.redis.status}
                {health.data.checks.redis.latencyMs != null
                  ? ` · ${health.data.checks.redis.latencyMs} ms`
                  : ''}
              </span>
            </div>
            {(health.data.checks.postgres.error || health.data.checks.redis.error) && (
              <ul className="error-list">
                {health.data.checks.postgres.error && (
                  <li>PostgreSQL: {health.data.checks.postgres.error}</li>
                )}
                {health.data.checks.redis.error && <li>Redis: {health.data.checks.redis.error}</li>}
              </ul>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
