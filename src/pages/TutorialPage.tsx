import { useState } from 'react';
import { useI18n } from '../i18n';
import { Segmented } from '../components/ui';

type Viewport = 'desktop' | 'tablet' | 'phone';

const GUIDE_PATH = 'phone-connect-guide.html';

export function TutorialPage() {
  const { t } = useI18n();
  const [viewport, setViewport] = useState<Viewport>('desktop');
  const [reloadKey, setReloadKey] = useState(0);

  const src = `${import.meta.env.BASE_URL}${GUIDE_PATH}`;
  const options: { value: Viewport; label: string }[] = [
    { value: 'desktop', label: t('tutorial.desktop') },
    { value: 'tablet', label: t('tutorial.tablet') },
    { value: 'phone', label: t('tutorial.phone') },
  ];

  return (
    <div className="page tutorial-page">
      <div className="page-head">
        <div>
          <h1>{t('tutorial.title')}</h1>
          <p className="page-sub">{t('tutorial.subtitle')}</p>
        </div>
        <div className="head-actions">
          <Segmented
            size="sm"
            value={viewport}
            options={options}
            onChange={setViewport}
            ariaLabel={t('tutorial.viewport')}
          />
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => setReloadKey((key) => key + 1)}
            aria-label={t('tutorial.reload')}
          >
            <span className="btn-icon">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <path d="M20 11a8 8 0 1 0-2.6 6" />
                <path d="M20 4.5V11h-6.5" />
              </svg>
            </span>
            <span className="btn-label">{t('tutorial.reload')}</span>
          </button>
        </div>
      </div>

      <div className="browser-shell">
        <div className="browser-bar">
          <span className="browser-dots" aria-hidden>
            <i />
            <i />
            <i />
          </span>
          <span className="browser-url" title={src}>
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <rect x="5" y="10.5" width="14" height="9.5" rx="2.2" />
              <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
            </svg>
            relay.app/guide/phone-connect
          </span>
          <button
            type="button"
            className="browser-reload"
            onClick={() => setReloadKey((key) => key + 1)}
            aria-label={t('tutorial.reload')}
            title={t('tutorial.reload')}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M20 11a8 8 0 1 0-2.6 6" />
              <path d="M20 4.5V11h-6.5" />
            </svg>
          </button>
        </div>

        <div className={`browser-viewport browser-viewport--${viewport}`}>
          <iframe
            key={reloadKey}
            className="browser-frame"
            src={src}
            title={t('tutorial.title')}
          />
        </div>
      </div>

      <p className="tutorial-hint">{t('tutorial.hint')}</p>
    </div>
  );
}
