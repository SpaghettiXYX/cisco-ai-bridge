import { DEVICES } from './data';
import type { CtiChannel, TransferResult } from './cti';
import { desktop, type FsEvent, type FsStatus } from './desktop';
import { formatDuration } from './format';
import type {
  AiAgent,
  Call,
  LogEntry,
  LogLevel,
  LogSource,
  Settings,
  Snapshot,
  TranscriptLine,
} from './types';

type Timer = ReturnType<typeof setTimeout>;

let seq = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now()}-${seq++}`;

function readExt(event: FsEvent): string {
  return (
    event.variable_extension ||
    event.caller_destination ||
    event.variable_destination_number ||
    event.variable_sip_to_user ||
    ''
  );
}

function readUuid(event: FsEvent): string {
  return event.unique_id || event.channel_call_uuid || event.variable_uuid || '';
}

function readCaller(event: FsEvent): string {
  return (
    event.caller_caller_id_number ||
    event.caller_id_number ||
    event.variable_caller_id_number ||
    ''
  );
}

/**
 * Real FreeSWITCH call-control channel.
 *
 * The Electron main process owns an ESL (Event Socket) connection and forwards
 * `fs:event` / `fs:status` over IPC. This class translates those raw
 * FreeSWITCH events into the same Snapshot the simulated channel produces, so
 * the UI never needs to know which backend is active.
 */
export class FreeSwitchChannel implements CtiChannel {
  private state: Snapshot;
  private listeners = new Set<(snapshot: Snapshot) => void>();
  private getAgents: () => AiAgent[];
  private getSettings: () => Settings;

  private activeUuid: string | null = null;
  private pendingAgent: AiAgent | null = null;
  private transferTimer?: Timer;
  private endTimer?: Timer;
  private unsubStatus?: () => void;
  private unsubEvent?: () => void;

  constructor(getAgents: () => AiAgent[], getSettings: () => Settings) {
    this.getAgents = getAgents;
    this.getSettings = getSettings;
    this.state = {
      connection: 'disconnected',
      call: null,
      logs: [],
      devices: DEVICES.map((device) => ({ ...device })),
    };
  }

  snapshot(): Snapshot {
    return this.clone();
  }

  subscribe(fn: (snapshot: Snapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  connect(): void {
    if (this.state.connection !== 'disconnected') return;
    this.state.connection = 'connecting';
    this.pushLog('info', 'SYS', 'log.boot');
    this.pushLog('info', 'PBX', 'log.esl.connecting');
    this.emit();

    this.unsubStatus = desktop.onFsStatus((status) => this.onStatus(status));
    this.unsubEvent = desktop.onFsEvent((event) => this.onEvent(event));

    void this.openEsl();
  }

  private async openEsl(): Promise<void> {
    const { esl } = this.getSettings();
    const result = await desktop.fsConnect({
      host: esl.host,
      port: esl.port,
      password: esl.password,
    });
    if (!result.ok && this.unsubStatus) {
      this.state.connection = 'disconnected';
      this.pushLog('warn', 'PBX', 'log.esl.error', { msg: result.reason ?? 'unavailable' });
      this.emit();
    }
  }

  disconnect(): void {
    if (this.unsubStatus) this.unsubStatus();
    if (this.unsubEvent) this.unsubEvent();
    this.unsubStatus = undefined;
    this.unsubEvent = undefined;

    this.clearTimers();
    void desktop.fsDisconnect();

    if (this.state.connection !== 'disconnected') {
      this.pushLog('warn', 'PBX', 'log.esl.disconnected');
    }
    this.state.connection = 'disconnected';
    this.state.call = null;
    this.activeUuid = null;
    this.pendingAgent = null;
    this.emit();
  }

  simulateIncoming(): boolean {
    return false;
  }

  answer(): void {
    const call = this.state.call;
    if (!call || call.phase !== 'ringing') return;
    if (this.activeUuid) void this.send('answer', this.activeUuid);
    call.phase = 'active';
    call.answeredAt = Date.now();
    this.pushLog('success', 'PBX', 'log.cti.answer', { ext: this.deviceOf(call)?.extension ?? '—' });
    this.emit();
  }

  transferTo(raw: string): TransferResult {
    const number = raw.trim().replace(/\s+/g, '');
    const call = this.state.call;

    if (this.state.connection !== 'connected') return { ok: false, reason: 'offline' };
    if (!call || (call.phase !== 'ringing' && call.phase !== 'active')) {
      return { ok: false, reason: 'no-call' };
    }
    if (!/^\d{2,6}$/.test(number)) return { ok: false, reason: 'unbound' };

    const agent = this.getAgents().find((item) => item.number === number);
    if (!agent) {
      this.pushLog('warn', 'PBX', 'log.cti.unbound', { num: number });
      this.emit();
      return { ok: false, reason: 'unbound' };
    }
    if (!agent.enabled) {
      this.pushLog('warn', 'PBX', 'log.cti.disabled', { num: number });
      this.emit();
      return { ok: false, reason: 'disabled' };
    }

    const device = this.deviceOf(call);
    call.phase = 'transferring';
    this.pendingAgent = agent;
    this.pushLog('info', 'PBX', 'log.cti.transferStart', {
      ext: device?.extension ?? '—',
      num: number,
    });
    this.emit();

    if (this.activeUuid) void this.send('transfer', this.activeUuid, number);

    this.transferTimer = setTimeout(() => {
      const current = this.state.call;
      if (!current || current.phase !== 'transferring') return;
      current.phase = 'ai';
      current.agentId = agent.id;
      current.answeredAt = current.answeredAt ?? Date.now();
      this.pushLog('success', 'PBX', 'log.cti.transferOk', { num: number });
      this.pushLog('info', 'AI', 'log.ai.handoff', { num: number });
      this.emit();
    }, 1200);

    return { ok: true };
  }

  pressDigit(digit: string): void {
    const call = this.state.call;
    if (!call || (call.phase !== 'ai' && call.phase !== 'active')) return;
    this.pushLog('info', 'AI', 'log.ai.dtmf', { digit });
    this.emit();
  }

  endCall(): void {
    const call = this.state.call;
    if (!call || call.phase === 'ended') return;
    this.clearTimers();
    const duration = formatDuration(Date.now() - (call.answeredAt ?? call.startedAt));
    call.phase = 'ended';
    this.pushLog('info', 'SYS', 'log.call.end', { dur: duration });
    if (this.activeUuid) void this.send('hangup', this.activeUuid);
    this.emit();

    this.endTimer = setTimeout(() => {
      if (this.state.call?.phase === 'ended') {
        this.state.call = null;
        this.activeUuid = null;
        this.pendingAgent = null;
        this.emit();
      }
    }, 1600);
  }

  clearLogs(): void {
    this.state.logs = [];
    this.emit();
  }

  note(
    level: LogLevel,
    source: LogSource,
    key: string,
    params?: Record<string, string | number>,
  ): void {
    this.pushLog(level, source, key, params);
    this.emit();
  }

  private onStatus(status: FsStatus): void {
    switch (status.state) {
      case 'connecting':
        this.state.connection = 'connecting';
        break;
      case 'connected':
        this.state.connection = 'connected';
        this.pushLog('success', 'PBX', 'log.esl.connected', {
          n: this.state.devices.filter((d) => d.status === 'registered').length,
        });
        break;
      case 'error':
        this.pushLog('warn', 'PBX', 'log.esl.error', { msg: status.message ?? 'unknown' });
        break;
      case 'disconnected':
        if (this.state.connection === 'connected') {
          this.pushLog('warn', 'PBX', 'log.esl.disconnected');
        }
        this.state.connection = 'disconnected';
        break;
    }
    this.emit();
  }

  private onEvent(event: FsEvent): void {
    switch (event.event_name) {
      case 'CHANNEL_CREATE':
        this.onChannelCreate(event);
        break;
      case 'CHANNEL_ANSWER':
        this.onChannelAnswer(event);
        break;
      case 'CHANNEL_BRIDGE':
        this.onChannelBridge(event);
        break;
      case 'CHANNEL_HANGUP_COMPLETE':
        this.onChannelHangup(event);
        break;
      case 'CUSTOM':
        this.onCustom(event);
        break;
      default:
        break;
    }
  }

  private onChannelCreate(event: FsEvent): void {
    const direction = (event.call_direction || event.variable_direction || '').toLowerCase();
    if (direction !== 'inbound') return;
    if (this.state.call && this.state.call.phase !== 'ended') return;

    const uuid = readUuid(event);
    if (!uuid) return;

    this.clearTimers();
    this.pendingAgent = null;
    this.activeUuid = uuid;

    const ext = readExt(event);
    const device = this.state.devices.find((item) => item.extension === ext);
    const caller = readCaller(event);

    const call: Call = {
      id: nextId('call'),
      phase: 'ringing',
      caller: caller || '—',
      callerLabelKey: 'call.unknownCaller',
      deviceId: device?.id ?? '',
      startedAt: Date.now(),
      transcript: [],
    };
    this.state.call = call;

    this.pushLog('info', 'SIP', 'log.sip.ring', {
      caller: caller || '—',
      ext: device?.extension ?? (ext || '—'),
      model: device ? `Cisco ${device.model}` : 'FreeSWITCH',
    });
    this.emit();
  }

  private onChannelAnswer(event: FsEvent): void {
    const call = this.state.call;
    if (!call || call.phase !== 'ringing') return;
    if (readUuid(event) !== this.activeUuid) return;

    call.phase = 'active';
    call.answeredAt = Date.now();
    this.pushLog('success', 'PBX', 'log.cti.answer', { ext: this.deviceOf(call)?.extension ?? '—' });
    this.emit();
  }

  private onChannelBridge(event: FsEvent): void {
    const call = this.state.call;
    if (!call || call.phase === 'ended') return;

    const ext = readExt(event);
    const agent =
      this.getAgents().find((item) => item.number === ext) ?? this.pendingAgent ?? undefined;
    if (!agent) return;

    call.phase = 'ai';
    call.agentId = agent.id;
    call.answeredAt = call.answeredAt ?? Date.now();
    this.pendingAgent = null;
    this.pushLog('success', 'PBX', 'log.cti.transferOk', { num: agent.number });
    this.pushLog('info', 'AI', 'log.ai.handoff', { num: agent.number });
    this.emit();
  }

  private onChannelHangup(event: FsEvent): void {
    const call = this.state.call;
    if (!call || call.phase === 'ended') return;
    if (readUuid(event) !== this.activeUuid) return;

    this.clearTimers();
    const duration = formatDuration(Date.now() - (call.answeredAt ?? call.startedAt));
    call.phase = 'ended';
    this.pushLog('info', 'SYS', 'log.call.end', { dur: duration });
    this.emit();

    this.endTimer = setTimeout(() => {
      if (this.state.call?.phase === 'ended') {
        this.state.call = null;
        this.activeUuid = null;
        this.pendingAgent = null;
        this.emit();
      }
    }, 1600);
  }

  private onCustom(event: FsEvent): void {
    const subclass = event.event_subclass || '';

    if (subclass === 'sofia::register' || subclass === 'sofia::unregister') {
      const ext = event.username || event.from_user || event.variable_username || '';
      const status = subclass === 'sofia::register' ? 'registered' : 'unregistered';
      const device = this.state.devices.find((item) => item.extension === ext);
      if (device && device.status !== status) {
        device.status = status;
        this.pushLog(
          status === 'registered' ? 'success' : 'warn',
          'PBX',
          status === 'registered' ? 'log.esl.register' : 'log.esl.unregister',
          { ext },
        );
        this.emit();
      }
      return;
    }

    if (subclass === 'relay::transcript') {
      const call = this.state.call;
      if (!call || call.phase === 'ended') return;
      const text = event.text || event.variable_text || '';
      if (!text) return;
      const line: TranscriptLine = {
        id: nextId('line'),
        speaker: event.speaker === 'ai' ? 'ai' : 'caller',
        key: 'script.line',
        text,
        ts: Date.now(),
      };
      call.transcript = [...call.transcript, line];
      this.emit();
    }
  }

  private async send(
    action: 'answer' | 'transfer' | 'hangup',
    uuid: string,
    target?: string,
  ): Promise<void> {
    const result = await desktop.fsCommand(action, uuid, target);
    if (!result.ok) {
      this.pushLog('warn', 'PBX', 'log.esl.commandFail', {
        msg: result.reason ?? action,
      });
      this.emit();
    }
  }

  private deviceOf(call: Call) {
    return this.state.devices.find((device) => device.id === call.deviceId);
  }

  private clearTimers(): void {
    if (this.transferTimer) clearTimeout(this.transferTimer);
    if (this.endTimer) clearTimeout(this.endTimer);
    this.transferTimer = undefined;
    this.endTimer = undefined;
  }

  private pushLog(
    level: LogLevel,
    source: LogSource,
    key: string,
    params?: Record<string, string | number>,
  ): void {
    const entry: LogEntry = { id: nextId('log'), ts: Date.now(), level, source, key, params };
    this.state.logs = [entry, ...this.state.logs].slice(0, 80);
  }

  private emit(): void {
    const snap = this.clone();
    this.listeners.forEach((fn) => fn(snap));
  }

  private clone(): Snapshot {
    const { call, logs } = this.state;
    return {
      connection: this.state.connection,
      devices: this.state.devices,
      logs: [...logs],
      call: call ? { ...call, transcript: [...call.transcript] } : null,
    };
  }
}
