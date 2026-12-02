import { LOCALE_OPTIONS, useI18n } from '../i18n';
import type { ConnectionState, GatewayMode, Locale, Page } from '../lib/types';
import { BotIcon, GridIcon, MonitorIcon, PlayIcon, SlidersIcon, SparkleIcon } from './Icons';
import { Segmented } from './ui';

interface SidebarProps {
  page: Page;
  onNavigate: (page: Page) => void;
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  connection: ConnectionState;
  mode: GatewayMode;
}

export function Sidebar({
  page,
  onNavigate,
  locale,
  onLocaleChange,
  connection,
  mode,
}: SidebarProps) {
  const { t } = useI18n();

  const items: { id: Page; label: string; icon: JSX.Element }[] = [
    { id: 'console', label: t('nav.console'), icon: <GridIcon size={17} /> },
    { id: 'agents', label: t('nav.agents'), icon: <BotIcon size={17} /> },
    { id: 'phone', label: t('nav.phone'), icon: <MonitorIcon size={17} /> },
    { id: 'tutorial', label: t('nav.tutorial'), icon: <PlayIcon size={17} /> },
    { id: 'host', label: t('nav.host'), icon: <SparkleIcon size={17} /> },
    { id: 'settings', label: t('nav.settings'), icon: <SlidersIcon size={17} /> },
  ];

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark" aria-hidden>
          <svg width="30" height="30" viewBox="0 0 30 30">
            <rect width="30" height="30" rx="9" fill="currentColor" />
            <path
              d="M20.6 16.9v2.2a1.6 1.6 0 0 1-1.8 1.6 16 16 0 0 1-6.9-2.5 15.7 15.7 0 0 1-4.8-4.8A16 16 0 0 1 4.6 6.5 1.6 1.6 0 0 1 6.2 4.7h2.2a1.6 1.6 0 0 1 1.6 1.4c.1.8.3 1.5.6 2.2a1.6 1.6 0 0 1-.4 1.7l-.9.9a12.8 12.8 0 0 0 4.8 4.8l.9-.9a1.6 1.6 0 0 1 1.7-.4c.7.3 1.4.5 2.2.6a1.6 1.6 0 0 1 1.7 1.9Z"
              fill="#FBF8F2"
            />
            <path
              d="M22.4 6.1l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z"
              fill="#E8874F"
            />
          </svg>
        </span>
        <span className="brand-copy">
          <span className="brand-name">{t('app.name')}</span>
          <span className="brand-tag">{t('app.tag')}</span>
        </span>
      </div>

      <nav className="nav" aria-label={t('app.name')}>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-item ${page === item.id ? 'is-active' : ''}`}
            aria-current={page === item.id ? 'page' : undefined}
            onClick={() => onNavigate(item.id)}
          >
            <span className="nav-icon">{item.icon}</span>
            {item.label}
          </button>
        ))}
      </nav>

      <div className="sidebar-spacer" />

      <div className="sidebar-block">
        <span className="micro">{t('lang.aria')}</span>
        <Segmented
          size="sm"
          value={locale}
          options={LOCALE_OPTIONS.map((option) => ({
            value: option.id,
            label: option.label,
            title: option.id,
          }))}
          onChange={onLocaleChange}
          ariaLabel={t('lang.aria')}
        />
      </div>

      <div className={`conn-card conn-card--${connection}`}>
        <span className="conn-dot" aria-hidden />
        <span className="conn-copy">
          <span className="conn-state">{t(`conn.${connection}`)}</span>
          <span className="conn-mode">{t(`mode.${mode}`)}</span>
        </span>
      </div>

      <span className="sidebar-foot">{t('app.version')}</span>
    </aside>
  );
}
