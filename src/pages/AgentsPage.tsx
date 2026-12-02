import { BotIcon } from '../components/Icons';
import { Switch } from '../components/ui';
import { LANGUAGE_LABEL } from '../lib/data';
import { formatCount } from '../lib/format';
import type { AiAgent } from '../lib/types';
import { useI18n } from '../i18n';

interface AgentsPageProps {
  agents: AiAgent[];
  onToggle: (id: string, enabled: boolean) => void;
}

export function AgentsPage({ agents, onToggle }: AgentsPageProps) {
  const { t } = useI18n();
  const online = agents.filter((agent) => agent.enabled).length;
  const handled = agents.reduce((sum, agent) => sum + agent.handled, 0);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('agents.title')}</h1>
          <p className="page-sub">{t('agents.subtitle')}</p>
        </div>
        <span className="route-note">{t('agents.routeNote')}</span>
      </div>

      <div className="stat-strip">
        <div className="stat">
          <span className="micro">{t('agents.stat.online')}</span>
          <span className="stat-value">
            {online}
            <span className="stat-dim">/{agents.length}</span>
          </span>
        </div>
        <div className="stat">
          <span className="micro">{t('agents.stat.handled')}</span>
          <span className="stat-value">{formatCount(handled)}</span>
        </div>
        <div className="stat">
          <span className="micro">{t('agents.stat.latency')}</span>
          <span className="stat-value">{t('agents.stat.latencyValue')}</span>
        </div>
      </div>

      <div className="agent-grid">
        {agents.map((agent) => (
          <article
            key={agent.id}
            className={`card agent-card ${agent.enabled ? '' : 'is-paused'}`}
          >
            <header className="agent-card-head">
              <div className="agent-number-block">
                <span className="agent-num">{agent.number}</span>
                <span className="agent-num-label">EXT</span>
              </div>
              <Switch
                checked={agent.enabled}
                onChange={(next) => onToggle(agent.id, next)}
                label={`${t(agent.nameKey)} — ${
                  agent.enabled ? t('agents.enabled') : t('agents.paused')
                }`}
              />
            </header>

            <div className="agent-card-title">
              <span className="agent-avatar" aria-hidden>
                <BotIcon size={16} />
              </span>
              <div>
                <h3>{t(agent.nameKey)}</h3>
                <p className="agent-card-role">{t(agent.roleKey)}</p>
              </div>
            </div>

            <div className="agent-lang-row">
              <span className="micro">{t('agents.languages')}</span>
              <span className="agent-langs">
                {agent.languages.map((locale) => (
                  <span key={locale} className="lang-chip">
                    {LANGUAGE_LABEL[locale]}
                  </span>
                ))}
              </span>
            </div>

            <div className="agent-provider-row">
              <span className="micro">{t('agents.provider')}</span>
              <span className="agent-provider">
                {agent.provider ? t(`host.provider.${agent.provider}`) : '—'}
                <span className="agent-model-sep" aria-hidden>·</span>
                <code className="agent-model">{agent.model ?? 'auto'}</code>
              </span>
            </div>

            <footer className="agent-card-foot">
              <span className="agent-handled">{t('agents.handled', { n: formatCount(agent.handled) })}</span>
              <span className="tag-soft">{t(agent.skillsKey)}</span>
            </footer>
          </article>
        ))}
      </div>
    </div>
  );
}
