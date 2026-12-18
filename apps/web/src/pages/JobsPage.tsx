import type { Job, JobEvent } from '@adapterlab/contracts';
import { useEffect, useState } from 'react';
import { cancelJob, listJobEvents, listJobs, openJobEventStream } from '../api/jobs';
import { Banner } from '../components/Banner';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { ProjectGate } from '../components/ProjectGate';
import { useT } from '../state/locale';
import { useProject } from '../state/project';

export function JobsPage() {
  const t = useT();
  const { selectedId } = useProject();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [events, setEvents] = useState<JobEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refreshJobs(signal?: AbortSignal) {
    if (!selectedId) {
      setJobs([]);
      setSelectedJobId(null);
      return;
    }
    const items = await listJobs(selectedId, signal);
    setJobs(items);
    if (selectedJobId && items.some((item) => item.id === selectedJobId)) return;
    setSelectedJobId(items[0]?.id ?? null);
  }

  useEffect(() => {
    const controller = new AbortController();
    void refreshJobs(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load jobs');
    });
    return () => controller.abort();
  }, [selectedId]);

  useEffect(() => {
    if (!selectedJobId) {
      setEvents([]);
      return;
    }
    let closed = false;
    const controller = new AbortController();
    void listJobEvents(selectedJobId, 0, controller.signal)
      .then((items) => {
        if (!closed) setEvents(items);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || closed) return;
        setError(err instanceof Error ? err.message : 'Failed to load events');
      });

    const stop = openJobEventStream(selectedJobId, {
      onEvent: (event) => {
        setEvents((prev) => (prev.some((item) => item.id === event.id) ? prev : [...prev, event]));
      },
      onEnd: () => {
        void refreshJobs();
      },
    });

    return () => {
      closed = true;
      controller.abort();
      stop();
    };
  }, [selectedJobId]);

  async function onCancel(jobId: string) {
    setBusy(true);
    setError(null);
    try {
      await cancelJob(jobId);
      await refreshJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setBusy(false);
    }
  }

  const selected = jobs.find((job) => job.id === selectedJobId) ?? null;

  return (
    <ProjectGate>
      <main className="page">
        <PageHeader title={t('jobs.title')} lede={t('jobs.lede')} />
        {error ? <Banner tone="error">{error}</Banner> : null}

        <section className="panel">
          <div className="panel-header">
            <h2>{t('jobs.title')}</h2>
            <span className="muted">{t('common.total', { count: jobs.length })}</span>
          </div>
          {jobs.length === 0 ? (
            <EmptyState title={t('empty.noJobs')} actionLabel={t('empty.noRunsCta')} actionTo="/training" />
          ) : (
            <ul className="entity-list">
              {jobs.map((job) => {
                const active = job.id === selectedJobId;
                return (
                  <li key={job.id} className={active ? 'entity-item selected' : 'entity-item'}>
                    <div>
                      <strong>
                        {job.kind} · {job.status}
                      </strong>
                      <p className="muted">
                        {job.attempt}/{job.maxAttempts} · {job.id.slice(0, 8)}…
                      </p>
                    </div>
                    <div className="entity-actions">
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => setSelectedJobId(job.id)}
                        disabled={active}
                      >
                        {t('common.open')}
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={
                          busy ||
                          ['SUCCEEDED', 'FAILED', 'CANCELLED', 'CANCEL_REQUESTED'].includes(job.status)
                        }
                        onClick={() => void onCancel(job.id)}
                      >
                        {t('jobs.cancel')}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {selected ? (
          <section className="panel">
            <div className="panel-header">
              <h2>{t('jobs.timeline')}</h2>
              <span className="muted">{events.length}</span>
            </div>
            {events.length === 0 ? (
              <p className="muted">…</p>
            ) : (
              <ul className="entity-list">
                {events.map((event) => (
                  <li key={event.id} className="entity-item">
                    <div>
                      <strong>
                        #{event.id} · {event.eventType}
                      </strong>
                      <pre className="code-block">{JSON.stringify(event.payload, null, 2)}</pre>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </main>
    </ProjectGate>
  );
}
