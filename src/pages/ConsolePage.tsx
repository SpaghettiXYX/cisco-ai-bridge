import { AgentList } from '../components/AgentList';
import { CallCard } from '../components/CallCard';
import { DeviceStrip } from '../components/DeviceStrip';
import { LogPanel } from '../components/LogPanel';
import { PhoneIcon } from '../components/Icons';
import { Button } from '../components/ui';
import { useI18n } from '../i18n';
import type { TransferResult } from '../lib/cti';
import type { AiAgent, GatewayMode, Snapshot } from '../lib/types';

interface ConsolePageProps {
  snapshot: Snapshot;
  agents: AiAgent[];
  mode: GatewayMode;
  canSimulate: boolean;
  onSimulate: () => void;
  onAnswer: () => void;
  onTransfer: (number: string) => TransferResult;
  onHangup: () => void;
  onDigit: (digit: string) => void;
  onClearLogs: () => void;
}

export function ConsolePage({
  snapshot,
  agents,
  mode,
  canSimulate,
  onSimulate,
  onAnswer,
  onTransfer,
  onHangup,
  onDigit,
  onClearLogs,
}: ConsolePageProps) {
  const { t } = useI18n();
  const { call, connection, devices, logs } = snapshot;
  const canTransfer = connection === 'connected' && (call?.phase === 'ringing' || call?.phase === 'active');
  const callBusy = Boolean(call && call.phase !== 'ended');

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('console.title')}</h1>
          <p className="page-sub">{t('console.subtitle')}</p>
        </div>
        <div className="head-actions">
          <span className="mode-chip">
            <span className="mode-chip-dot" aria-hidden />
            {t(`mode.${mode}`)}
          </span>
          {canSimulate ? (
            <Button
              variant="primary"
              icon={<PhoneIcon size={15} />}
              disabled={callBusy || connection !== 'connected'}
              onClick={onSimulate}
            >
              {t('console.simulate')}
            </Button>
          ) : null}
        </div>
      </div>

      {mode !== 'simulator' ? (
        <div className="notice notice--inline">
          <span className="notice-dot" aria-hidden />
          <p>{t('console.sipModeNote')}</p>
        </div>
      ) : null}

      <div className="console-grid">
        <div className="console-col">
          <CallCard
            call={call}
            connection={connection}
            agents={agents}
            devices={devices}
            canSimulate={canSimulate}
            onSimulate={onSimulate}
            onAnswer={onAnswer}
            onTransfer={onTransfer}
            onHangup={onHangup}
            onDigit={onDigit}
          />
          <DeviceStrip devices={devices} />
        </div>

        <div className="console-col">
          <AgentList
            agents={agents}
            canTransfer={canTransfer}
            activeAgentId={call?.phase === 'ai' ? call.agentId : undefined}
            onTransfer={onTransfer}
          />
          <LogPanel logs={logs} onClear={onClearLogs} />
        </div>
      </div>
    </div>
  );
}
