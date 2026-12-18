import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../state/locale';
import { useProject } from '../state/project';

export function ProjectGate({ children }: { children: ReactNode }) {
  const t = useT();
  const { selectedId, loading } = useProject();

  if (loading) {
    return (
      <main className="page">
        <p className="muted">{t('common.loading')}</p>
      </main>
    );
  }

  if (!selectedId) {
    return (
      <main className="page">
        <section className="panel gate-panel">
          <h1>{t('gate.title')}</h1>
          <p className="lede">{t('gate.body')}</p>
          <Link className="button-link" to="/projects">
            {t('gate.cta')}
          </Link>
        </section>
      </main>
    );
  }

  return <>{children}</>;
}
