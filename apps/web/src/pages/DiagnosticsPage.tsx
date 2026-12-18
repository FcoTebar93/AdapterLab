import type { ComputeTarget, SystemCapabilitiesResponse } from '@adapterlab/contracts';
import { useEffect, useState } from 'react';
import { listComputeTargets, registerRemoteAgent, revokeRemoteAgent } from '../api/agents';
import { fetchSystemCapabilities } from '../api/system';
import { Banner } from '../components/Banner';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PageHeader } from '../components/PageHeader';
import { useT } from '../state/locale';

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; data: SystemCapabilitiesResponse }
  | { kind: 'error'; message: string };

function statusClass(status: string): string {
  if (status === 'AVAILABLE' || status === 'ok' || status === 'up') return 'status-ok';
  if (status === 'BUSY' || status === 'degraded') return 'status-degraded';
  return 'status-error';
}

export function DiagnosticsPage() {
  const t = useT();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [targets, setTargets] = useState<ComputeTarget[]>([]);
  const [agentName, setAgentName] = useState('gpu-box-1');
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const [pendingRevokeId, setPendingRevokeId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const [data, computeItems] = await Promise.all([
          fetchSystemCapabilities(controller.signal),
          listComputeTargets(controller.signal),
        ]);
        setState({ kind: 'ok', data });
        setTargets(computeItems);
      } catch (error) {
        if (controller.signal.aborted) return;
        setState({
          kind: 'error',
          message: error instanceof Error ? error.message : 'Unable to load capabilities',
        });
      }
    }

    void load();
    const interval = window.setInterval(() => {
      void load();
    }, 8000);

    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, []);

  async function onRegisterAgent() {
    setAgentBusy(true);
    setAgentError(null);
    try {
      const result = await registerRemoteAgent(agentName.trim());
      setIssuedToken(result.agentToken);
      setTargets(await listComputeTargets());
    } catch (error) {
      setAgentError(error instanceof Error ? error.message : 'Failed to register agent');
    } finally {
      setAgentBusy(false);
    }
  }

  async function onConfirmRevoke() {
    if (!pendingRevokeId) return;
    setAgentBusy(true);
    setAgentError(null);
    try {
      await revokeRemoteAgent(pendingRevokeId);
      setPendingRevokeId(null);
      setTargets(await listComputeTargets());
    } catch (error) {
      setAgentError(error instanceof Error ? error.message : 'Failed to revoke agent');
    } finally {
      setAgentBusy(false);
    }
  }

  return (
    <main className="page">
      <PageHeader title={t('diagnostics.title')} lede={t('diagnostics.lede')} />

      {state.kind === 'loading' && <p className="muted">{t('common.loading')}</p>}
      {state.kind === 'error' && <Banner tone="error">{state.message}</Banner>}

      {state.kind === 'ok' && (
        <>
          <section className="panel">
            <div className="panel-header">
              <h2>{t('diagnostics.hardware')}</h2>
              {state.data.computeTarget ? (
                <span className={`badge ${statusClass(state.data.computeTarget.status)}`}>
                  {state.data.computeTarget.status}
                </span>
              ) : null}
            </div>
            {!state.data.computeTarget || !state.data.hardware ? (
              <div className="health-card status-degraded">
                <strong>No heartbeat yet</strong>
                <p>
                  Run{' '}
                  <code>
                    uv run --package adapterlab-worker python -m adapterlab_worker --heartbeat
                  </code>{' '}
                  while the API is up.
                </p>
              </div>
            ) : (
              <div className="health-card">
                <div className="health-row">
                  <span>Name</span>
                  <strong>{state.data.computeTarget.name}</strong>
                </div>
                <div className="health-row">
                  <span>Last heartbeat</span>
                  <span className="muted">{state.data.computeTarget.lastHeartbeatAt ?? 'never'}</span>
                </div>
              </div>
            )}
          </section>

          {state.data.hardware ? (
            <section className="panel">
              <div className="panel-header">
                <h2>{t('diagnostics.hardware')}</h2>
                <span className="muted">{state.data.hardware.probedAt}</span>
              </div>
              <div className="metric-grid">
                <div>
                  <h3>OS</h3>
                  <p>
                    {state.data.hardware.os.platform} {state.data.hardware.os.release} (
                    {state.data.hardware.os.arch})
                  </p>
                </div>
                <div>
                  <h3>CPU</h3>
                  <p>
                    {state.data.hardware.cpu.model || 'Unknown model'} ·{' '}
                    {state.data.hardware.cpu.logicalCores} logical cores
                  </p>
                </div>
                <div>
                  <h3>Memory</h3>
                  <p>
                    {Math.round(state.data.hardware.memory.totalMb)} MB total
                    {state.data.hardware.memory.availableMb != null
                      ? ` · ${Math.round(state.data.hardware.memory.availableMb)} MB available`
                      : ''}
                  </p>
                </div>
                <div>
                  <h3>Python</h3>
                  <p>
                    {state.data.hardware.python.version}
                    <br />
                    <span className="muted">{state.data.hardware.python.executable}</span>
                  </p>
                </div>
                <div>
                  <h3>PyTorch</h3>
                  <p>
                    {state.data.hardware.torch.available
                      ? `${state.data.hardware.torch.version}${
                          state.data.hardware.torch.cudaBuild
                            ? ` · CUDA build ${state.data.hardware.torch.cudaBuild}`
                            : ' · CPU build'
                        }`
                      : 'Not installed'}
                  </p>
                </div>
                <div>
                  <h3>CUDA</h3>
                  {state.data.hardware.cuda.available ? (
                    <ul className="plain-list">
                      {state.data.hardware.cuda.devices.map((device) => (
                        <li key={device.index}>
                          #{device.index} {device.name}
                          {device.totalMemoryMb != null
                            ? ` · ${Math.round(device.totalMemoryMb)} MB`
                            : ''}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="form-error">
                      {state.data.hardware.cuda.reasonUnavailable || 'CUDA unavailable'}
                    </p>
                  )}
                </div>
              </div>
            </section>
          ) : null}

          <section className="panel">
            <div className="panel-header">
              <h2>Engine readiness</h2>
            </div>
            <ul className="entity-list">
              {state.data.engines.map((engine) => (
                <li key={engine.id} className="entity-item">
                  <div>
                    <strong>{engine.label}</strong>
                    <p className="muted">{engine.notes}</p>
                  </div>
                  <span className={`badge ${engine.available ? 'status-ok' : 'status-error'}`}>
                    {engine.available ? 'ready' : 'blocked'}
                  </span>
                </li>
              ))}
            </ul>
            {state.data.notes.length > 0 ? (
              <ul className="error-list">
                {state.data.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            ) : null}
          </section>

          <section className="panel">
            <div className="panel-header">
              <h2>{t('diagnostics.agents')}</h2>
            </div>
            <p className="muted">
              Register a revocable outbound agent token for a remote GPU host. See{' '}
              <code>services/remote-agent/README.md</code>.
            </p>
            {agentError ? <Banner tone="error">{agentError}</Banner> : null}
            {issuedToken ? (
              <Banner tone="ok">
                {`Save this token now (shown once): ${issuedToken}`}
              </Banner>
            ) : null}
            <form
              className="stack-form"
              onSubmit={(event) => {
                event.preventDefault();
                void onRegisterAgent();
              }}
            >
              <label>
                Agent name
                <input
                  value={agentName}
                  onChange={(e) => setAgentName(e.target.value)}
                  maxLength={120}
                  required
                />
              </label>
              <button type="submit" disabled={agentBusy}>
                {agentBusy ? t('common.loading') : t('diagnostics.register')}
              </button>
            </form>
            <ul className="entity-list">
              {targets
                .filter((item) => item.providerType === 'REMOTE_AGENT')
                .map((item) => (
                  <li key={item.id} className="entity-item">
                    <div>
                      <strong>
                        {item.name} · {item.status}
                      </strong>
                      <p className="muted">
                        {item.tokenPrefix ?? 'revoked'}… · heartbeat{' '}
                        {item.lastHeartbeatAt
                          ? new Date(item.lastHeartbeatAt).toLocaleString()
                          : 'never'}
                      </p>
                    </div>
                    {item.status !== 'REVOKED' ? (
                      <button
                        type="button"
                        className="danger"
                        disabled={agentBusy}
                        onClick={() => setPendingRevokeId(item.id)}
                      >
                        {t('diagnostics.revoke')}
                      </button>
                    ) : null}
                  </li>
                ))}
            </ul>
          </section>
        </>
      )}

      <ConfirmDialog
        open={Boolean(pendingRevokeId)}
        message={t('diagnostics.revoke')}
        confirmLabel={t('diagnostics.revoke')}
        danger
        busy={agentBusy}
        onCancel={() => setPendingRevokeId(null)}
        onConfirm={() => void onConfirmRevoke()}
      />
    </main>
  );
}