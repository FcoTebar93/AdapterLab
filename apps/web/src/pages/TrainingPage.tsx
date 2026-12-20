import type { QuantizationMode, TrainingPreset } from '@adapterlab/contracts';
import { Link } from 'react-router-dom';
import { Banner } from '../components/Banner';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { ProjectGate } from '../components/ProjectGate';
import { useTrainingWizard, type WizardStep } from '../features/training/useTrainingWizard';
import { useT } from '../state/locale';

function failureKindLabel(code: string | null, localeHint: string): string | null {
  if (!code) return null;
  if (code === 'QLORA_UNAVAILABLE' || code === 'CUDA_REQUIRED' || code === 'BNB_UNAVAILABLE') {
    return localeHint;
  }
  if (code === 'TRAINING_OOM') return 'TRAINING_OOM';
  return null;
}

export function TrainingPage() {
  const t = useT();
  const wizard = useTrainingWizard();
  const {
    tab,
    setTab,
    step,
    setStep,
    runs,
    selectedRunId,
    setSelectedRunId,
    models,
    datasets,
    versions,
    events,
    name,
    setName,
    adapterName,
    setAdapterName,
    baseModelId,
    setBaseModelId,
    datasetId,
    setDatasetId,
    datasetVersionId,
    setDatasetVersionId,
    preset,
    setPreset,
    quantizationMode,
    setQuantizationMode,
    qloraCapability,
    seed,
    setSeed,
    maxSteps,
    setMaxSteps,
    presetNotes,
    computeTargets,
    computeTargetId,
    setComputeTargetId,
    showAdvanced,
    setShowAdvanced,
    error,
    message,
    busy,
    selectedRun,
    selectedModel,
    onLaunch,
    onCancel,
    canNext,
  } = wizard;

  const stepLabels = [
    t('training.stepModel'),
    t('training.stepData'),
    t('training.stepPreset'),
    t('training.stepReview'),
  ];

  return (
    <ProjectGate>
      <main className="page">
        <PageHeader title={t('training.title')} lede={t('training.lede')} />

        <div className="tabs">
          <button
            type="button"
            className={tab === 'wizard' ? 'active' : undefined}
            onClick={() => setTab('wizard')}
          >
            {t('training.tabWizard')}
          </button>
          <button
            type="button"
            className={tab === 'runs' ? 'active' : undefined}
            onClick={() => setTab('runs')}
          >
            {t('training.tabRuns')}
          </button>
          <Link to="/training/activity">{t('training.tabActivity')}</Link>
        </div>

        {error ? <Banner tone="error">{error}</Banner> : null}
        {message ? <Banner tone="ok">{message}</Banner> : null}

        {tab === 'wizard' ? (
          <section className="panel">
            <div className="wizard-steps" aria-label="Wizard">
              {stepLabels.map((label, index) => (
                <span
                  key={label}
                  className={
                    index === step ? 'wizard-pill active' : index < step ? 'wizard-pill done' : 'wizard-pill'
                  }
                >
                  {index + 1}. {label}
                </span>
              ))}
            </div>

            {step === 0 ? (
              <div className="wizard-step">
                <p className="lede muted">{t('training.selectModel')}</p>
                {models.length === 0 ? (
                  <EmptyState
                    title={t('empty.noModels')}
                    actionLabel={t('empty.noModelsCta')}
                    actionTo="/models"
                  />
                ) : (
                  <>
                    <label>
                      {t('training.runName')}
                      <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={160} />
                    </label>
                    <label>
                      {t('training.adapterName')}
                      <input
                        value={adapterName}
                        onChange={(e) => setAdapterName(e.target.value)}
                        required
                        maxLength={160}
                      />
                    </label>
                    <label>
                      {t('training.baseModel')}
                      <select value={baseModelId} onChange={(e) => setBaseModelId(e.target.value)} required>
                        {models.map((model) => (
                          <option key={model.id} value={model.id}>
                            {model.modelId}@{model.revision.slice(0, 8)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
              </div>
            ) : null}

            {step === 1 ? (
              <div className="wizard-step">
                <p className="lede muted">{t('training.selectData')}</p>
                {datasets.length === 0 ? (
                  <EmptyState
                    title={t('empty.noDatasets')}
                    actionLabel={t('empty.noDatasetsCta')}
                    actionTo="/datasets"
                  />
                ) : (
                  <>
                    <label>
                      {t('training.dataset')}
                      <select value={datasetId} onChange={(e) => setDatasetId(e.target.value)} required>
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
                        {versions.map((version) => (
                          <option key={version.id} value={version.id}>
                            v{version.versionNumber} · {version.trainRowCount}
                          </option>
                        ))}
                      </select>
                    </label>
                    {versions.length === 0 ? <p className="muted">{t('empty.noReadyDataset')}</p> : null}
                  </>
                )}
              </div>
            ) : null}

            {step === 2 ? (
              <div className="wizard-step">
                <p className="lede muted">{t('training.selectPreset')}</p>
                <label>
                  {t('training.preset')}
                  <select value={preset} onChange={(e) => setPreset(e.target.value as TrainingPreset)}>
                    <option value="QUICK">{t('training.presetQuick')}</option>
                    <option value="BALANCED">{t('training.presetBalanced')}</option>
                    <option value="CUSTOM">Custom</option>
                  </select>
                </label>
                {presetNotes ? <p className="field-help">{presetNotes}</p> : null}
                <label>
                  {t('training.compute')}
                  <select value={computeTargetId} onChange={(e) => setComputeTargetId(e.target.value)}>
                    {computeTargets.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · {item.providerType} · {item.status}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="ghost compact" onClick={() => setShowAdvanced((v) => !v)}>
                  {t('common.advanced')}
                </button>
                {showAdvanced ? (
                  <>
                    <label>
                      {t('training.quantization')}
                      <select
                        value={quantizationMode}
                        onChange={(e) => setQuantizationMode(e.target.value as QuantizationMode)}
                      >
                        <option value="NONE">{t('training.quantizationNone')}</option>
                        <option value="4BIT_NF4" disabled={qloraCapability?.available === false}>
                          {t('training.quantizationQlora')}
                        </option>
                      </select>
                    </label>
                    {qloraCapability && !qloraCapability.available ? (
                      <Banner tone="error" detail={qloraCapability.message}>
                        {t('training.qloraBlocked')}
                      </Banner>
                    ) : null}
                    {qloraCapability && !qloraCapability.available ? (
                      <Link className="button-link" to="/diagnostics">
                        {t('training.qloraBlockedCta')}
                      </Link>
                    ) : null}
                    <label>
                      {t('training.seed')}
                      <input value={seed} onChange={(e) => setSeed(e.target.value)} inputMode="numeric" />
                    </label>
                    {preset === 'CUSTOM' ? (
                      <label>
                        {t('training.maxSteps')}
                        <input value={maxSteps} onChange={(e) => setMaxSteps(e.target.value)} />
                      </label>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}

            {step === 3 ? (
              <div className="wizard-step">
                <p className="lede muted">{t('training.review')}</p>
                <dl className="meta">
                  <div>
                    <dt>{t('training.runName')}</dt>
                    <dd>{name}</dd>
                  </div>
                  <div>
                    <dt>{t('training.adapterName')}</dt>
                    <dd>{adapterName}</dd>
                  </div>
                  <div>
                    <dt>{t('training.baseModel')}</dt>
                    <dd>{selectedModel ? `${selectedModel.modelId}@${selectedModel.revision.slice(0, 8)}` : '—'}</dd>
                  </div>
                  <div>
                    <dt>{t('training.version')}</dt>
                    <dd>{datasetVersionId.slice(0, 8) || '—'}</dd>
                  </div>
                  <div>
                    <dt>{t('training.preset')}</dt>
                    <dd>
                      {preset} · {quantizationMode}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : null}

            <div className="wizard-actions">
              {step > 0 ? (
                <button type="button" className="ghost" onClick={() => setStep((s) => (s - 1) as WizardStep)}>
                  {t('common.back')}
                </button>
              ) : null}
              {step < 3 ? (
                <button
                  type="button"
                  disabled={!canNext}
                  onClick={() => setStep((s) => (s + 1) as WizardStep)}
                >
                  {t('common.next')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={
                    busy ||
                    !baseModelId ||
                    !datasetVersionId ||
                    (quantizationMode === '4BIT_NF4' && qloraCapability?.available === false)
                  }
                  onClick={() => void onLaunch()}
                >
                  {t('training.launch')}
                </button>
              )}
            </div>
          </section>
        ) : (
          <>
            <section className="panel">
              <h2>{t('training.tabRuns')}</h2>
              {runs.length === 0 ? (
                <EmptyState
                  title={t('empty.noRuns')}
                  actionLabel={t('empty.noRunsCta')}
                  onAction={() => setTab('wizard')}
                />
              ) : (
                <ul className="list">
                  {runs.map((run) => (
                    <li key={run.id}>
                      <button
                        type="button"
                        className={run.id === selectedRunId ? 'list-item active' : 'list-item'}
                        onClick={() => setSelectedRunId(run.id)}
                      >
                        <strong>{run.name}</strong>
                        <span>
                          {run.status} · {run.preset}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {selectedRun ? (
              <section className="panel">
                <h2>{selectedRun.name}</h2>
                <dl className="meta">
                  <div>
                    <dt>Status</dt>
                    <dd>{selectedRun.status}</dd>
                  </div>
                  <div>
                    <dt>Job</dt>
                    <dd>{selectedRun.jobId ?? '—'}</dd>
                  </div>
                  {selectedRun.failureMessage ? (
                    <div>
                      <dt>Failure</dt>
                      <dd>
                        {failureKindLabel(selectedRun.failureCode, t('training.qloraBlocked'))}
                        <div>
                          {selectedRun.failureCode}: {selectedRun.failureMessage}
                        </div>
                      </dd>
                    </div>
                  ) : null}
                </dl>
                {selectedRun.jobId &&
                !['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(selectedRun.status) ? (
                  <button type="button" className="danger" onClick={() => void onCancel()} disabled={busy}>
                    {t('jobs.cancel')}
                  </button>
                ) : null}
                <h3>{t('jobs.timeline')}</h3>
                {events.length === 0 ? (
                  <p className="muted">…</p>
                ) : (
                  <ol className="timeline">
                    {events.map((event) => (
                      <li key={event.id}>
                        <code>{event.eventType}</code>{' '}
                        <span className="muted">{new Date(event.createdAt).toLocaleTimeString()}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            ) : null}
          </>
        )}
      </main>
    </ProjectGate>
  );
}
