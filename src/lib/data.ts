import type { AiAgent, Device, Locale, Settings } from './types';

export const DEVICES: Device[] = [
  {
    id: 'dev-7942',
    model: '7942',
    protocol: 'SIP',
    extension: '4101',
    labelKey: 'device.lobby',
    status: 'registered',
    firmware: 'SIP42.9-4-2SR3',
  },
  {
    id: 'dev-7962',
    model: '7962',
    protocol: 'SIP',
    extension: '4102',
    labelKey: 'device.meeting',
    status: 'registered',
    firmware: 'SIP42.9-4-2SR3',
  },
  {
    id: 'dev-7945',
    model: '7945',
    protocol: 'SIP',
    extension: '4105',
    labelKey: 'device.myPhone',
    status: 'unregistered',
    firmware: '—',
  },
  {
    id: 'dev-8851',
    model: '8851',
    protocol: 'SIP',
    extension: '4103',
    labelKey: 'device.sales',
    status: 'registered',
    firmware: 'MPP 11.3.1',
  },
  {
    id: 'dev-8811',
    model: '8811',
    protocol: 'SIP',
    extension: '4104',
    labelKey: 'device.warehouse',
    status: 'unregistered',
    firmware: 'MPP 11.3.1',
  },
];

export const AGENTS: AiAgent[] = [
  {
    id: 'ai-reception',
    number: '8801',
    nameKey: 'agent.reception.name',
    roleKey: 'agent.reception.role',
    skillsKey: 'agent.reception.skills',
    languages: ['zh-Hant', 'zh-Hans', 'en'],
    enabled: true,
    handled: 1284,
    provider: 'trae',
    model: 'auto',
  },
  {
    id: 'ai-support',
    number: '8802',
    nameKey: 'agent.support.name',
    roleKey: 'agent.support.role',
    skillsKey: 'agent.support.skills',
    languages: ['zh-Hant', 'en'],
    enabled: true,
    handled: 642,
    provider: 'codex',
    model: 'auto',
  },
  {
    id: 'ai-scheduling',
    number: '8803',
    nameKey: 'agent.scheduling.name',
    roleKey: 'agent.scheduling.role',
    skillsKey: 'agent.scheduling.skills',
    languages: ['zh-Hant', 'zh-Hans'],
    enabled: true,
    handled: 918,
    provider: 'gemini',
    model: 'auto',
  },
  {
    id: 'ai-finance',
    number: '8804',
    nameKey: 'agent.finance.name',
    roleKey: 'agent.finance.role',
    skillsKey: 'agent.finance.skills',
    languages: ['zh-Hant', 'en'],
    enabled: false,
    handled: 233,
    provider: 'trae',
    model: 'auto',
  },
  {
    id: 'ai-translate',
    number: '8805',
    nameKey: 'agent.translate.name',
    roleKey: 'agent.translate.role',
    skillsKey: 'agent.translate.skills',
    languages: ['zh-Hant', 'zh-Hans', 'en'],
    enabled: true,
    handled: 377,
    provider: 'codex',
    model: 'auto',
  },
  {
    id: 'ai-shift',
    number: '8806',
    nameKey: 'agent.shift.name',
    roleKey: 'agent.shift.role',
    skillsKey: 'agent.shift.skills',
    languages: ['zh-Hant', 'zh-Hans'],
    enabled: true,
    handled: 154,
    provider: 'gemini',
    model: 'auto',
  },
];

export const DEMO_CALLERS = [
  { number: '+852 9123 4567', labelKey: 'caller.mobile' },
  { number: '+886 921 004 118', labelKey: 'caller.mobile' },
  { number: '+1 (415) 555-0132', labelKey: 'caller.overseas' },
  { number: '+852 6041 8820', labelKey: 'caller.mobile' },
];

export const SCRIPTED_DIALOG: { speaker: 'caller' | 'ai'; key: string }[] = [
  { speaker: 'caller', key: 'script.caller1' },
  { speaker: 'ai', key: 'script.ai1' },
  { speaker: 'caller', key: 'script.caller2' },
  { speaker: 'ai', key: 'script.ai2' },
];

export const DEFAULT_SETTINGS: Settings = {
  locale: 'zh-Hant',
  mode: 'simulator',
  sip: {
    registrar: 'sip.relay.local',
    port: 5060,
    user: '4101',
    secret: '',
    transport: 'UDP',
    did: '+852 3000 8800',
  },
  routing: { prefix: '88', timeout: 12, fallback: 'handset' },
  esl: { host: '127.0.0.1', port: 8021, password: 'ClueCon' },
  host: {
    enabled: true,
    features: { notifications: true, aiDirectory: true },
    provider: 'none',
    model: 'auto',
    notificationMode: 'desk',
  },
};

/**
 * Curated model suggestions for the selector. 'auto' lets the active AI entry
 * decide. The host accepts any non-empty model name via MCP, so this list is
 * only a convenience — exact availability depends on the selected provider.
 */
export const MODEL_OPTIONS: string[] = [
  'auto',
  'gpt-4o',
  'gpt-4o-mini',
  'o3-mini',
  'claude-3-5-sonnet',
  'claude-3-5-haiku',
  'claude-opus-4',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-1.5-pro',
  'doubao-seed-1-6',
  'doubao-1-5-pro-32k',
  'deepseek-v3',
  'qwen-plus',
];

export const LANGUAGE_LABEL: Record<Locale, string> = {
  'zh-Hant': '繁',
  'zh-Hans': '简',
  en: 'EN',
};
