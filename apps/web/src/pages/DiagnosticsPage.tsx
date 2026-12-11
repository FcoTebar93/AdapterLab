import type { SystemCapabilitiesResponse } from '@adapterlab/contracts';
import { useEffect, useState } from 'react';
import { fetchSystemCapabilities } from '../api/system';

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
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const data = await fetchSystemCapabilities(controller.signal);
        setState({ kind: 'ok', data });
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

  return (
    <main className="page">
      <section className="hero">
        <p className="eyebrow">System</p>
        <h1>Diagnostics</h1>
        <p className="lede">
          Honest hardware reporting for the local compute target. CUDA gaps are explained instead of
          silently pretending GPU training is available.
        </p>
      </section>

      {state.kind === 'loading' && <p className="muted">Loading capabilities…</p>}
      {state.kind === 'error' && (
        <section className="panel">
          <div className="health-card status-error">
            <strong>Capabilities unavailable</strong>
            <p>{state.message}</p>
          </div>
        </section>
      )}

      {state.kind === 'ok' && (
        <>
          <section className="panel">
            <div className="panel-header">
              <h2>Local compute target</h2>
              {state.data.computeTarget && (
                <span className={`badge ${statusClass(state.data.computeTarget.status)}`}>
                  {state.data.computeTarget.status}
                </span>
              )}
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
                  <span className="muted">
                    {state.data.computeTarget.lastHeartbeatAt ?? 'never'}
                  </span>
                </div>
              </div>
            )}
          </section>

          {state.data.hardware && (
            <section className="panel">
              <div className="panel-header">
                <h2>Hardware probe</h2>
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
          )}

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
            {state.data.notes.length > 0 && (
              <ul className="error-list">
                {state.data.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
