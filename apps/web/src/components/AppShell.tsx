import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { fetchSystemCapabilities } from '../api/system';
import { useLocale, useT } from '../state/locale';
import { useProject } from '../state/project';

function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 14 14" aria-hidden="true">
      <path fill="currentColor" d="M7 0 L14 12 H0 Z" />
    </svg>
  );
}

type NavItem = { to: string; labelKey: string; end?: boolean };

const prepare: NavItem[] = [
  { to: '/projects', labelKey: 'nav.projects' },
  { to: '/models', labelKey: 'nav.models' },
  { to: '/datasets', labelKey: 'nav.datasets' },
  { to: '/diagnostics', labelKey: 'nav.diagnostics' },
];

const train: NavItem[] = [
  { to: '/training', labelKey: 'nav.training' },
  { to: '/training/activity', labelKey: 'nav.activity' },
];

const validate: NavItem[] = [
  { to: '/adapters', labelKey: 'nav.adapters' },
  { to: '/evaluations', labelKey: 'nav.evaluations' },
  { to: '/deployments', labelKey: 'nav.deployments' },
];

function NavGroup({ title, items }: { title: string; items: NavItem[] }) {
  const t = useT();
  return (
    <div className="nav-group">
      <span className="nav-group-label">{title}</span>
      <div className="nav-group-links">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            {t(item.labelKey)}
          </NavLink>
        ))}
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const { projects, selectedId, selectProject } = useProject();
  const [readiness, setReadiness] = useState<'cpu' | 'gpu' | 'unknown'>('unknown');

  useEffect(() => {
    const controller = new AbortController();
    void fetchSystemCapabilities(controller.signal)
      .then((caps) => {
        const hasCuda = Boolean(caps.hardware?.cuda.available && caps.hardware.cuda.deviceCount > 0);
        setReadiness(hasCuda ? 'gpu' : 'cpu');
      })
      .catch(() => setReadiness('unknown'));
    return () => controller.abort();
  }, []);

  const readinessLabel =
    readiness === 'gpu'
      ? t('shell.readinessGpu')
      : readiness === 'cpu'
        ? t('shell.readinessCpu')
        : t('shell.readinessUnknown');

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-left">
          <NavLink to="/" className="brand" end>
            <BrandMark />
            {t('brand')}
          </NavLink>
          <label className="project-switcher">
            <span className="sr-only">{t('shell.project')}</span>
            <select
              value={selectedId ?? ''}
              onChange={(event) => selectProject(event.target.value || null)}
              aria-label={t('shell.project')}
            >
              <option value="">{t('shell.noProject')}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <span className={`readiness-badge readiness-${readiness}`}>{readinessLabel}</span>
        </div>

        <nav className="nav" aria-label="Primary">
          <NavLink to="/" end className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
            {t('nav.home')}
          </NavLink>
          <NavGroup title={t('nav.prepare')} items={prepare} />
          <NavGroup title={t('nav.train')} items={train} />
          <NavGroup title={t('nav.validate')} items={validate} />
        </nav>

        <div className="locale-switch" role="group" aria-label={t('shell.language')}>
          <button
            type="button"
            className={locale === 'es' ? 'ghost compact active' : 'ghost compact'}
            onClick={() => setLocale('es')}
          >
            ES
          </button>
          <button
            type="button"
            className={locale === 'en' ? 'ghost compact active' : 'ghost compact'}
            onClick={() => setLocale('en')}
          >
            EN
          </button>
        </div>
      </header>
      {children}
    </div>
  );
}
