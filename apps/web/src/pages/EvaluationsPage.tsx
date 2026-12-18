import type {
  Adapter,
  AdapterVersion,
  Dataset,
  DatasetVersion,
  EvaluationReportResponse,
  EvaluationRun,
} from '@adapterlab/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import { listAdapterVersions, listAdapters } from '../api/adapters';
import { listDatasetVersions, listDatasets } from '../api/datasets';
import {
  createEvaluationRun,
  getEvaluationReport,
  listEvaluationRuns,
} from '../api/evaluations';
import { Banner } from '../components/Banner';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { ProjectGate } from '../components/ProjectGate';
import { useT } from '../state/locale';
import { useProject } from '../state/project';

export function EvaluationsPage() {
  const t = useT();
  const { selectedId } = useProject();
  const [runs, setRuns] = useState<EvaluationRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [report, setReport] = useState<EvaluationReportResponse | null>(null);
  const [adapters, setAdapters] = useState<Adapter[]>([]);
  const [versions, setVersions] = useState<AdapterVersion[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [datasetVersions, setDatasetVersions] = useState<DatasetVersion[]>([]);
  const [name, setName] = useState('Base vs adapter eval');
  const [adapterId, setAdapterId] = useState('');
  const [adapterVersionId, setAdapterVersionId] = useState('');
  const [datasetId, setDatasetId] = useState('');
  const [datasetVersionId, setDatasetVersionId] = useState('');
  const [maxSamples, setMaxSamples] = useState('8');
  const [maxNewTokens, setMaxNewTokens] = useState('64');
  const [seed, setSeed] = useState('42');
  const [compatibilityMode, setCompatibilityMode] = useState(false);
  const [computeLoss, setComputeLoss] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedRun = runs.find((run) => run.id === selectedRunId) ?? null;
  const readyVersions = versions.filter((item) => item.status === 'READY');

  async function refresh(signal?: AbortSignal) {
    if (!selectedId) {
      setRuns([]);
      setSelectedRunId(null);
      return;
    }
    const [runItems, adapterItems, datasetItems] = await Promise.all([
      listEvaluationRuns(selectedId, undefined, signal),
      listAdapters(selectedId, signal),
      listDatasets(selectedId, signal),
    ]);
    setRuns(runItems);
    setAdapters(adapterItems);
    setDatasets(datasetItems);
    if (selectedRunId && runItems.some((item) => item.id === selectedRunId)) return;
    setSelectedRunId(runItems[0]?.id ?? null);
  }

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load evaluations');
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
        const ready = items.find((item) => item.status === 'READY');
        setAdapterVersionId(ready?.id ?? '');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load adapter versions');
      });
    return () => controller.abort();
  }, [adapterId]);

  useEffect(() => {
    if (!datasetId || !selectedId) {
      setDatasetVersions([]);
      setDatasetVersionId('');
      return;
    }
    const controller = new AbortController();
    void listDatasetVersions(datasetId, controller.signal)
      .then((items) => {
        setDatasetVersions(items);
        const ready = items.find((item) => item.status === 'READY');
        setDatasetVersionId(ready?.id ?? '');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load dataset versions');
      });
    return () => controller.abort();
  }, [datasetId, selectedId]);

  useEffect(() => {
    if (!selectedRunId) {
      setReport(null);
      return;
    }
    const controller = new AbortController();
    void getEvaluationReport(selectedRunId, controller.signal)
      .then((payload) => setReport(payload))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setReport(null);
        setError(err instanceof Error ? err.message : 'Failed to load report');
      });
    return () => controller.abort();
  }, [selectedRunId, selectedRun?.status]);

  useEffect(() => {
    if (!selectedRun || ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(selectedRun.status)) return;
    const timer = window.setInterval(() => {
      void refresh().catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [selectedRun?.id, selectedRun?.status]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const run = await createEvaluationRun(selectedId, {
        name: name.trim(),
        adapterVersionId,
        datasetVersionId,
        seed: Number(seed) || 42,
        maxSamples: Number(maxSamples) || 8,
        maxNewTokens: Number(maxNewTokens) || 64,
        temperature: 0,
        topP: 1,
        doSample: false,
        compatibilityMode,
        computeLoss,
      });
      setMessage(`Evaluation queued (${run.id.slice(0, 8)}…)`);
      await refresh();
      setSelectedRunId(run.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create evaluation');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ProjectGate>
      <main className="page">
        <PageHeader title={t('evaluations.title')} lede={t('evaluations.lede')} />

        {error ? <Banner tone="error">{error}</Banner> : null}
        {message ? <Banner tone="ok">{message}</Banner> : null}

        <section className="panel">
          <div className="panel-header">
            <h2>{t('evaluations.create')}</h2>
          </div>
          <form className="stack-form" onSubmit={(event) => void onSubmit(event)}>
            <label>
              {t('projects.name')}
              <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={160} />
            </label>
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
            <label>
              {t('training.dataset')}
              <select value={datasetId} onChange={(e) => setDatasetId(e.target.value)} required>
                <option value="">Select dataset</option>
                {datasets.map((dataset) => (
                  <option key={dataset.id} value={dataset.id}>
                    {dataset.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('training.version')}
              <select
                value={datasetVersionId}
                onChange={(e) => setDatasetVersionId(e.target.value)}
                required
              >
                <option value="">Select READY version</option>
                {datasetVersions
                  .filter((item) => item.status === 'READY')
                  .map((version) => (
                    <option key={version.id} value={version.id}>
                      v{version.versionNumber} · {version.schemaType} · {version.trainRowCount} rows
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Max samples
              <input
                type="number"
                min={1}
                max={500}
                value={maxSamples}
                onChange={(e) => setMaxSamples(e.target.value)}
              />
            </label>
            <label>
              Max new tokens
              <input
                type="number"
                min={1}
                max={2048}
                value={maxNewTokens}
                onChange={(e) => setMaxNewTokens(e.target.value)}
              />
            </label>
            <label>
              {t('training.seed')}
              <input type="number" min={0} value={seed} onChange={(e) => setSeed(e.target.value)} />
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={compatibilityMode}
                onChange={(e) => setCompatibilityMode(e.target.checked)}
              />
              Compatibility mode (allow base revision mismatch)
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={computeLoss}
                onChange={(e) => setComputeLoss(e.target.checked)}
              />
              Compute reference loss when available
            </label>
            <button type="submit" disabled={busy || !adapterVersionId || !datasetVersionId}>
              {busy ? t('common.loading') : t('evaluations.create')}
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>{t('training.tabRuns')}</h2>
            <span className="muted">{t('common.total', { count: runs.length })}</span>
          </div>
          {runs.length === 0 ? (
            <EmptyState title={t('empty.noEvals')} />
          ) : (
            <ul className="entity-list">
              {runs.map((run) => {
                const active = run.id === selectedRunId;
                return (
                  <li key={run.id} className={active ? 'entity-item selected' : 'entity-item'}>
                    <div>
                      <strong>
                        {run.name} · {run.status}
                      </strong>
                      <p className="muted">
                        {run.summary
                          ? `${run.summary.sampleCount} samples · base ${run.summary.baseLatencyMsAvg.toFixed(0)} ms avg`
                          : (run.failureCode ?? 'queued/running')}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => setSelectedRunId(run.id)}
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

        {selectedRun ? (
          <section className="panel">
            <div className="panel-header">
              <h2>{t('evaluations.report')}</h2>
            </div>
            <dl className="meta">
              <div>
                <dt>Status</dt>
                <dd>{selectedRun.status}</dd>
              </div>
              <div>
                <dt>{t('training.seed')}</dt>
                <dd>{selectedRun.config.seed}</dd>
              </div>
              <div>
                <dt>Samples</dt>
                <dd>{selectedRun.config.maxSamples}</dd>
              </div>
              <div>
                <dt>Compatibility</dt>
                <dd>{selectedRun.config.compatibilityMode ? 'on' : 'off'}</dd>
              </div>
              {selectedRun.summary ? (
                <>
                  <div>
                    <dt>Base latency avg</dt>
                    <dd>{selectedRun.summary.baseLatencyMsAvg.toFixed(1)} ms</dd>
                  </div>
                  <div>
                    <dt>Adapter latency avg</dt>
                    <dd>{selectedRun.summary.adapterLatencyMsAvg.toFixed(1)} ms</dd>
                  </div>
                  <div>
                    <dt>Base loss / ppl</dt>
                    <dd>
                      {selectedRun.summary.baseLossAvg?.toFixed(4) ?? '—'} /{' '}
                      {selectedRun.summary.basePerplexityAvg?.toFixed(2) ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>Adapter loss / ppl</dt>
                    <dd>
                      {selectedRun.summary.adapterLossAvg?.toFixed(4) ?? '—'} /{' '}
                      {selectedRun.summary.adapterPerplexityAvg?.toFixed(2) ?? '—'}
                    </dd>
                  </div>
                </>
              ) : null}
              {selectedRun.failureMessage ? (
                <div>
                  <dt>Failure</dt>
                  <dd>
                    {selectedRun.failureCode}: {selectedRun.failureMessage}
                  </dd>
                </div>
              ) : null}
            </dl>
            {report?.notes?.length ? (
              <ul className="muted-list">
                {report.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        {report && report.items.length > 0 ? (
          <section className="panel">
            <div className="panel-header">
              <h2>{t('evaluations.report')}</h2>
            </div>
            <p className="muted">
              Qualitative comparison only — identical prompts and generation settings for base and
              adapter.
            </p>
            <div className="compare-stack">
              {report.items.map((item) => (
                <article key={item.index} className="compare-row">
                  <header>
                    <strong>#{item.index}</strong>
                    <span>
                      base {item.baseLatencyMs.toFixed(0)} ms · adapter{' '}
                      {item.adapterLatencyMs.toFixed(0)} ms
                    </span>
                  </header>
                  <pre className="compare-prompt">{item.prompt}</pre>
                  {item.reference ? (
                    <p className="muted">
                      Reference: <code>{item.reference}</code>
                    </p>
                  ) : null}
                  <div className="compare-grid">
                    <div>
                      <h3>Base</h3>
                      <pre>{item.baseOutput || '∅'}</pre>
                    </div>
                    <div>
                      <h3>Base + adapter</h3>
                      <pre>{item.adapterOutput || '∅'}</pre>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}
      </main>
    </ProjectGate>
  );
}