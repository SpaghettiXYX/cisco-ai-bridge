import { useEffect, useState } from 'react';
import { Button, Field, Switch } from '../components/ui';
import { useI18n } from '../i18n';
import { desktop } from '../lib/desktop';
import { formatClock } from '../lib/format';
import { MODEL_OPTIONS } from '../lib/data';
import type {
  AiSoftwareId,
  HostFeatureId,
  HostNoticeType,
  HostNotificationMode,
  HostSnapshot,
} from '../lib/types';

interface HostControlPageProps {
  host: HostSnapshot | null;
  onChange: (snapshot: HostSnapshot) => void;
}

const PROVIDERS: AiSoftwareId[] = ['trae', 'claude', 'codex', 'gemini'];
const FEATURES: HostFeatureId[] = ['notifications', 'aiDirectory'];
const NOTICE_TYPES: HostNoticeType[] = ['info', 'warning', 'approval', 'question'];
const NOTIFICATION_MODES: HostNotificationMode[] = ['desk', 'away'];

export function HostControlPage({ host, onChange }: HostControlPageProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [copiedProvider, setCopiedProvider] = useState<AiSoftwareId | null>(null);
  const [modelDraft, setModelDraft] = useState('auto');
  const [noticeType, setNoticeType] = useState<HostNoticeType>('info');
  const [noticeOptions, setNoticeOptions] = useState('');

  const run = async (operation: () => Promise<HostSnapshot>) => {
    setBusy(true);
    setError('');
    try {
      onChange(await operation());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'host-error');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    setModelDraft(host?.settings.model ?? 'auto');
  }, [host?.settings.model]);

  const applyModel = () => void run(() => desktop.hostSetModel(modelDraft));
  const answerNotice = (id: string, option: string) =>
    void run(() => desktop.hostAnswerNotification(id, option));
  const ackNotice = (id: string) =>
    void run(() => desktop.hostAcknowledgeNotification(id));
  const setMode = (mode: HostNotificationMode) =>
    void run(() => desktop.hostSetNotificationMode(mode));

  const configure = async (provider: AiSoftwareId) => {
    setBusy(true);
    setError('');
    try {
      const result = await desktop.hostConfigureProvider(provider);
      onChange(result.snapshot);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'host-error');
    } finally {
      setBusy(false);
    }
  };

  const copyCommand = (provider: AiSoftwareId, command: string) => {
    void navigator.clipboard?.writeText(command).then(() => {
      setCopiedProvider(provider);
      window.setTimeout(() => setCopiedProvider((current) => (current === provider ? null : current)), 1600);
    });
  };

  const sendNotice = async () => {
    setBusy(true);
    setError('');
    try {
      const needsOptions = noticeType === 'approval' || noticeType === 'question';
      const options = needsOptions
        ? noticeOptions.split(/[\n,]/).map((part) => part.trim()).filter(Boolean).slice(0, 4)
        : undefined;
      await desktop.hostNotify({ title, body, type: noticeType, options });
      setTitle('');
      setBody('');
      setNoticeOptions('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'host-error');
    } finally {
      setBusy(false);
    }
  };

  if (!host) return <div className="page"><p className="page-sub">{t('host.loading')}</p></div>;

  const { runtime, settings } = host;
  const isWeb = runtime.kind === 'web';
  const needsOptions = noticeType === 'approval' || noticeType === 'question';
  const optionsCount = needsOptions
    ? noticeOptions.split(/[\n,]/).map((part) => part.trim()).filter(Boolean).length
    : 0;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('host.title')}</h1>
          <p className="page-sub">{t('host.subtitle')}</p>
        </div>
        <span className="route-note">{t('host.hardwarePending')}</span>
      </div>

      {error ? <div className="notice"><p>{t('host.actionError', { code: error })}</p></div> : null}

      <div className="host-top-grid">
        <section className="card settings-card">
          <header className="card-head">
            <div>
              <h2>{t('host.runtime')}</h2>
              <p className="card-sub">{isWeb ? t('host.webMode') : t('host.electronMode')}</p>
            </div>
            <span className={`host-state host-state--${runtime.apiState}`}>
              {t(`host.api.${runtime.apiState}`)}
            </span>
          </header>
          <div className="host-facts">
            <div><span className="micro">{t('host.address')}</span><code>{runtime.address ?? '—'}</code></div>
            <div><span className="micro">{t('host.hardware')}</span><span>{t('host.hardwarePending')}</span></div>
            <div><span className="micro">Trae MCP</span><span>{runtime.lastMcpRequestAt ? t('host.lastRequest', { time: formatClock(runtime.lastMcpRequestAt) }) : t('host.waitingRequest')}</span></div>
          </div>
          <div className="host-card-action">
            <Button
              variant={settings.enabled ? 'secondary' : 'primary'}
              disabled={busy}
              onClick={() => void run(() => desktop.hostSetEnabled(!settings.enabled))}
            >
              {settings.enabled ? t('host.disableApi') : t('host.enableApi')}
            </Button>
          </div>
        </section>

        <section className="card settings-card">
          <header className="card-head">
            <div>
              <h2>{t('host.features')}</h2>
              <p className="card-sub">{t('host.featuresSub')}</p>
            </div>
          </header>
          <div className="host-feature-list">
            {FEATURES.map((feature) => (
              <div className="host-feature" key={feature}>
                <div>
                  <strong>{t(`host.feature.${feature}`)}</strong>
                  <p>{t(`host.feature.${feature}Desc`)}</p>
                </div>
                <Switch
                  checked={settings.features[feature]}
                  onChange={(enabled) => void run(() => desktop.hostSetFeature(feature, enabled))}
                  label={t(`host.feature.${feature}`)}
                />
              </div>
            ))}
          </div>
          <div className="host-mode-row">
            <span className="micro">{t('host.notificationMode')}</span>
            <div className="host-mode-segment">
              {NOTIFICATION_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={settings.notificationMode === mode ? 'is-active' : ''}
                  disabled={busy}
                  onClick={() => setMode(mode)}
                >
                  {t(`host.notificationMode.${mode}`)}
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      <section className="card settings-card host-section">
        <header className="card-head">
          <div>
            <h2>{t('host.model')}</h2>
            <p className="card-sub">{t('host.modelSub')}</p>
          </div>
          <span className="micro">{t('host.modelCurrent', { model: host.settings.model })}</span>
        </header>
        <div className="host-model-row">
          <input
            className="input"
            list="relay-model-options"
            value={modelDraft}
            onChange={(event) => setModelDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') applyModel();
            }}
            disabled={busy}
          />
          <datalist id="relay-model-options">
            {MODEL_OPTIONS.map((model) => (
              <option key={model} value={model} />
            ))}
          </datalist>
          <Button size="sm" variant="primary" disabled={busy} onClick={applyModel}>
            {t('host.modelApply')}
          </Button>
        </div>
        <p className="host-model-hint">{t('host.modelHint')}</p>
      </section>

      <section className="card settings-card host-section host-continuity">
        <header className="card-head">
          <div>
            <h2>{t('host.continuity.title')}</h2>
            <p className="card-sub">{t('host.continuity.sub')}</p>
          </div>
          <span className="host-continuity-status">{t('host.continuity.status')}</span>
        </header>
        <span className="micro">{t('host.continuity.limitTitle')}</span>
        <ol className="host-continuity-limits">
          <li>{t('host.continuity.limit1')}</li>
          <li>{t('host.continuity.limit2')}</li>
          <li>{t('host.continuity.limit3')}</li>
        </ol>
      </section>

      <section className="card settings-card host-section">
        <header className="card-head">
          <div>
            <h2>{t('host.providers')}</h2>
            <p className="card-sub">{t('host.providersSub')}</p>
          </div>
          <span className="micro">MCP</span>
        </header>
        <div className="provider-grid">
          {PROVIDERS.map((provider) => {
            const sw = host.runtime.software?.[provider];
            const configurable = provider !== 'claude';
            const configured = configurable && (provider === 'trae' ? sw?.configured !== false : Boolean(sw?.configured));
            const installed = provider === 'trae' || Boolean(sw?.installed);
            const selected = configured && settings.provider === provider;
            const installCommand = sw?.installCommand ?? '';

            let badgeKey: 'host.software.configured' | 'host.software.installedNotConfigured' | 'host.software.notInstalled' | 'host.software.webUnavailable' | 'host.reserved';
            if (!configurable) badgeKey = 'host.reserved';
            else if (configured) badgeKey = 'host.software.configured';
            else if (isWeb) badgeKey = 'host.software.webUnavailable';
            else if (installed) badgeKey = 'host.software.installedNotConfigured';
            else badgeKey = 'host.software.notInstalled';

            return (
              <article key={provider} className={`provider-card ${selected ? 'is-selected' : ''}`}>
                <div className="provider-head">
                  <h3>{t(`host.provider.${provider}`)}</h3>
                  <span className={`provider-badge ${configured ? 'is-configured' : ''}`}>
                    {t(badgeKey)}
                  </span>
                </div>
                <p>{t(`host.provider.${provider}Desc`)}</p>

                {configured ? (
                  <Button
                    size="sm"
                    variant={selected ? 'ghost' : 'secondary'}
                    disabled={busy}
                    onClick={() => void run(() => desktop.hostSelectProvider(selected ? 'none' : provider))}
                  >
                    {selected ? t('host.clearProvider') : t('host.useProvider')}
                  </Button>
                ) : null}

                {!configured && configurable && !isWeb && installed ? (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy}
                    onClick={() => void configure(provider)}
                  >
                    {t('host.configure')}
                  </Button>
                ) : null}

                {!configured && configurable && !isWeb && !installed ? (
                  <div className="provider-install">
                    <span className="micro">{t('host.installCommand')}</span>
                    <div className="provider-install-row">
                      <code>{installCommand}</code>
                      <Button size="sm" variant="ghost" onClick={() => copyCommand(provider, installCommand)}>
                        {copiedProvider === provider ? t('host.copied') : t('host.copy')}
                      </Button>
                    </div>
                    <span className="provider-install-hint">{t('host.installFirst')}</span>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </section>

      <section className="card settings-card host-section">
        <header className="card-head">
          <div>
            <h2>{t('host.noticeTest')}</h2>
            <p className="card-sub">{t('host.noticeTestSub')}</p>
          </div>
        </header>
        <div className="host-notice-form">
          <Field label={t('host.noticeType')}>
            <select
              className="input"
              value={noticeType}
              onChange={(event) => setNoticeType(event.target.value as HostNoticeType)}
            >
              {NOTICE_TYPES.map((type) => (
                <option key={type} value={type}>{t(`host.noticeType.${type}`)}</option>
              ))}
            </select>
          </Field>
          <Field label={t('host.noticeTitle')}>
            <input className="input" maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} />
          </Field>
          <Field label={t('host.noticeBody')}>
            <textarea className="input host-notice-input" maxLength={2000} value={body} onChange={(event) => setBody(event.target.value)} />
          </Field>
          {needsOptions ? (
            <Field label={t('host.noticeOptions')}>
              <textarea
                className="input host-notice-input"
                value={noticeOptions}
                onChange={(event) => setNoticeOptions(event.target.value)}
                placeholder={t('host.noticeOptionsHint')}
              />
            </Field>
          ) : null}
          <Button
            variant="primary"
            disabled={
              busy ||
              !title.trim() ||
              !settings.features.notifications ||
              (needsOptions && optionsCount < 2)
            }
            onClick={() => void sendNotice()}
          >
            {t('host.sendNotice')}
          </Button>
        </div>

        <div className="host-notice-history">
          <span className="micro">{t('host.noticeHistory')}</span>
          {host.notices.length === 0 ? (
            <p className="host-empty">{t('host.noNotices')}</p>
          ) : (
            <ol className="host-notice-list">
              {host.notices.map((notice) => {
                const answerable = notice.type === 'approval' || notice.type === 'question';
                const ringing = Boolean(notice.ring) && !notice.acknowledged;
                return (
                  <li
                    key={notice.id}
                    className={`host-notice${ringing ? ' is-ringing' : ''}${notice.acknowledged ? ' is-acked' : ''}`}
                  >
                    <div className="host-notice-main">
                      <div className="host-notice-head">
                        <strong>{notice.title}</strong>
                        <span className={`notice-badge notice-badge--${notice.type}`}>
                          {t(`host.noticeType.${notice.type}`)}
                        </span>
                        {notice.model ? (
                          <span className="notice-badge notice-badge--model">{notice.model}</span>
                        ) : null}
                        {ringing ? (
                          <span className="notice-badge notice-badge--ring">{t('host.noticeRing')}</span>
                        ) : null}
                      </div>
                      {notice.body ? <p>{notice.body}</p> : null}
                      <span className="host-notice-meta">
                        {notice.source === 'mcp' ? 'Trae MCP' : 'UI'} · {formatClock(notice.createdAt)}
                      </span>
                      {answerable && notice.acknowledged && notice.answer ? (
                        <span className="notice-answered">
                          {t('host.noticeAnswered', { answer: notice.answer })}
                        </span>
                      ) : null}
                      {answerable && !notice.acknowledged ? (
                        <div className="notice-actions">
                          {(notice.options ?? []).map((option) => (
                            <button
                              key={option}
                              type="button"
                              className="notice-action"
                              disabled={busy}
                              onClick={() => answerNotice(notice.id, option)}
                            >
                              {option}
                            </button>
                          ))}
                        </div>
                      ) : null}
                      {notice.type === 'warning' && !notice.acknowledged ? (
                        <div className="notice-actions">
                          <button
                            type="button"
                            className="notice-action notice-action--primary"
                            disabled={busy}
                            onClick={() => ackNotice(notice.id)}
                          >
                            {t('host.noticeAcknowledge')}
                          </button>
                        </div>
                      ) : null}
                    </div>
                    <span className={`notice-delivery notice-delivery--${notice.delivery}`}>
                      {t(`host.delivery.${notice.delivery}`)}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </section>
    </div>
  );
}
