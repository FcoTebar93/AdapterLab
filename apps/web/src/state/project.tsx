import type { Project } from '@adapterlab/contracts';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  getSelectedProjectId,
  listProjects,
  setSelectedProjectId as persistSelectedProjectId,
} from '../api/projects';

type ProjectContextValue = {
  projects: Project[];
  selectedId: string | null;
  selected: Project | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  selectProject: (id: string | null) => void;
};

const ProjectContext = createContext<ProjectContextValue | null>(null);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => getSelectedProjectId());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await listProjects();
      setProjects(items);
      const current = getSelectedProjectId();
      if (current && items.some((item) => item.id === current)) {
        setSelectedId(current);
      } else if (items[0]) {
        persistSelectedProjectId(items[0].id);
        setSelectedId(items[0].id);
      } else {
        persistSelectedProjectId(null);
        setSelectedId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selectProject = useCallback((id: string | null) => {
    persistSelectedProjectId(id);
    setSelectedId(id);
  }, []);

  const selected = useMemo(
    () => projects.find((item) => item.id === selectedId) ?? null,
    [projects, selectedId],
  );

  const value = useMemo(
    () => ({
      projects,
      selectedId,
      selected,
      loading,
      error,
      refresh,
      selectProject,
    }),
    [projects, selectedId, selected, loading, error, refresh, selectProject],
  );

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProject must be used within ProjectProvider');
  return ctx;
}
