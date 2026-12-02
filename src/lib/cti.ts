import { DEMO_CALLERS, DEVICES, SCRIPTED_DIALOG } from './data';
import type {
  AiAgent,
  Call,
  LogEntry,
  LogLevel,
  LogSource,
  Snapshot,
  TransferFail,
} from './types';

export interface TransferResult {
  ok: boolean;
  reason?: TransferFail;
}

export interface CtiChannel {
  snapshot(): Snapshot;
  subscribe(fn: (snapshot: Snapshot) => void): () => void;
  connect(): void;
  disconnect(): void;
  simulateIncoming(): boolean;
  answer(): void;
  transferTo(number: string): TransferResult;
  pressDigit(digit: string): void;
  endCall(): void;
  clearLogs(): void;
  note(level: LogLevel, source: LogSource, key: string, params?: Record<string, string | number>): void;
}

type Timer = ReturnType<typeof setTimeout>;

let seq = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now()}-${seq++}`;

/**
 * Simulated SIP call-control channel.
 *
 * Mirrors the event shape an Asterisk / FreeSWITCH ARI bridge would emit:
 * INVITE → ringing → answered → SIP REFER to AI → media leg → call end.
 * The renderer only talks to this interface, so a real gateway can drop in later.
 */
export class SimulatedChannel implements CtiChannel {
  private state: Snapshot;
  private listeners = new Set<(snapshot: Snapshot) => void>();
  private getAgents: () => AiAgent[];
  private getHostModel?: () => string;
  private callerIndex = 0;
  private deviceIndex = 0;
  private connectTimer?: Timer;
  private transferTimer?: Timer;
  private transcriptTimer?: Timer;
  private endTimer?: Timer;

  constructor(getAgents: () => AiAgent[], getHostModel?: () => string) {
    this.getAgents = getAgents;
    this.getHostModel = getHostModel;
    this.state = {
      connection: 'disconnected',
      call: null,
      logs: [],
      devices: DEVICES,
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
    this.pushLog('info', 'PBX', 'log.cti.connecting');
    this.emit();
    this.connectTimer = setTimeout(() => {
      this.state.connection = 'connected';
      this.pushLog('success', 'PBX', 'log.cti.connected', {
        n: this.state.devices.filter((d) => d.status === 'registered').length,
      });
      this.emit();
    }, 650);
  }

  disconnect(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.clearCallTimers();
    this.state.connection = 'disconnected';
    this.state.call = null;
    this.pushLog('warn', 'PBX', 'log.cti.disconnected');
    this.emit();
  }

  simulateIncoming(): boolean {
    if (this.state.connection !== 'connected') return false;
    if (this.state.call && this.state.call.phase !== 'ended') return false;

    const registered = this.state.devices.filter((d) => d.status === 'registered');
    const primary = registered.filter((d) => d.model === '7942' || d.model === '7962');
    const pool = primary.length > 0 ? primary : registered;
    const device = pool[this.deviceIndex++ % Math.max(1, pool.length)];
    if (!device) return false;

    const caller = DEMO_CALLERS[this.callerIndex++ % DEMO_CALLERS.length];
    this.clearCallTimers();

    const call: Call = {
      id: nextId('call'),
      phase: 'ringing',
      caller: caller.number,
      callerLabelKey: caller.labelKey,
      deviceId: device.id,
      startedAt: Date.now(),
      transcript: [],
    };
    this.state.call = call;
    this.pushLog('info', 'SIP', 'log.sip.ring', {
      caller: caller.number,
      ext: device.extension,
      model: `Cisco ${device.model}`,
    });
    this.emit();
    return true;
  }

  answer(): void {
    const call = this.state.call;
    if (!call || call.phase !== 'ringing') return;
    call.phase = 'active';
    call.answeredAt = Date.now();
    const device = this.deviceOf(call);
    this.pushLog('success', 'PBX', 'log.cti.answer', { ext: device?.extension ?? '—' });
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

    const agent = this.getAgents().find((a) => a.number === number);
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
    this.pushLog('info', 'PBX', 'log.cti.transferStart', {
      ext: device?.extension ?? '—',
      num: number,
    });
    this.emit();

    this.transferTimer = setTimeout(() => {
      const current = this.state.call;
      if (!current || current.phase !== 'transferring') return;
      current.phase = 'ai';
      current.agentId = agent.id;
      current.answeredAt = current.answeredAt ?? Date.now();
      this.pushLog('success', 'PBX', 'log.cti.transferOk', { num: number });
      this.pushLog('info', 'AI', 'log.ai.handoff', { num: number });
      this.emit();
      this.runTranscript(current.id);
    }, 900);

    return { ok: true };
  }

  pressDigit(digit: string): void {
    const call = this.state.call;
    if (!call || call.phase !== 'ai') return;
    const agent = this.getAgents().find((item) => item.id === call.agentId);
    this.pushLog('info', 'AI', 'log.ai.dtmf', { digit });
    if (digit === '1') {
      const wasCustom = Boolean(call.customModel);
      call.customModel = !wasCustom;
      call.model = wasCustom
        ? agent?.model ?? 'auto'
        : this.getHostModel?.() || agent?.model || 'auto';
      call.transcript = [
        ...call.transcript,
        {
          id: nextId('line'),
          speaker: 'ai',
          key: wasCustom ? 'call.customModelOff' : 'call.customModelOn',
          params: { model: call.model },
          ts: Date.now(),
        },
      ];
    }
    this.emit();
  }

  endCall(): void {
    const call = this.state.call;
    if (!call || call.phase === 'ended') return;
    this.clearCallTimers();
    const duration = this.formatDuration(Date.now() - (call.answeredAt ?? call.startedAt));
    call.phase = 'ended';
    this.pushLog('info', 'SYS', 'log.call.end', { dur: duration });
    this.emit();

    this.endTimer = setTimeout(() => {
      if (this.state.call?.phase === 'ended') {
        this.state.call = null;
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

  private runTranscript(callId: string): void {
    let index = 0;
    this.transcriptTimer = setInterval(() => {
      const call = this.state.call;
      if (!call || call.id !== callId || call.phase !== 'ai') {
        if (this.transcriptTimer) clearInterval(this.transcriptTimer);
        return;
      }
      const line = SCRIPTED_DIALOG[index++];
      if (!line) {
        call.transcriptDone = true;
        this.emit();
        if (this.transcriptTimer) clearInterval(this.transcriptTimer);
        return;
      }
      call.transcript = [
        ...call.transcript,
        { id: nextId('line'), speaker: line.speaker, key: line.key, ts: Date.now() },
      ];
      this.emit();
    }, 1500);
  }

  private deviceOf(call: Call) {
    return this.state.devices.find((d) => d.id === call.deviceId);
  }

  private formatDuration(ms: number): string {
    const total = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  private clearCallTimers(): void {
    if (this.transferTimer) clearTimeout(this.transferTimer);
    if (this.transcriptTimer) clearInterval(this.transcriptTimer);
    if (this.endTimer) clearTimeout(this.endTimer);
    this.transferTimer = undefined;
    this.transcriptTimer = undefined;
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
