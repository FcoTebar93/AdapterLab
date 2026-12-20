import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listAdapters } from '../api/adapters';
import { listDatasets, listDatasetVersions } from '../api/datasets';
import { listDeployments } from '../api/deployments';
import { listResolvedModels } from '../api/models';
import { listTrainingRuns } from '../api/training';
import { ConstellationField } from '../components/ConstellationField';
import { useT } from '../state/locale';
import { useProject } from '../state/project';

type Checklist = {
  project: boolean;
  model: boolean;
  dataset: boolean;
  train: boolean;
  adapter: boolean;
  deploy: boolean;
};

async function optionalLoad<T>(loader: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await loader();
  } catch {
    return fallback;
  }
}

export function HomePage() {
  const t = useT();
  const { selectedId, projects, loading } = useProject();
  const [checklist, setChecklist] = useState<Checklist>({
    project: false,
    model: false,
    dataset: false,
    train: false,
    adapter: false,
    deploy: false,
  });

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const hasProject = Boolean(selectedId) || projects.length > 0;
      let model = false;
      let dataset = false;
      let train = false;
      let adapter = false;
      let deploy = false;
      const models = await optionalLoad(() => listResolvedModels(controller.signal), []);
      model = models.length > 0;
      if (selectedId) {
        const projectState = await optionalLoad(
          async () => {
            const [datasets, runs, adapters, deployments] = await Promise.all([
              listDatasets(selectedId, controller.signal),
              listTrainingRuns(selectedId, controller.signal),
              listAdapters(selectedId, controller.signal),
              listDeployments(selectedId, controller.signal),
            ]);
            let hasReadyDataset = false;
            if (datasets[0]) {
              const versions = await listDatasetVersions(datasets[0].id, controller.signal);
              hasReadyDataset = versions.some((item) => item.status === 'READY');
            }
            return {
              dataset: hasReadyDataset,
              train: runs.length > 0,
              adapter: adapters.length > 0,
              deploy: deployments.length > 0,
            };
          },
          { dataset: false, train: false, adapter: false, deploy: false },
        );
        dataset = projectState.dataset;
        train = projectState.train;
        adapter = projectState.adapter;
        deploy = projectState.deploy;
      }
      if (!controller.signal.aborted) {
        setChecklist({ project: hasProject, model, dataset, train, adapter, deploy });
      }
    }
    if (!loading) void load();
    return () => controller.abort();
  }, [selectedId, projects.length, loading]);

  const steps = [
    { key: 'project' as const, label: t('home.stepProject'), to: '/projects' },
    { key: 'model' as const, label: t('home.stepModel'), to: '/models' },
    { key: 'dataset' as const, label: t('home.stepDataset'), to: '/datasets' },
    { key: 'train' as const, label: t('home.stepTrain'), to: '/training' },
    { key: 'adapter' as const, label: t('home.stepAdapter'), to: '/adapters' },
    { key: 'deploy' as const, label: t('home.stepDeploy'), to: '/deployments' },
  ];

  return (
    <main className="page landing">
      <section className="landing-hero">
        <div className="landing-hero-copy">
          <p className="eyebrow">{t('home.eyebrow')}</p>
          <h1 className="brand-display">{t('home.title')}</h1>
          <p className="lede">{t('home.lede')}</p>
          <div className="cta-row">
            {selectedId ? (
              <Link className="button-link" to="/training">
                {t('home.ctaOpen')}
              </Link>
            ) : (
              <Link className="button-link" to="/projects">
                {t('home.ctaCreate')}
              </Link>
            )}
          </div>
        </div>
        <div className="landing-hero-visual" aria-hidden="true">
          <ConstellationField />
        </div>
      </section>

      <section className="landing-section checklist-section">
        <div className="landing-section-stack">
          <h2>{t('home.checklistTitle')}</h2>
          <p className="lede muted">{t('home.checklistLede')}</p>
        </div>
        <ol className="checklist">
          {steps.map((step) => {
            const done = checklist[step.key];
            return (
              <li key={step.key} className={done ? 'checklist-item done' : 'checklist-item'}>
                <div>
                  <strong>{step.label}</strong>
                  <span className="muted">{done ? t('home.done') : t('home.todo')}</span>
                </div>
                <Link className="ghost compact" to={step.to}>
                  {t('common.open')}
                </Link>
              </li>
            );
          })}
        </ol>
      </section>
    </main>
  );
}
