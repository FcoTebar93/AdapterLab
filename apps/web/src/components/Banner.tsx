import { useState } from 'react';
import { useT } from '../state/locale';

type BannerProps = {
  tone?: 'error' | 'info' | 'ok';
  children: string;
  detail?: string | null;
};

export function Banner({ tone = 'info', children, detail }: BannerProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className={`banner banner-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <p>{children}</p>
      {detail ? (
        <div className="banner-detail">
          <button type="button" className="ghost compact" onClick={() => setOpen((v) => !v)}>
            {t('common.details')}
          </button>
          {open ? <pre className="banner-pre">{detail}</pre> : null}
        </div>
      ) : null}
    </div>
  );
}
