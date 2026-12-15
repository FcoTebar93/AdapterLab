import type { Job, JobEvent } from '@adapterlab/contracts';
import { useEffect, useState } from 'react';
import { cancelJob, listJobEvents, listJobs, openJobEventStream } from '../api/jobs';
import { getSelectedProjectId, listProjects } from '../api/projects';

export function JobsPage() {
  const [projectId, setProjectId] = useState<string | null>(getSelectedProjectId());
  const [projectName, setProjectName] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [events, setEvents] = useState<JobEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refreshJobs(signal?: AbortSignal) {
    const selected = getSelectedProjectId();
    setProjectId(selected);
    if (!selected) {
      setJobs([]);
      setSelectedJobId(null);
      setProjectName(null);
      return;
    }
    const projects = await listProjects(signal);
    setProjectName(projects.find((item) => item.id === selected)?.name ?? null);
    const items = await listJobs(selected, signal);
    setJobs(items);
    if (selectedJobId && items.some((item) => item.id === selectedJobId)) {
      return;
    }
    setSelectedJobId(items[0]?.id ?? null);
  }

  useEffect(() => {
    const controller = new AbortController();
    void refreshJobs(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load jobs');
    });
    return () => controller.abort();
  }, []);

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
        setEvents((prev) => {
          if (prev.some((item) => item.id === event.id)) return prev;
          return [...prev, event];
        });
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
      setMessage('Cancellation requested');
      await refreshJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setBusy(false);
    }
  }

  if (!projectId) {
    return (
      <main className="page">
        <section className="hero">
          <p className="eyebrow">Phase 3</p>
          <h1>Jobs</h1>
          <p className="lede">Select a project first to inspect job orchestration.</p>
        </section>
      </main>
    );
  }

  const selected = jobs.find((job) => job.id === selectedJobId) ?? null;

  return (
    <main className="page">
      <section className="hero">
        <p className="eyebrow">Phase 3</p>
        <h1>Jobs</h1>
        <p className="lede">
          Follow real job state for project <strong>{projectName ?? projectId}</strong> over the
          durable SSE timeline. Job creation for training arrives in Phase 4 — this page does not
          enqueue demo or synthetic work.
        </p>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Recent jobs</h2>
          <span className="muted">{jobs.length} shown</span>
        </div>
        {jobs.length === 0 ? (
          <p className="muted">
            No jobs yet. Training runs will appear here once Phase 4 enqueues real TRAINING jobs.
          </p>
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
                      attempt {job.attempt}/{job.maxAttempts} · {job.id.slice(0, 8)}…
                    </p>
                  </div>
                  <div className="entity-actions">
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => setSelectedJobId(job.id)}
                      disabled={active}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      className="danger"
                      disabled={
                        busy ||
                        ['SUCCEEDED', 'FAILED', 'CANCELLED', 'CANCEL_REQUESTED'].includes(
                          job.status,
                        )
                      }
                      onClick={() => void onCancel(job.id)}
                    >
                      Cancel
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {selected && (
        <section className="panel">
          <div className="panel-header">
            <h2>Event timeline</h2>
            <span className="muted">{events.length} events</span>
          </div>
          {events.length === 0 ? (
            <p className="muted">Waiting for events…</p>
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
      )}

      {message && <p className="muted">{message}</p>}
      {error && <p className="form-error">{error}</p>}
    </main>
  );
}
