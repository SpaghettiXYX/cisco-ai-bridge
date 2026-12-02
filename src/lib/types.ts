export type Locale = 'zh-Hant' | 'zh-Hans' | 'en';
export type Page = 'console' | 'agents' | 'phone' | 'tutorial' | 'host' | 'settings';

export type PhoneModel = '7942' | '7945' | '7962' | '8851' | '8811';

export type HostFeatureId = 'notifications' | 'aiDirectory';
export type AiSoftwareId = 'trae' | 'claude' | 'codex' | 'gemini';
export type HostProvider = 'none' | 'trae' | 'codex' | 'gemini';
export type HostApiState = 'starting' | 'running' | 'stopped' | 'error' | 'unavailable';
export type HostNoticeType = 'info' | 'warning' | 'approval' | 'question';
export type HostNotificationMode = 'desk' | 'away';

export interface HostSoftwareState {
  installed: boolean;
  configured: boolean;
  installCommand: string;
}

export interface HostSettings {
  enabled: boolean;
  features: Record<HostFeatureId, boolean>;
  provider: HostProvider;
  /** 'auto' lets the active AI entry choose; any other value pins a named model. */
  model: string;
  /** 'desk' = local-only; 'away' = warnings/approvals/questions ring and wait for an answer. */
  notificationMode: HostNotificationMode;
}

export interface HostNotice {
  id: string;
  title: string;
  body: string;
  source: 'ui' | 'mcp';
  createdAt: number;
  /** Model the sender associated with this notice, if any ('auto' = default). */
  model?: string;
  type: HostNoticeType;
  /** Choice options for approval/question notices (2-4). */
  options?: string[];
  acknowledged: boolean;
  /** Chosen option label, set when an approval/question is answered. */
  answer?: string;
  /** Whether this notice triggered a ring (away mode + warning/approval/question). */
  ring?: boolean;
  delivery: 'queued' | 'sent-to-simulator';
  reason?: 'no-window' | 'physical-delivery-unavailable';
}

export interface HostSnapshot {
  settings: HostSettings;
  runtime: {
    kind: 'electron' | 'web';
    apiState: HostApiState;
    address?: string;
    lastMcpRequestAt: number | null;
    error?: string;
    software?: Record<AiSoftwareId, HostSoftwareState>;
  };
  notices: HostNotice[];
}
export type PhoneProtocol = 'SCCP' | 'SIP';
export type DeviceStatus = 'registered' | 'unregistered' | 'degraded';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected';

export type CallPhase = 'idle' | 'ringing' | 'active' | 'transferring' | 'ai' | 'ended';

export type GatewayMode = 'simulator' | 'sip';
export type SipTransport = 'UDP' | 'TCP' | 'TLS';
export type FallbackAction = 'handset' | 'voicemail';

export type LogSource = 'SIP' | 'PBX' | 'AI' | 'SYS';
export type LogLevel = 'info' | 'success' | 'warn';

export interface Device {
  id: string;
  model: PhoneModel;
  protocol: PhoneProtocol;
  extension: string;
  labelKey: string;
  status: DeviceStatus;
  firmware: string;
}

export interface AiAgent {
  id: string;
  number: string;
  nameKey: string;
  roleKey: string;
  skillsKey: string;
  languages: Locale[];
  enabled: boolean;
  handled: number;
  /** AI software entry this extension routes to (e.g. 8801 → trae). */
  provider?: AiSoftwareId;
  /** Default model for this extension; 'auto' (or omitted) lets the entry choose. */
  model?: string;
}

export interface TranscriptLine {
  id: string;
  speaker: 'caller' | 'ai';
  key: string;
  /** Raw text streamed from FreeSWITCH (relay::transcript); overrides key when present. */
  text?: string;
  /** Interpolation params for key (e.g. { model }) when text is absent. */
  params?: Record<string, string>;
  ts: number;
}

export interface Call {
  id: string;
  phase: CallPhase;
  caller: string;
  callerLabelKey: string;
  deviceId: string;
  startedAt: number;
  answeredAt?: number;
  agentId?: string;
  /** Model selected for this call ('auto' by default). */
  model?: string;
  /** True once the caller toggled custom-model mode (e.g. pressed 1) during an AI leg. */
  customModel?: boolean;
  transcript: TranscriptLine[];
  transcriptDone?: boolean;
}

export interface LogEntry {
  id: string;
  ts: number;
  level: LogLevel;
  source: LogSource;
  key: string;
  params?: Record<string, string | number>;
  /** Free-text log line (e.g. raw FreeSWITCH detail); overrides key when present. */
  text?: string;
}

export interface Snapshot {
  connection: ConnectionState;
  call: Call | null;
  logs: LogEntry[];
  devices: Device[];
}

export interface Settings {
  locale: Locale;
  mode: GatewayMode;
  sip: {
    registrar: string;
    port: number;
    user: string;
    secret: string;
    transport: SipTransport;
    did: string;
  };
  routing: {
    prefix: string;
    timeout: number;
    fallback: FallbackAction;
  };
  esl: {
    host: string;
    port: number;
    password: string;
  };
  host: HostSettings;
}

export type TransferFail = 'no-call' | 'unbound' | 'disabled' | 'offline';
