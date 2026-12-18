import { Link } from 'react-router-dom';

type EmptyStateProps = {
  title: string;
  body?: string;
  actionLabel?: string;
  actionTo?: string;
  onAction?: () => void;
};

export function EmptyState({ title, body, actionLabel, actionTo, onAction }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <p className="empty-state-title">{title}</p>
      {body ? <p className="muted">{body}</p> : null}
      {actionLabel && actionTo ? (
        <Link className="button-link" to={actionTo}>
          {actionLabel}
        </Link>
      ) : null}
      {actionLabel && onAction && !actionTo ? (
        <button type="button" onClick={onAction}>
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
