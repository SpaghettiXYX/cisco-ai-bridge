import { useEffect, useMemo, useState } from 'react';
import { Segmented } from '../components/ui';
import { useI18n } from '../i18n';
import { formatClock } from '../lib/format';
import { inputXml, menuXml, textXml } from '../lib/phoneXml';
import type { AiAgent, HostNotice, PhoneModel } from '../lib/types';

type View = 'menu' | 'service' | 'input' | 'missing' | 'paused' | 'notification';

interface RequestEntry {
  id: number;
  ts: number;
  url: string;
  object: string;
  status: number;
}

let requestSeq = 0;

interface Softkey {
  label: string;
  onClick: () => void;
  primary?: boolean;
}

interface PhoneScreenPageProps {
  agents: AiAgent[];
  aiDirectory: boolean;
  notices: HostNotice[];
}

export function PhoneScreenPage({ agents, aiDirectory, notices }: PhoneScreenPageProps) {
  const { t } = useI18n();
  const [model, setModel] = useState<PhoneModel>('7945');
  const [view, setView] = useState<View>('menu');
  const [menuIndex, setMenuIndex] = useState(0);
  const [agentId, setAgentId] = useState(agents[0]?.id ?? '');
  const [digits, setDigits] = useState('');
  const [turn, setTurn] = useState(0);
  const [lastNumber, setLastNumber] = useState('');
  const [clock, setClock] = useState(() => formatClock(Date.now()));
  const [requests, setRequests] = useState<RequestEntry[]>(() => [
    {
      id: ++requestSeq,
      ts: Date.now(),
      url: '/phone/menu.xml',
      object: 'CiscoIPPhoneMenu',
      status: 200,
    },
  ]);

  useEffect(() => {
    const id = window.setInterval(() => setClock(formatClock(Date.now())), 30000);
    return () => window.clearInterval(id);
  }, []);

  const activeAgent = agents.find((agent) => agent.id === agentId) ?? agents[0];
  const latestNotice = notices.find((notice) => notice.delivery === 'sent-to-simulator');
  const samples = [t('phone.sample1'), t('phone.sample2'), t('phone.sample3')];

  useEffect(() => {
    if (latestNotice) setView('notification');
  }, [latestNotice?.id]);

  const logRequest = (url: string, object: string) => {
    setRequests((list) =>
      [{ id: ++requestSeq, ts: Date.now(), url, object, status: 200 }, ...list].slice(0, 6),
    );
  };

  const openAgent = (agent: AiAgent) => {
    if (!aiDirectory) return;
    setAgentId(agent.id);
    setLastNumber(agent.number);
    const url = `/phone/ai/${agent.number}.xml`;
    if (!agent.enabled) {
      setView('paused');
      logRequest(url, 'CiscoIPPhoneText');
      return;
    }
    setView('service');
    setTurn(0);
    logRequest(url, 'CiscoIPPhoneText');
  };

  const openDial = () => {
    setView('input');
    setDigits('');
    logRequest('/phone/input.xml', 'CiscoIPPhoneInput');
  };

  const pressKey = (key: string) => {
    if (key === '*' || key === '#') return;
    if (view !== 'input') {
      setView('input');
      setDigits(key);
      logRequest('/phone/input.xml', 'CiscoIPPhoneInput');
      return;
    }
    setDigits((prev) => (prev + key).slice(0, 6));
  };

  const dial = () => {
    const number = digits;
    setLastNumber(number);
    const agent = agents.find((item) => item.number === number);
    if (!agent) {
      setView('missing');
      logRequest(`/phone/ai/${number || 'none'}.xml`, 'CiscoIPPhoneText');
      return;
    }
    openAgent(agent);
  };

  const backToMenu = () => {
    setView('menu');
    setMenuIndex(Math.max(0, agents.findIndex((agent) => agent.id === agentId)));
    logRequest('/phone/menu.xml', 'CiscoIPPhoneMenu');
  };

  const ask = () => {
    setTurn((value) => value + 1);
    logRequest(
      `/phone/ai/${activeAgent?.number ?? '—'}.xml?turn=${turn + 1}`,
      'CiscoIPPhoneText',
    );
  };

  const xmlUrl =
    view === 'notification'
      ? '/simulator/notification.xml'
      : view === 'menu'
      ? '/phone/menu.xml'
      : view === 'input'
        ? '/phone/input.xml'
        : view === 'paused'
          ? `/phone/ai/${lastNumber || '—'}.xml`
          : view === 'missing'
            ? `/phone/ai/${lastNumber || 'none'}.xml`
            : `/phone/ai/${activeAgent?.number ?? '—'}.xml${turn > 0 ? `?turn=${turn}` : ''}`;

  const xml = useMemo(() => {
    if (view === 'notification' && latestNotice) {
      return textXml(latestNotice.title, t('phone.noticePrompt'), latestNotice.body);
    }
    if (view === 'menu' && !aiDirectory) {
      return textXml(
        t('phone.directoryOffTitle'),
        t('phone.directoryOffPrompt'),
        t('phone.directoryOffBody'),
      );
    }
    if (view === 'menu') {
      return menuXml(
        t('phone.menuTitle'),
        t('phone.menuPrompt'),
        agents.map((agent) => ({
          name: `${agent.number} ${t(agent.nameKey)}${
            agent.enabled ? '' : ` · ${t('agents.paused')}`
          }`,
          url: `http://relay.local/phone/ai/${agent.number}.xml`,
        })),
      );
    }
    if (view === 'input') {
      return inputXml(
        t('phone.inputTitle'),
        t('phone.inputPrompt'),
        t('phone.inputLabel'),
        digits || '—',
      );
    }
    if (view === 'missing') {
      return textXml(
        t('phone.errorTitle'),
        t('phone.errorPrompt'),
        t('phone.errorBody', { num: lastNumber || '—' }),
      );
    }
    if (view === 'paused') {
      return textXml(
        t('phone.pausedTitle'),
        t('phone.pausedPrompt'),
        t('phone.pausedBody', { num: lastNumber || '—' }),
      );
    }
    const name = activeAgent ? t(activeAgent.nameKey) : 'AI';
    const body =
      turn === 0
        ? t('phone.serviceBody', { name })
        : samples[(turn - 1) % samples.length];
    return textXml(
      `${name} · ${activeAgent?.number ?? ''}`,
      t('phone.servicePrompt', { num: activeAgent?.number ?? '' }),
      body,
    );
  }, [view, agents, digits, lastNumber, turn, activeAgent, t, samples, aiDirectory, latestNotice]);

  const softkeys: Softkey[] =
    view === 'notification'
      ? [{ label: t('phone.softkey.back'), primary: true, onClick: backToMenu }]
      : view === 'menu' && !aiDirectory
        ? []
        : view === 'menu'
      ? [
          {
            label: t('phone.softkey.select'),
            primary: true,
            onClick: () => {
              const agent = agents[menuIndex];
              if (agent) openAgent(agent);
            },
          },
          {
            label: t('phone.softkey.next'),
            onClick: () =>
              setMenuIndex((index) => (index + 1) % Math.max(1, agents.length)),
          },
          { label: t('phone.softkey.dial'), onClick: openDial },
        ]
      : view === 'service'
        ? [
            { label: t('phone.softkey.ask'), primary: true, onClick: ask },
            { label: t('phone.softkey.back'), onClick: backToMenu },
          ]
        : view === 'input'
          ? [
              { label: t('phone.softkey.call'), primary: true, onClick: dial },
              { label: t('phone.softkey.clear'), onClick: () => setDigits('') },
              { label: t('phone.softkey.back'), onClick: backToMenu },
            ]
          : [{ label: t('phone.softkey.back'), primary: true, onClick: backToMenu }];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('phone.title')}</h1>
          <p className="page-sub">{t('phone.subtitle')}</p>
        </div>
        <div className="head-actions">
          <Segmented
            size="sm"
            value={model}
            options={[
              { value: '7942', label: '7942' },
              { value: '7945', label: '7945' },
              { value: '7962', label: '7962' },
              { value: '8851', label: '8851' },
              { value: '8811', label: '8811' },
            ]}
            onChange={setModel}
            ariaLabel={t('phone.device')}
          />
        </div>
      </div>

      <div className="phone-grid">
        <section className="card phone-card">
          <header className="card-head">
            <div>
              <h2>{t('phone.device')}</h2>
              <p className="card-sub">{t(`phone.model${model}`)}</p>
            </div>
            <span className="count-badge">XML</span>
          </header>

          <div className="phone-wrap">
            <div className={`phone phone--${model}`}>
              <div className="phone-top">
                <span
                  className={`phone-led ${view === 'service' ? 'is-live' : ''}`}
                  aria-hidden
                />
                <span className="phone-brand">CISCO</span>
                <span className="phone-model-label">{model}</span>
              </div>

              <div
                className={`phone-screen ${
                  model === '7945' || model === '8851' || model === '8811' ? 'is-color' : ''
                }`}
              >
                <div className="lcd-status">
                  <span>Relay · 4101</span>
                  <span>{clock}</span>
                </div>

                <div className="lcd-body">
                  {view === 'menu' && !aiDirectory ? (
                    <>
                      <div className="lcd-title"><span>{t('phone.directoryOffTitle')}</span></div>
                      <div className="lcd-prompt">{t('phone.directoryOffPrompt')}</div>
                      <div className="lcd-text">{t('phone.directoryOffBody')}</div>
                    </>
                  ) : null}

                  {view === 'menu' && aiDirectory ? (
                    <>
                      <div className="lcd-title">
                        <span>{t('phone.menuTitle')}</span>
                        <span className="lcd-count">{agents.length}</span>
                      </div>
                      <div className="lcd-prompt">{t('phone.menuPrompt')}</div>
                      <div className="lcd-rows">
                        {agents.map((agent, index) => (
                          <button
                            key={agent.id}
                            type="button"
                            className={`lcd-row ${index === menuIndex ? 'is-selected' : ''} ${
                              agent.enabled ? '' : 'is-paused'
                            }`}
                            onClick={() => {
                              setMenuIndex(index);
                              openAgent(agent);
                            }}
                          >
                            <span className="lcd-ext">{agent.number}</span>
                            <span className="lcd-name">{t(agent.nameKey)}</span>
                            <span className="lcd-tag lcd-tag--model">
                              {agent.provider ? t(`host.provider.${agent.provider}`) : 'auto'}
                              {agent.model && agent.model !== 'auto' ? ` · ${agent.model}` : ''}
                            </span>
                            {agent.enabled ? null : (
                              <span className="lcd-tag">{t('agents.paused')}</span>
                            )}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : null}

                  {view === 'notification' && latestNotice ? (
                    <>
                      <div className="lcd-title"><span>{latestNotice.title}</span></div>
                      <div className="lcd-prompt">{t('phone.noticePrompt')}</div>
                      <div className="lcd-text">{latestNotice.body}</div>
                    </>
                  ) : null}

                  {view === 'service' ? (
                    <>
                      <div className="lcd-title">
                        <span>{activeAgent ? t(activeAgent.nameKey) : 'AI'}</span>
                        <span className="lcd-ext">{activeAgent?.number}</span>
                      </div>
                      <div className="lcd-prompt">
                        {t('phone.servicePrompt', { num: activeAgent?.number ?? '' })}
                      </div>
                      <div className="lcd-text">
                        {turn === 0
                          ? t('phone.serviceBody', {
                              name: activeAgent ? t(activeAgent.nameKey) : 'AI',
                            })
                          : samples[(turn - 1) % samples.length]}
                      </div>
                    </>
                  ) : null}

                  {view === 'input' ? (
                    <>
                      <div className="lcd-title">
                        <span>{t('phone.inputTitle')}</span>
                      </div>
                      <div className="lcd-prompt">{t('phone.inputPrompt')}</div>
                      <div className="lcd-input">
                        <span className="lcd-input-label">{t('phone.inputLabel')}</span>
                        <span className="lcd-digits">{digits || '—'}</span>
                        <span className="lcd-cursor" aria-hidden />
                      </div>
                    </>
                  ) : null}

                  {view === 'missing' ? (
                    <>
                      <div className="lcd-title">
                        <span>{t('phone.errorTitle')}</span>
                      </div>
                      <div className="lcd-prompt">{t('phone.errorPrompt')}</div>
                      <div className="lcd-text">
                        {t('phone.errorBody', { num: lastNumber || '—' })}
                      </div>
                    </>
                  ) : null}

                  {view === 'paused' ? (
                    <>
                      <div className="lcd-title">
                        <span>{t('phone.pausedTitle')}</span>
                      </div>
                      <div className="lcd-prompt">{t('phone.pausedPrompt')}</div>
                      <div className="lcd-text">
                        {t('phone.pausedBody', { num: lastNumber || '—' })}
                      </div>
                    </>
                  ) : null}

                  <div className="lcd-foot">SIP 4101 · Relay Bridge</div>
                </div>

                <div className="lcd-softkeys">
                  {softkeys.map((softkey) => (
                    <button
                      key={softkey.label}
                      type="button"
                      className={`lcd-softkey ${softkey.primary ? 'is-primary' : ''}`}
                      onClick={softkey.onClick}
                    >
                      {softkey.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="phone-keypad">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((key) => (
                  <button
                    key={key}
                    type="button"
                    className="phone-key"
                    onClick={() => pressKey(key)}
                  >
                    {key}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <p className="phone-hint">{t('phone.hint')}</p>
        </section>

        <div className="phone-side">
          <section className="card xml-card">
            <header className="card-head">
              <div>
                <h2>{t('phone.xmlTitle')}</h2>
                <p className="card-sub">{t('phone.xmlHint')}</p>
              </div>
              <span className="xml-status">200 OK</span>
            </header>
            <div className="xml-url">
              <span className="xml-method">GET</span>
              <span className="xml-path">{xmlUrl}</span>
            </div>
            <pre className="xml-code">{highlightXml(xml)}</pre>
          </section>

          <section className="card requests-card">
            <header className="card-head">
              <h2>{t('phone.requests')}</h2>
            </header>
            <ol className="request-list">
              {requests.map((request) => (
                <li key={request.id} className="request-row">
                  <div className="request-main">
                    <span className="request-url">{request.url}</span>
                    <span className="request-meta">
                      {formatClock(request.ts)} · {request.object}
                    </span>
                  </div>
                  <span className="request-status">{request.status}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}

function highlightXml(xml: string) {
  return xml.split(/(<[^>]+>)/g).map((token, index) =>
    token.startsWith('<') ? (
      <span key={index} className="xml-tag">
        {token}
      </span>
    ) : (
      <span key={index}>{token}</span>
    ),
  );
}
