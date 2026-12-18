import { useState, type FormEvent } from 'react';
import { createProject, deleteProject } from '../api/projects';
import { Banner } from '../components/Banner';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { useT } from '../state/locale';
import { useProject } from '../state/project';

export function ProjectsPage() {
  const t = useT();
  const { projects, selectedId, selectProject, refresh, error: loadError } = useProject();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);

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
      selectProject(project.id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('projects.createError'));
    } finally {
      setBusy(false);
    }
  }

  async function onConfirmDelete() {
    if (!pendingDelete) return;
    setBusy(true);
    setError(null);
    try {
      await deleteProject(pendingDelete.id);
      if (selectedId === pendingDelete.id) selectProject(null);
      setPendingDelete(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('projects.deleteError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <PageHeader title={t('projects.title')} lede={t('projects.lede')} />

      {(error || loadError) && <Banner tone="error">{error ?? loadError ?? ''}</Banner>}

      <section className="panel">
        <div className="panel-header">
          <h2>{t('projects.createTitle')}</h2>
        </div>
        <form className="stack-form" onSubmit={onCreate}>
          <label>
            {t('projects.name')}
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={120}
              required
              placeholder={t('projects.namePlaceholder')}
            />
          </label>
          <label>
            {t('projects.description')}
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              placeholder={t('projects.descriptionPlaceholder')}
            />
          </label>
          <button type="submit" disabled={busy || !name.trim()}>
            {t('common.create')}
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>{t('projects.listTitle')}</h2>
          <span className="muted">{t('common.total', { count: projects.length })}</span>
        </div>
        {projects.length === 0 ? (
          <EmptyState title={t('empty.noProjects')} />
        ) : (
          <ul className="entity-list">
            {projects.map((project) => {
              const selected = project.id === selectedId;
              return (
                <li key={project.id} className={selected ? 'entity-item selected' : 'entity-item'}>
                  <div>
                    <strong>{project.name}</strong>
                    <p className="muted">{project.description || t('common.noDescription')}</p>
                    {selected && <span className="badge status-ok">{t('common.selected')}</span>}
                  </div>
                  <div className="entity-actions">
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => selectProject(project.id)}
                      disabled={selected}
                    >
                      {t('common.select')}
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => setPendingDelete({ id: project.id, name: project.name })}
                      disabled={busy}
                    >
                      {t('common.delete')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        message={t('projects.confirmDelete', { name: pendingDelete?.name ?? '' })}
        confirmLabel={t('common.delete')}
        danger
        busy={busy}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void onConfirmDelete()}
      />
    </main>
  );
}
