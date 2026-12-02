import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import type { TransferResult } from '../lib/cti';
import { formatDuration } from '../lib/format';
import type { AiAgent, Call, CallPhase, ConnectionState, Device } from '../lib/types';
import {
  CloseIcon,
  PhoneIcon,
  PhoneOffIcon,
  SparkleIcon,
  ChevronDownIcon,
} from './Icons';
import { Button } from './ui';

const WAVE_BARS = [
  18, 34, 52, 28, 66, 42, 80, 58, 36, 72, 48, 88, 62, 40, 74, 54, 30, 68, 46, 84, 60, 38, 70,
  50, 82, 56, 32, 64, 44, 78, 52, 26,
];

interface CallCardProps {
  call: Call | null;
  connection: ConnectionState;
  agents: AiAgent[];
  devices: Device[];
  canSimulate: boolean;
  onSimulate: () => void;
  onAnswer: () => void;
  onTransfer: (number: string) => TransferResult;
  onHangup: () => void;
  onDigit: (digit: string) => void;
}

export function CallCard({
  call,
  connection,
  agents,
  devices,
  canSimulate,
  onSimulate,
  onAnswer,
  onTransfer,
  onHangup,
  onDigit,
}: CallCardProps) {
  const { t } = useI18n();
  const phase: CallPhase = call?.phase ?? 'idle';
  const device = call ? devices.find((d) => d.id === call.deviceId) : undefined;
  const agent = call?.agentId ? agents.find((a) => a.id === call.agentId) : undefined;
  const [dialOpen, setDialOpen] = useState(false);

  useEffect(() => {
    if (phase !== 'ringing' && phase !== 'active') setDialOpen(false);
  }, [phase]);

  const transferable = phase === 'ringing' || phase === 'active';

  return (
    <section className={`card call-card call-card--${phase}`} aria-label={t('console.title')}>
      <header className="call-head">
        <span className={`status-pill status-pill--${phase}`}>
          {phase === 'ai' ? (
            <SparkleIcon size={13} />
          ) : phase === 'transferring' ? (
            <span className="spinner" aria-hidden />
          ) : (
            <span className="status-dot" aria-hidden />
          )}
          {t(`call.${phase}`)}
        </span>
        {device ? (
          <span className="device-chip">
            <span className="device-chip-model">Cisco {device.model}</span>
            <span className="device-chip-sep" aria-hidden />
            <span className="device-chip-proto">{device.protocol}</span>
            <span className="device-chip-sep" aria-hidden />
            <span className="device-chip-ext">{device.extension}</span>
          </span>
        ) : null}
      </header>

      {phase === 'idle' || phase === 'ended' ? (
        <div className="call-empty">
          <span className="call-empty-mark" aria-hidden>
            <PhoneIcon size={22} />
          </span>
          <p className="call-empty-text">
            {phase === 'ended'
              ? t('call.toastEnded')
              : canSimulate
                ? t('call.idleHint')
                : t('call.idleHintSip')}
          </p>
          {phase === 'idle' && canSimulate ? (
            <Button
              variant="secondary"
              size="sm"
              icon={<PhoneIcon size={14} />}
              onClick={onSimulate}
              disabled={connection !== 'connected'}
            >
              {t('console.simulate')}
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="call-hero">
            <div className="caller-block">
              <span className="caller-number">{call?.caller}</span>
              <span className="caller-meta">
                {call ? t(call.callerLabelKey) : ''}
                {device ? ` · ${t('call.inbound', { ext: device.extension })}` : ''}
              </span>
            </div>
            {call?.answeredAt ? (
              <div className="timer-block">
                <span className="micro">{t('call.duration')}</span>
                <Elapsed from={call.answeredAt} />
              </div>
            ) : null}
          </div>

          {phase !== 'ai' ? (
            <div className={`wave wave--${phase}`} aria-hidden>
              {WAVE_BARS.map((height, index) => (
                <span
                  key={index}
                  style={{ height: `${height}%`, animationDelay: `${(index % 10) * 65}ms` }}
                />
              ))}
            </div>
          ) : null}

          {phase === 'transferring' ? (
            <p className="call-note">
              {agent
                ? t('call.transferringTo', { name: t(agent.nameKey) })
                : t('call.transferring')}
            </p>
          ) : null}

          {phase === 'ai' && agent ? (
            <div className="ai-handler">
              <span className="ai-handler-icon" aria-hidden>
                <SparkleIcon size={14} />
              </span>
              <span>{t('call.aiHandled', { name: t(agent.nameKey), num: agent.number })}</span>
            </div>
          ) : null}

          {phase === 'ai' && call ? (
            <div className="ai-model-row">
              <span className="micro">{t('call.modelLabel')}</span>
              <span className={`model-chip ${call.customModel ? 'is-custom' : ''}`}>
                {call.model ?? agent?.model ?? 'auto'}
                {call.customModel ? (
                  <span className="model-chip-tag">{t('call.customTag')}</span>
                ) : null}
              </span>
              <span className="micro ai-model-hint">{t('call.dtmfHint')}</span>
            </div>
          ) : null}

          {phase === 'ai' && call && call.transcript.length > 0 ? (
            <div className="transcript" aria-live="polite">
              <div className="transcript-head">
                <span className="micro">
                  {call.transcriptDone ? t('call.transcriptHistory') : t('call.transcript')}
                </span>
                {call.transcriptDone ? null : (
                  <span className="live-tag">
                    <span className="live-dot" aria-hidden />
                    {t('call.listening')}
                  </span>
                )}
              </div>
              <ol className="transcript-list">
                {call.transcript.map((line) => (
                  <li key={line.id} className={`bubble bubble--${line.speaker}`}>
                    <span className="bubble-who">
                      {line.speaker === 'ai' ? 'AI' : t(call.callerLabelKey)}
                    </span>
                    <span className="bubble-text">{line.text ?? t(line.key, line.params ?? {})}</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}

          {phase === 'ai' ? (
            <div className="dtmf-pad" role="group" aria-label={t('call.dtmf')}>
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  className={`dtmf-key ${digit === '1' ? 'is-primary' : ''}`}
                  onClick={() => onDigit(digit)}
                >
                  {digit}
                </button>
              ))}
            </div>
          ) : null}

          <footer className="call-actions">
            {phase === 'ringing' ? (
              <Button variant="primary" icon={<PhoneIcon size={15} />} onClick={onAnswer}>
                {t('call.answer')}
              </Button>
            ) : null}

            {transferable ? (
              <div className="transfer-wrap">
                {dialOpen ? (
                  <TransferPopover
                    agents={agents}
                    onClose={() => setDialOpen(false)}
                    onTransfer={onTransfer}
                  />
                ) : null}
                <Button
                  variant="accent"
                  icon={<SparkleIcon size={15} />}
                  trailing={<ChevronDownIcon size={14} />}
                  aria-expanded={dialOpen}
                  onClick={() => setDialOpen((open) => !open)}
                >
                  {t('call.transfer')}
                </Button>
              </div>
            ) : null}

            <Button
              variant="danger"
              icon={<PhoneOffIcon size={15} />}
              onClick={() => {
                setDialOpen(false);
                onHangup();
              }}
            >
              {t('call.hangup')}
            </Button>
          </footer>
        </>
      )}
    </section>
  );
}

function Elapsed({ from }: { from: number }) {
  const [, tick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => tick((value) => value + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  return <span className="timer-value">{formatDuration(Date.now() - from)}</span>;
}

interface TransferPopoverProps {
  agents: AiAgent[];
  onClose: () => void;
  onTransfer: (number: string) => TransferResult;
}

function TransferPopover({ agents, onClose, onTransfer }: TransferPopoverProps) {
  const { t } = useI18n();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const messageFor = (reason: NonNullable<TransferResult['reason']>, number: string) => {
    if (reason === 'unbound') return t('call.toastUnbound', { num: number || '—' });
    if (reason === 'no-call') return t('call.toastNoCall');
    if (reason === 'offline') return t('call.toastOffline');
    const target = agents.find((a) => a.number === number);
    return t('call.toastDisabled', {
      name: target ? t(target.nameKey) : number,
    });
  };

  const attempt = (number: string) => {
    const result = onTransfer(number);
    if (result.ok) {
      onClose();
      return;
    }
    setError(messageFor(result.reason ?? 'unbound', number));
  };

  const submit = () => {
    if (!value) {
      setError(t('call.toastUnbound', { num: '—' }));
      return;
    }
    attempt(value);
  };

  return createPortal(
    <div
      className="modal-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('call.dialTitle')}
      >
        <div className="popover-head">
          <div>
            <div className="popover-title">{t('call.dialTitle')}</div>
            <div className="popover-hint">{t('call.dialHint')}</div>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('common.close')}
            onClick={onClose}
          >
            <CloseIcon size={14} />
          </button>
        </div>

        <form
          className={`dial-row ${error ? 'has-error' : ''}`}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <span className="dial-prefix" aria-hidden>
            #
          </span>
          <input
            className="dial-input"
            autoFocus
            inputMode="numeric"
            maxLength={6}
            placeholder={t('call.dialPlaceholder')}
            value={value}
            aria-label={t('call.dialTitle')}
            onChange={(event) => {
              setValue(event.target.value.replace(/\D/g, ''));
              setError('');
            }}
          />
          <Button type="submit" size="sm" variant="primary">
            {t('call.dialGo')}
          </Button>
        </form>

        {error ? (
          <p className="dial-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="dial-agents">
          {agents.map((agent) => (
            <button
              key={agent.id}
              type="button"
              className={`dial-agent ${agent.enabled ? '' : 'is-paused'}`}
              onClick={() => attempt(agent.number)}
            >
              <span className="num-chip">{agent.number}</span>
              <span className="dial-agent-main">
                <span className="dial-agent-name">{t(agent.nameKey)}</span>
                <span className="dial-agent-role">{t(agent.roleKey)}</span>
              </span>
              <span
                className={`agent-dot ${agent.enabled ? 'is-on' : ''}`}
                title={agent.enabled ? t('agents.enabled') : t('agents.paused')}
              />
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
