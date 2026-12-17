import { NavLink, Route, Routes } from 'react-router-dom';
import { AdaptersPage } from './pages/AdaptersPage';
import { DatasetsPage } from './pages/DatasetsPage';
import { DeploymentsPage } from './pages/DeploymentsPage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { EvaluationsPage } from './pages/EvaluationsPage';
import { HomePage } from './pages/HomePage';
import { JobsPage } from './pages/JobsPage';
import { ModelsPage } from './pages/ModelsPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { TrainingPage } from './pages/TrainingPage';

function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 14 14" aria-hidden="true">
      <defs>
        <linearGradient id="brandGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#8052ff" />
          <stop offset="100%" stopColor="#15846e" />
        </linearGradient>
      </defs>
      <path fill="url(#brandGrad)" d="M7 0 L14 12 H0 Z" />
    </svg>
  );
}

export function App() {
  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/" className="brand">
          <BrandMark />
          AdapterLab
        </NavLink>
        <nav className="nav" aria-label="Primary">
          <NavLink to="/" end className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
            Home
          </NavLink>
          <NavLink
            to="/projects"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Projects
          </NavLink>
          <NavLink
            to="/models"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Models
          </NavLink>
          <NavLink
            to="/datasets"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Datasets
          </NavLink>
          <NavLink
            to="/jobs"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Jobs
          </NavLink>
          <NavLink
            to="/training"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Training
          </NavLink>
          <NavLink
            to="/adapters"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Adapters
          </NavLink>
          <NavLink
            to="/evaluations"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Evaluations
          </NavLink>
          <NavLink
            to="/deployments"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Deployments
          </NavLink>
          <NavLink
            to="/diagnostics"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Diagnostics
          </NavLink>
        </nav>
      </header>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/models" element={<ModelsPage />} />
        <Route path="/datasets" element={<DatasetsPage />} />
        <Route path="/jobs" element={<JobsPage />} />
        <Route path="/training" element={<TrainingPage />} />
        <Route path="/adapters" element={<AdaptersPage />} />
        <Route path="/evaluations" element={<EvaluationsPage />} />
        <Route path="/deployments" element={<DeploymentsPage />} />
        <Route path="/diagnostics" element={<DiagnosticsPage />} />
        <Route path="*" element={<HomePage />} />
      </Routes>
    </div>
  );
}
