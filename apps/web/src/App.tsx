import { NavLink, Route, Routes } from 'react-router-dom';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { HomePage } from './pages/HomePage';
import { ModelsPage } from './pages/ModelsPage';
import { ProjectsPage } from './pages/ProjectsPage';

const upcoming = [
  { to: '/datasets', label: 'Datasets' },
  { to: '/training', label: 'Training' },
  { to: '/adapters', label: 'Adapters' },
  { to: '/evaluations', label: 'Evaluations' },
  { to: '/deployments', label: 'Deployments' },
] as const;

export function App() {
  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/" className="brand">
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
            to="/diagnostics"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Diagnostics
          </NavLink>
          {upcoming.map((item) => (
            <span key={item.to} className="nav-link disabled" title="Coming in a later phase">
              {item.label}
            </span>
          ))}
        </nav>
      </header>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/models" element={<ModelsPage />} />
        <Route path="/diagnostics" element={<DiagnosticsPage />} />
        <Route path="*" element={<HomePage />} />
      </Routes>
    </div>
  );
}
