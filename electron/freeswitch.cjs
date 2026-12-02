'use strict';

/**
 * Minimal FreeSWITCH Event Socket Library (ESL) client.
 *
 * Speaks the inbound ESL protocol over plain TCP:
 *   server → Content-Type: auth/request
 *   client → auth <password>
 *   server → Content-Type: command/reply  Reply-Text: +OK accepted
 *   client → events plain CHANNEL_CREATE CHANNEL_ANSWER ... CUSTOM ...
 *
 * Events are delivered as `text/event-plain` frames with a Content-Length.
 * Event header names are normalised to lower snake_case so the renderer can
 * address `event_name`, `unique_id`, `caller_caller_id_number`, … directly.
 */

const net = require('node:net');
const { EventEmitter } = require('node:events');

const EVENT_LIST = [
  'CHANNEL_CREATE',
  'CHANNEL_ANSWER',
  'CHANNEL_BRIDGE',
  'CHANNEL_HANGUP_COMPLETE',
  'CUSTOM sofia::register',
  'CUSTOM sofia::unregister',
  'CUSTOM relay::transcript',
];

const COMMAND_TIMEOUT_MS = 8000;
const MAX_RETRY_DELAY_MS = 15000;

function normalizeKey(key) {
  return key.trim().toLowerCase().replace(/-/g, '_');
}

function parseHeaderBlock(text) {
  const out = {};
  for (const rawLine of text.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    out[normalizeKey(line.slice(0, idx))] = line.slice(idx + 1).trim();
  }
  return out;
}

class EslClient extends EventEmitter {
  constructor(config = {}) {
    super();
    this.host = config.host || '127.0.0.1';
    this.port = Number(config.port) || 8021;
    this.password = config.password || 'ClueCon';

    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.pending = [];
    this.stage = 'idle'; // idle | connecting | auth | ready
    this.authed = false;
    this.manualClose = false;
    this.retry = 0;
    this.retryTimer = null;
  }

  connect() {
    this.manualClose = false;
    this.clearRetry();
    if (this.socket) return;
    this.stage = 'connecting';
    this.emit('status', { state: 'connecting' });

    const socket = net.connect({ host: this.host, port: this.port });
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 15000);

    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('error', (err) => {
      this.emit('status', { state: 'error', message: err.message });
    });
    socket.on('close', () => {
      this.socket = null;
      this.stage = 'idle';
      this.authed = false;
      this.buffer = Buffer.alloc(0);
      this.failPending(new Error('ESL connection closed'));
      this.emit('status', { state: 'disconnected' });
      this.scheduleRetry();
    });
  }

  disconnect() {
    this.manualClose = true;
    this.clearRetry();
    this.closeSocket();
  }

  /**
   * Send a call-control command and resolve with FreeSWITCH's reply.
   * @param {'answer'|'transfer'|'hangup'} action
   * @param {string} uuid
   * @param {string} [target] transfer destination extension
   */
  command(action, uuid, target) {
    return new Promise((resolve, reject) => {
      if (!this.socket || this.stage !== 'ready' || !uuid) {
        reject(new Error('ESL not connected'));
        return;
      }

      let line;
      if (action === 'answer') line = `api uuid_answer ${uuid}`;
      else if (action === 'hangup') line = `api uuid_kill ${uuid}`;
      else if (action === 'transfer') line = `api uuid_transfer ${uuid} ${target} XML default`;
      else {
        reject(new Error(`Unknown ESL action: ${action}`));
        return;
      }

      const waiter = {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      };
      const timer = setTimeout(() => {
        const index = this.pending.indexOf(waiter);
        if (index !== -1) this.pending.splice(index, 1);
        reject(new Error('ESL command timeout'));
      }, COMMAND_TIMEOUT_MS);

      this.pending.push(waiter);
      this.sendRaw(line);
    });
  }

  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);

    for (;;) {
      const header = this.findHeaderEnd();
      if (!header) break;

      const head = this.buffer.slice(0, header.index).toString('utf8');
      const headers = parseHeaderBlock(head);
      const length = Number(headers.content_length || 0);
      const bodyStart = header.index + header.sepLen;
      if (this.buffer.length < bodyStart + length) break;

      const body =
        length > 0
          ? this.buffer.slice(bodyStart, bodyStart + length).toString('utf8')
          : '';
      this.buffer = this.buffer.slice(bodyStart + length);
      this.handleFrame(headers, body);
    }
  }

  findHeaderEnd() {
    const crlf = this.buffer.indexOf('\r\n\r\n');
    const lf = this.buffer.indexOf('\n\n');
    if (crlf !== -1 && (lf === -1 || crlf < lf)) {
      return { index: crlf, sepLen: 4 };
    }
    if (lf !== -1) return { index: lf, sepLen: 2 };
    return null;
  }

  handleFrame(headers, body) {
    const type = headers.content_type || '';

    if (type === 'auth/request') {
      this.stage = 'auth';
      this.sendRaw(`auth ${this.password}`);
      return;
    }

    if (type.startsWith('text/event')) {
      let event;
      if (type === 'text/event-json') {
        try {
          event = JSON.parse(body);
        } catch {
          return;
        }
      } else {
        event = parseHeaderBlock(body);
      }
      this.emit('event', event);
      return;
    }

    if (type === 'text/disconnect-notice') {
      this.emit('status', { state: 'disconnected' });
      return;
    }

    const reply = headers.reply_text || body || '';

    if (this.stage === 'auth') {
      if (reply.startsWith('+OK')) {
        this.stage = 'ready';
        this.authed = true;
        this.retry = 0;
        this.sendRaw(`events plain ${EVENT_LIST.join(' ')}`);
        this.emit('status', { state: 'connected' });
      } else {
        this.emit('status', { state: 'error', message: reply || 'ESL auth failed' });
        this.manualClose = true;
        this.closeSocket();
      }
      return;
    }

    // The `events` acknowledgement is internal — never resolve a command with it.
    if (/event listener/i.test(reply)) return;

    const waiter = this.pending.shift();
    if (waiter) waiter.resolve({ headers, body, reply });
  }

  sendRaw(line) {
    if (!this.socket || this.socket.destroyed) throw new Error('ESL socket closed');
    this.socket.write(`${line}\n\n`);
  }

  closeSocket() {
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
    this.stage = 'idle';
    this.authed = false;
  }

  failPending(err) {
    const waiters = this.pending;
    this.pending = [];
    for (const waiter of waiters) waiter.reject(err);
  }

  scheduleRetry() {
    if (this.manualClose) return;
    const delay = Math.min(1000 * 2 ** this.retry, MAX_RETRY_DELAY_MS);
    this.retry += 1;
    this.clearRetry();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.manualClose) this.connect();
    }, delay);
  }

  clearRetry() {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }
}

function createEslClient(config) {
  return new EslClient(config);
}

module.exports = { EslClient, createEslClient, parseHeaderBlock, EVENT_LIST };
