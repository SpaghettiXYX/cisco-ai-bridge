import { LANGUAGE_LABEL } from '../lib/data';
import type { AiAgent } from '../lib/types';
import { useI18n } from '../i18n';
import { ArrowRightIcon } from './Icons';

interface AgentListProps {
  agents: AiAgent[];
  canTransfer: boolean;
  activeAgentId?: string;
  onTransfer: (number: string) => void;
}

export function AgentList({ agents, canTransfer, activeAgentId, onTransfer }: AgentListProps) {
  const { t } = useI18n();

  return (
    <section className="card agent-list-card">
      <header className="card-head">
        <div>
          <h2>{t('agents.title')}</h2>
          <p className="card-sub">
            {canTransfer ? t('call.agentsHint') : t('agents.routeNote')}
          </p>
        </div>
        <span className="count-badge">
          {agents.filter((agent) => agent.enabled).length}/{agents.length}
        </span>
      </header>

      <div className="agent-rows">
        {agents.map((agent) => {
          const active = agent.id === activeAgentId;
          return (
            <button
              key={agent.id}
              type="button"
              className={`agent-row ${active ? 'is-active' : ''} ${agent.enabled ? '' : 'is-paused'}`}
              aria-disabled={!canTransfer}
              onClick={() => {
                if (canTransfer) onTransfer(agent.number);
              }}
            >
              <span className="num-chip">{agent.number}</span>
              <span className="agent-row-main">
                <span className="agent-row-name">
                  {t(agent.nameKey)}
                  {!agent.enabled ? (
                    <span className="tag-paused">{t('agents.paused')}</span>
                  ) : null}
                </span>
                <span className="agent-row-role">{t(agent.roleKey)}</span>
              </span>
              <span className="agent-langs" aria-hidden>
                {agent.languages.map((locale) => (
                  <span key={locale} className="lang-chip">
                    {LANGUAGE_LABEL[locale]}
                  </span>
                ))}
              </span>
              {canTransfer ? <ArrowRightIcon size={15} className="row-arrow" /> : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
