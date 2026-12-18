import { Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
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

export function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/models" element={<ModelsPage />} />
        <Route path="/datasets" element={<DatasetsPage />} />
        <Route path="/training" element={<TrainingPage />} />
        <Route path="/training/activity" element={<JobsPage />} />
        <Route path="/jobs" element={<JobsPage />} />
        <Route path="/adapters" element={<AdaptersPage />} />
        <Route path="/evaluations" element={<EvaluationsPage />} />
        <Route path="/deployments" element={<DeploymentsPage />} />
        <Route path="/diagnostics" element={<DiagnosticsPage />} />
        <Route path="*" element={<HomePage />} />
      </Routes>
    </AppShell>
  );
}
