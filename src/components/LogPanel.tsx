import { useI18n } from '../i18n';
import { formatClock } from '../lib/format';
import type { LogEntry } from '../lib/types';
import { TrashIcon } from './Icons';
import { Button } from './ui';

interface LogPanelProps {
  logs: LogEntry[];
  onClear: () => void;
}

export function LogPanel({ logs, onClear }: LogPanelProps) {
  const { t } = useI18n();

  return (
    <section className="card log-card">
      <header className="card-head">
        <h2>{t('log.title')}</h2>
        <Button
          variant="ghost"
          size="sm"
          icon={<TrashIcon size={13} />}
          onClick={onClear}
          disabled={logs.length === 0}
        >
          {t('log.clear')}
        </Button>
      </header>

      <ol className="log-list" role="log" aria-live="polite">
        {logs.length === 0 ? (
          <li className="log-empty">{t('log.empty')}</li>
        ) : (
          logs.map((entry) => (
            <li key={entry.id} className={`log-entry log-entry--${entry.level}`}>
              <span className="log-time">{formatClock(entry.ts)}</span>
              <span className={`log-source log-source--${entry.source.toLowerCase()}`}>
                {entry.source}
              </span>
              <span className="log-text">{entry.text ?? t(entry.key, entry.params)}</span>
            </li>
          ))
        )}
      </ol>
    </section>
  );
}
