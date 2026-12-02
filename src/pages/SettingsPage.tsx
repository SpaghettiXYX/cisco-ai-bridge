import { useEffect, useState } from 'react';
import { AlertIcon } from '../components/Icons';
import { Button, Field, Segmented } from '../components/ui';
import { LOCALE_OPTIONS, useI18n } from '../i18n';
import type {
  FallbackAction,
  GatewayMode,
  Locale,
  Settings,
  SipTransport,
} from '../lib/types';

type Draft = Omit<Settings, 'locale' | 'host'>;

interface SettingsPageProps {
  settings: Settings;
  locale: Locale;
  onSave: (draft: Draft) => void;
  onReset: () => void;
  onLocaleChange: (locale: Locale) => void;
}

const MODES: { id: GatewayMode; titleKey: string; descKey: string }[] = [
  { id: 'simulator', titleKey: 'settings.mode.simulator', descKey: 'settings.mode.simulatorDesc' },
  { id: 'sip', titleKey: 'settings.mode.sip', descKey: 'settings.mode.sipDesc' },
];

const TRANSPORTS: SipTransport[] = ['UDP', 'TCP', 'TLS'];
const FALLBACKS: FallbackAction[] = ['handset', 'voicemail'];

function toDraft(settings: Settings): Draft {
  return {
    mode: settings.mode,
    sip: { ...settings.sip },
    routing: { ...settings.routing },
    esl: { ...settings.esl },
  };
}

