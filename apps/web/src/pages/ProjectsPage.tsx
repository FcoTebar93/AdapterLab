import type { Project } from '@adapterlab/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import {
  createProject,
  deleteProject,
  getSelectedProjectId,
  listProjects,
  setSelectedProjectId,
} from '../api/projects';

export function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(getSelectedProjectId());
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh(signal?: AbortSignal) {
    const items = await listProjects(signal);
    setProjects(items);
    const current = getSelectedProjectId();
    if (current && items.some((item) => item.id === current)) {
      setSelectedId(current);
      return;
    }
    if (items[0]) {
      setSelectedProjectId(items[0].id);
      setSelectedId(items[0].id);
    } else {
      setSelectedProjectId(null);
      setSelectedId(null);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load projects');
    });
    return () => controller.abort();
  }, []);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const project = await createProject({
        name,
        description: description.trim() ? description.trim() : null,
      });
      setName('');
      setDescription('');
      setSelectedProjectId(project.id);
      setSelectedId(project.id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create project');
    } finally {
      setBusy(false);
    }
  }

  async function onSelect(id: string) {
    setSelectedProjectId(id);
    setSelectedId(id);
  }

  async function onDelete(id: string) {
    setBusy(true);
    setError(null);
    try {
      await deleteProject(id);
      if (getSelectedProjectId() === id) {
        setSelectedProjectId(null);
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete project');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <section className="hero">
        <p className="eyebrow">Phase 1</p>
        <h1>Projects</h1>
        <p className="lede">
          Create and select a local project. Later phases scope datasets, training runs and adapters
          to the selected project.
        </p>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Create project</h2>
        </div>
        <form className="stack-form" onSubmit={onCreate}>
          <label>
            Name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={120}
              required
              placeholder="my-lora-lab"
            />
          </label>
          <label>
            Description
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              placeholder="Optional notes"
            />
          </label>
          <button type="submit" disabled={busy || !name.trim()}>
            Create project
          </button>
        </form>
        {error && <p className="form-error">{error}</p>}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Your projects</h2>
          <span className="muted">{projects.length} total</span>
        </div>
        {projects.length === 0 ? (
          <p className="muted">No projects yet. Create one to continue.</p>
        ) : (
          <ul className="entity-list">
            {projects.map((project) => {
              const selected = project.id === selectedId;
              return (
                <li key={project.id} className={selected ? 'entity-item selected' : 'entity-item'}>
                  <div>
                    <strong>{project.name}</strong>
                    <p className="muted">{project.description || 'No description'}</p>
                    {selected && <span className="badge status-ok">Selected</span>}
                  </div>
                  <div className="entity-actions">
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => void onSelect(project.id)}
                      disabled={selected}
                    >
                      Select
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => void onDelete(project.id)}
                      disabled={busy}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
