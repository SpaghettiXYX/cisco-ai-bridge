import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { Toasts, type ToastItem, type ToastTone } from './components/Toasts';
import { I18nContext, createT } from './i18n';
import { AGENTS, DEFAULT_SETTINGS, DEVICES } from './lib/data';
import { SimulatedChannel, type CtiChannel, type TransferResult } from './lib/cti';
import { FreeSwitchChannel } from './lib/freeswitch';
import { desktop } from './lib/desktop';
import type {
  AiAgent,
  GatewayMode,
  HostSnapshot,
  Locale,
  Page,
  Settings,
  Snapshot,
} from './lib/types';
import { HostControlPage } from './pages/HostControlPage';
import { AgentsPage } from './pages/AgentsPage';
import { ConsolePage } from './pages/ConsolePage';
import { PhoneScreenPage } from './pages/PhoneScreenPage';
import { SettingsPage } from './pages/SettingsPage';
import { TutorialPage } from './pages/TutorialPage';

type Draft = Omit<Settings, 'locale' | 'host'>;

const EMPTY_SNAPSHOT: Snapshot = {
  connection: 'disconnected',
  call: null,
  logs: [],
  devices: DEVICES,
};

export default function App() {
  const [locale, setLocale] = useState<Locale>(DEFAULT_SETTINGS.locale);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [page, setPage] = useState<Page>('console');
  const [agents, setAgents] = useState<AiAgent[]>(() => AGENTS.map((agent) => ({ ...agent })));
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [snapshot, setSnapshot] = useState<Snapshot>(EMPTY_SNAPSHOT);
  const [hostSnapshot, setHostSnapshot] = useState<HostSnapshot | null>(null);

  const agentsRef = useRef(agents);
  const settingsRef = useRef(settings);
  const channelRef = useRef<CtiChannel | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const toastSeq = useRef(0);

  const t = useMemo(() => createT(locale), [locale]);
  const i18n = useMemo(() => ({ locale, t }), [locale, t]);

  useEffect(() => {
    agentsRef.current = agents;
  }, [agents]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const applyHostSnapshot = useCallback((next: HostSnapshot) => {
    setHostSnapshot(next);
    settingsRef.current = { ...settingsRef.current, host: next.settings };
    setSettings((current) => ({ ...current, host: next.settings }));
  }, []);

  const detach = useCallback(() => {
    if (unsubscribeRef.current) {
      unsubscribeRef.current();
      unsubscribeRef.current = null;
    }
    if (channelRef.current) {
      channelRef.current.disconnect();
      channelRef.current = null;
    }
  }, []);

  const attach = useCallback(
    (mode: GatewayMode) => {
      detach();
      const channel =
        mode === 'sip'
          ? new FreeSwitchChannel(
              () => agentsRef.current,
              () => settingsRef.current,
            )
          : new SimulatedChannel(
              () => agentsRef.current,
              () => settingsRef.current.host.model,
            );
      channelRef.current = channel;
      unsubscribeRef.current = channel.subscribe(setSnapshot);
      setSnapshot(channel.snapshot());
      channel.connect();
    },
    [detach],
  );

  const toast = useCallback((tone: ToastTone, message: string) => {
    const id = ++toastSeq.current;
    setToasts((list) => [...list, { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((list) => list.filter((item) => item.id !== id));
    }, 3800);
  }, []);

  useEffect(() => {
    let alive = true;
    desktop.loadSettings().then((loaded) => {
      if (!alive) return;
      settingsRef.current = loaded;
      setSettings(loaded);
      setLocale(loaded.locale);
      attach(loaded.mode);
    });
    return () => {
      alive = false;
      detach();
    };
  }, [attach, detach]);

  useEffect(() => {
    let alive = true;
    const unsubscribe = desktop.onHostChanged((next) => {
      if (alive) applyHostSnapshot(next);
    });
    void desktop.hostGetState().then((next) => {
      if (alive) applyHostSnapshot(next);
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [applyHostSnapshot]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    desktop.appInfo().then((info) => {
      document.documentElement.dataset.platform = info.platform;
    });
  }, []);

  const handleSimulate = useCallback(() => {
    if (!channelRef.current?.simulateIncoming()) {
      toast('warn', t('call.toastOffline'));
    }
  }, [t, toast]);

  const handleAnswer = useCallback(() => {
    const channel = channelRef.current;
    if (!channel) return;
    const snap = channel.snapshot();
    const device = snap.call
      ? snap.devices.find((item) => item.id === snap.call?.deviceId)
      : undefined;
    channel.answer();
    if (device) toast('success', t('call.toastAnswered', { ext: device.extension }));
  }, [t, toast]);

  const handleTransfer = useCallback(
    (number: string): TransferResult => {
      const channel = channelRef.current;
      if (!channel) return { ok: false, reason: 'offline' };
      const result = channel.transferTo(number);
      if (result.ok) {
        const agent = agentsRef.current.find((item) => item.number === number);
        if (agent) {
          toast(
            'success',
            t('call.toastTransferred', { name: t(agent.nameKey), num: agent.number }),
          );
        }
        return result;
      }
      switch (result.reason) {
        case 'unbound':
          toast('warn', t('call.toastUnbound', { num: number }));
          break;
        case 'disabled': {
          const agent = agentsRef.current.find((item) => item.number === number);
          toast('warn', t('call.toastDisabled', { name: agent ? t(agent.nameKey) : number }));
          break;
        }
        case 'offline':
          toast('warn', t('call.toastOffline'));
          break;
        default:
          toast('warn', t('call.toastNoCall'));
      }
      return result;
    },
    [t, toast],
  );

  const handleHangup = useCallback(() => {
    channelRef.current?.endCall();
    toast('info', t('call.toastEnded'));
  }, [t, toast]);

  const handleDigit = useCallback((digit: string) => {
    channelRef.current?.pressDigit(digit);
  }, []);

  const handleClearLogs = useCallback(() => {
    channelRef.current?.clearLogs();
  }, []);

  const handleToggleAgent = useCallback((id: string, enabled: boolean) => {
    setAgents((list) =>
      list.map((agent) => (agent.id === id ? { ...agent, enabled } : agent)),
    );
  }, []);

  const handleLocaleChange = useCallback(
    (next: Locale) => {
      const merged = { ...settingsRef.current, locale: next };
      settingsRef.current = merged;
      setLocale(next);
      setSettings(merged);
      void desktop.saveSettings(merged);
    },
    [],
  );

  const handleSaveSettings = useCallback(
    async (draft: Draft) => {
      const previous = settingsRef.current;
      const saved = await desktop.saveSettings({
        ...draft,
        locale,
        host: settingsRef.current.host,
      });
      settingsRef.current = saved;
      setSettings(saved);

      if (saved.mode !== previous.mode) {
        attach(saved.mode);
      } else if (
        saved.mode === 'sip' &&
        (saved.esl.host !== previous.esl.host ||
          saved.esl.port !== previous.esl.port ||
          saved.esl.password !== previous.esl.password)
      ) {
        channelRef.current?.disconnect();
        channelRef.current?.connect();
      } else {
        channelRef.current?.note('success', 'SYS', 'log.settings.saved');
      }

      toast('success', t('settings.saved'));
    },
    [attach, locale, t, toast],
  );

  const handleResetSettings = useCallback(async () => {
    const previous = settingsRef.current;
    const saved = await desktop.saveSettings({
      ...DEFAULT_SETTINGS,
      locale,
      host: settingsRef.current.host,
    });
    settingsRef.current = saved;
    setSettings(saved);

    if (saved.mode !== previous.mode) {
      attach(saved.mode);
    } else {
      channelRef.current?.note('info', 'SYS', 'log.settings.reset');
    }

    toast('info', t('settings.resetDone'));
  }, [attach, locale, t, toast]);

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((item) => item.id !== id));
  }, []);

  return (
    <I18nContext.Provider value={i18n}>
      <div className="app">
        <Sidebar
          page={page}
          onNavigate={setPage}
          locale={locale}
          onLocaleChange={handleLocaleChange}
          connection={snapshot.connection}
          mode={settings.mode}
        />

        <main className="main">
          <div className="page-shell" key={page}>
            {page === 'console' ? (
              <ConsolePage
                snapshot={snapshot}
                agents={agents}
                mode={settings.mode}
                canSimulate={settings.mode === 'simulator'}
                onSimulate={handleSimulate}
                onAnswer={handleAnswer}
                onTransfer={handleTransfer}
                onHangup={handleHangup}
                onDigit={handleDigit}
                onClearLogs={handleClearLogs}
              />
            ) : null}

            {page === 'agents' ? (
              <AgentsPage agents={agents} onToggle={handleToggleAgent} />
            ) : null}

            {page === 'phone' ? (
              <PhoneScreenPage
                agents={agents}
                aiDirectory={settings.host.features.aiDirectory}
                notices={hostSnapshot?.notices ?? []}
              />
            ) : null}

            {page === 'tutorial' ? <TutorialPage /> : null}

            {page === 'host' ? (
              <HostControlPage host={hostSnapshot} onChange={applyHostSnapshot} />
            ) : null}

            {page === 'settings' ? (
              <SettingsPage
                settings={settings}
                locale={locale}
                onSave={handleSaveSettings}
                onReset={handleResetSettings}
                onLocaleChange={handleLocaleChange}
              />
            ) : null}
          </div>
        </main>

        <Toasts items={toasts} onDismiss={dismissToast} />
      </div>
    </I18nContext.Provider>
  );
}