export function SettingsPage({
  settings,
  locale,
  onSave,
  onReset,
  onLocaleChange,
}: SettingsPageProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<Draft>(() => toDraft(settings));
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    setDraft(toDraft(settings));
  }, [settings.mode, settings.sip, settings.routing, settings.esl]);

  const isSimulator = draft.mode === 'simulator';

  const patchSip = (key: keyof Draft['sip'], value: string | number) => {
    setDraft((prev) => ({ ...prev, sip: { ...prev.sip, [key]: value } }));
  };

  const patchEsl = (key: keyof Draft['esl'], value: string | number) => {
    setDraft((prev) => ({ ...prev, esl: { ...prev.esl, [key]: value } }));
  };

  const patchRouting = (key: keyof Draft['routing'], value: string | number) => {
    setDraft((prev) => ({ ...prev, routing: { ...prev.routing, [key]: value } }));
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('settings.title')}</h1>
          <p className="page-sub">{t('settings.subtitle')}</p>
        </div>
      </div>

      <div className="settings-grid">
        <div className="settings-main">
          <section className="card settings-card">
            <header className="card-head">
              <h2>{t('settings.connection')}</h2>
              <span className="micro">{t('settings.mode')}</span>
            </header>

            <div className="mode-grid mode-grid--two">
              {MODES.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  className={`mode-card ${draft.mode === mode.id ? 'is-active' : ''}`}
                  onClick={() => setDraft((prev) => ({ ...prev, mode: mode.id }))}
                >
                  <span className="mode-radio" aria-hidden />
                  <span className="mode-title">{t(mode.titleKey)}</span>
                  <span className="mode-desc">{t(mode.descKey)}</span>
                </button>
              ))}
            </div>

            <div className={`form-grid ${isSimulator ? 'is-muted' : ''}`}>
              <Field label={t('settings.registrar')} className="span-2">
                <input
                  className="input input--mono"
                  value={draft.sip.registrar}
                  disabled={isSimulator}
                  onChange={(event) => patchSip('registrar', event.target.value)}
                />
              </Field>
              <Field label={t('settings.port')}>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={65535}
                  value={draft.sip.port}
                  disabled={isSimulator}
                  onChange={(event) => patchSip('port', Number(event.target.value))}
                />
              </Field>
              <Field label={t('settings.transport')}>
                <select
                  className="input select"
                  value={draft.sip.transport}
                  disabled={isSimulator}
                  onChange={(event) => patchSip('transport', event.target.value)}
                >
                  {TRANSPORTS.map((transport) => (
                    <option key={transport} value={transport}>
                      {transport}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('settings.user')}>
                <input
                  className="input input--mono"
                  value={draft.sip.user}
                  disabled={isSimulator}
                  onChange={(event) => patchSip('user', event.target.value)}
                />
              </Field>
              <Field label={t('settings.secret')}>
                <input
                  className="input"
                  type="password"
                  placeholder={t('settings.secretPlaceholder')}
                  value={draft.sip.secret}
                  disabled={isSimulator}
                  onChange={(event) => patchSip('secret', event.target.value)}
                />
              </Field>
              <Field label={t('settings.did')} className="span-2">
                <input
                  className="input input--mono"
                  value={draft.sip.did}
                  disabled={isSimulator}
                  onChange={(event) => patchSip('did', event.target.value)}
                />
              </Field>
            </div>
          </section>

          <section className="card settings-card">
            <header className="card-head">
              <h2>{t('settings.esl')}</h2>
              <span className="micro">{t('settings.eslSub')}</span>
            </header>
            <div className={`form-grid ${isSimulator ? 'is-muted' : ''}`}>
              <Field label={t('settings.eslHost')} className="span-2">
                <input
                  className="input input--mono"
                  value={draft.esl.host}
                  disabled={isSimulator}
                  onChange={(event) => patchEsl('host', event.target.value)}
                />
              </Field>
              <Field label={t('settings.eslPort')}>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={65535}
                  value={draft.esl.port}
                  disabled={isSimulator}
                  onChange={(event) => patchEsl('port', Number(event.target.value))}
                />
              </Field>
              <Field label={t('settings.eslPassword')}>
                <input
                  className="input"
                  type="password"
                  placeholder={t('settings.secretPlaceholder')}
                  value={draft.esl.password}
                  disabled={isSimulator}
                  onChange={(event) => patchEsl('password', event.target.value)}
                />
              </Field>
            </div>
            <p className="field-hint">{t('settings.eslHint')}</p>
          </section>
        </div>

        <div className="settings-side">
          <section className="card settings-card">
            <header className="card-head">
              <h2>{t('settings.routing')}</h2>
            </header>
            <div className="form-grid">
              <Field label={t('settings.prefix')} hint={t('settings.prefixHint')}>
                <input
                  className="input input--mono"
                  value={draft.routing.prefix}
                  maxLength={4}
                  onChange={(event) =>
                    patchRouting('prefix', event.target.value.replace(/\D/g, ''))
                  }
                />
              </Field>
              <Field label={t('settings.timeout')}>
                <input
                  className="input"
                  type="number"
                  min={3}
                  max={60}
                  value={draft.routing.timeout}
                  onChange={(event) => patchRouting('timeout', Number(event.target.value))}
                />
              </Field>
              <Field label={t('settings.fallback')} className="span-2">
                <select
                  className="input select"
                  value={draft.routing.fallback}
                  onChange={(event) =>
                    patchRouting('fallback', event.target.value as FallbackAction)
                  }
                >
                  {FALLBACKS.map((fallback) => (
                    <option key={fallback} value={fallback}>
                      {t(`settings.fallback.${fallback}`)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </section>

          <section className="card settings-card">
            <header className="card-head">
              <h2>{t('settings.interface')}</h2>
            </header>
            <div className="settings-inline">
              <span className="field-label">{t('settings.language')}</span>
              <Segmented
                value={locale}
                options={LOCALE_OPTIONS.map((option) => ({
                  value: option.id,
                  label: `${option.label}`,
                  title: option.id,
                }))}
                onChange={onLocaleChange}
                ariaLabel={t('settings.language')}
              />
            </div>
          </section>

          <div className="notice">
            <AlertIcon size={16} />
            <p>{t('settings.demoNote')}</p>
          </div>
        </div>
      </div>

      <div className="settings-actions">
        <Button variant="ghost" onClick={onReset}>
          {t('settings.reset')}
        </Button>
        <Button
          variant="primary"
          onClick={() => {
            onSave(draft);
            setSavedFlash(true);
            window.setTimeout(() => setSavedFlash(false), 1400);
          }}
        >
          {savedFlash ? t('settings.saved') : t('settings.save')}
        </Button>
      </div>
    </div>
  );
}
