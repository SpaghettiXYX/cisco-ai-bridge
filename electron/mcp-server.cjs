'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const PROTOCOL_VERSIONS = ['2024-11-05', '2025-03-26'];
const RUNTIME_FILE = process.env.RELAY_HOST_RUNTIME_FILE || path.join(
  __dirname,
  '..',
  '.trae',
  'relay-host.runtime.json',
);

const TOOLS = [
  {
    name: 'relay_get_status',
    description: 'Read Relay host state, feature switches, selected AI entry and notification history.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'relay_list_features',
    description: 'List the phone-host features that can be changed through MCP.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'relay_set_feature',
    description: 'Enable or disable a supported Relay phone-host feature.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', enum: ['notifications', 'aiDirectory'] },
        enabled: { type: 'boolean' },
      },
      required: ['id', 'enabled'],
      additionalProperties: false,
    },
  },
  {
    name: 'relay_select_provider',
    description: 'Select the active AI software entry. Codex and Gemini are selectable once their MCP entry is configured on this machine.',
    inputSchema: {
      type: 'object',
      properties: { provider: { type: 'string', enum: ['none', 'trae', 'codex', 'gemini'] } },
      required: ['provider'],
      additionalProperties: false,
    },
  },
  {
    name: 'relay_set_model',
    description: "Set the AI model to use. Pass 'auto' to let the active entry decide, or a named model to pin it. Read it back with relay_get_status (settings.model).",
    inputSchema: {
      type: 'object',
      properties: { model: { type: 'string', minLength: 1, maxLength: 64 } },
      required: ['model'],
      additionalProperties: false,
    },
  },
  {
    name: 'relay_send_notification',
    description: 'Send a notification. type: info=normal history entry, warning=rings until acknowledged (away mode), approval/question=blocks until the user picks an option and returns the chosen answer.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 80 },
        body: { type: 'string', maxLength: 2000 },
        model: { type: 'string', maxLength: 64 },
        type: { type: 'string', enum: ['info', 'warning', 'approval', 'question'] },
        warning: { type: 'boolean' },
        options: {
          type: 'array',
          minItems: 2,
          maxItems: 4,
          items: { type: 'string', minLength: 1, maxLength: 40 },
        },
      },
      required: ['title', 'body'],
      additionalProperties: false,
    },
  },
  {
    name: 'relay_get_notifications',
    description: 'Read recent notification history (up to 50), including unanswered approvals and questions.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

function callHost(route, method = 'GET', body, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    let runtime;
    try {
      runtime = JSON.parse(fs.readFileSync(RUNTIME_FILE, 'utf8'));
    } catch {
      reject(new Error('host-unavailable: start Relay Console first'));
      return;
    }
    if (
      !runtime ||
      typeof runtime.baseUrl !== 'string' ||
      !/^http:\/\/127\.0\.0\.1:\d+$/.test(runtime.baseUrl) ||
      typeof runtime.token !== 'string'
    ) {
      reject(new Error('host-unavailable: invalid runtime descriptor'));
      return;
    }

    const payload = body === undefined ? null : JSON.stringify(body);
    const request = http.request(`${runtime.baseUrl}${route}`, {
      method,
      headers: {
        Authorization: `Bearer ${runtime.token}`,
        Accept: 'application/json',
        ...(payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            }
          : {}),
      },
      timeout: timeoutMs,
    }, (response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        if (text.length < 65536) text += chunk;
      });
      response.on('end', () => {
        try {
          const parsed = JSON.parse(text);
          if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300 || !parsed.ok) {
            reject(new Error(parsed.error || `host-http-${response.statusCode}`));
          } else {
            resolve(parsed.result);
          }
        } catch {
          reject(new Error('host-invalid-response'));
        }
      });
    });
    request.on('timeout', () => request.destroy(new Error('host-timeout')));
    request.on('error', (error) => {
      reject(new Error(error.message === 'host-timeout' ? error.message : 'host-unavailable'));
    });
    if (payload) request.write(payload);
    request.end();
  });
}

function validateNoArguments(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length > 0) {
    throw new Error('invalid-arguments');
  }
}

function validateKeys(args, allowed) {
  if (
    !args ||
    typeof args !== 'object' ||
    Array.isArray(args) ||
    Object.keys(args).some((key) => !allowed.includes(key))
  ) {
    throw new Error('invalid-arguments');
  }
}

async function callTool(name, args) {
  if (name === 'relay_get_status') {
    validateNoArguments(args);
    return callHost('/v1/status');
  }
  if (name === 'relay_list_features') {
    validateNoArguments(args);
    return callHost('/v1/features');
  }
  if (name === 'relay_set_feature') {
    validateKeys(args, ['id', 'enabled']);
    if (!['notifications', 'aiDirectory'].includes(args.id) || typeof args.enabled !== 'boolean') {
      throw new Error('invalid-arguments');
    }
    return callHost(`/v1/features/${encodeURIComponent(args.id)}`, 'PATCH', {
      enabled: args.enabled,
    });
  }
  if (name === 'relay_select_provider') {
    validateKeys(args, ['provider']);
    if (!['none', 'trae', 'codex', 'gemini'].includes(args.provider)) {
      throw new Error('invalid-arguments');
    }
    return callHost('/v1/provider', 'POST', { provider: args.provider });
  }
  if (name === 'relay_set_model') {
    validateKeys(args, ['model']);
    if (typeof args.model !== 'string' || !args.model.trim() || args.model.length > 64) {
      throw new Error('invalid-arguments');
    }
    return callHost('/v1/model', 'POST', { model: args.model });
  }
  if (name === 'relay_send_notification') {
    validateKeys(args, ['title', 'body', 'model', 'type', 'options', 'warning']);
    if (
      typeof args.title !== 'string' ||
      !args.title.trim() ||
      args.title.length > 80 ||
      typeof args.body !== 'string' ||
      args.body.length > 2000 ||
      (args.model !== undefined && (typeof args.model !== 'string' || args.model.length > 64)) ||
      (args.type !== undefined &&
        !['info', 'warning', 'approval', 'question'].includes(args.type)) ||
      (args.warning !== undefined && typeof args.warning !== 'boolean') ||
      (args.options !== undefined &&
        (!Array.isArray(args.options) ||
          args.options.length < 2 ||
          args.options.length > 4 ||
          args.options.some(
            (opt) => typeof opt !== 'string' || !opt.trim() || opt.length > 40,
          )))
    ) {
      throw new Error('invalid-arguments');
    }
    const payload = { title: args.title, body: args.body };
    if (typeof args.model === 'string' && args.model.trim()) payload.model = args.model.trim();
    if (args.type !== undefined) payload.type = args.type;
    if (args.warning !== undefined) payload.warning = args.warning;
    if (Array.isArray(args.options)) payload.options = args.options;
    const isAsk = args.type === 'approval' || args.type === 'question';
    return callHost(
      isAsk ? '/v1/notifications/ask' : '/v1/notifications',
      'POST',
      payload,
      isAsk ? 310000 : 4000,
    );
  }
  if (name === 'relay_get_notifications') {
    validateNoArguments(args);
    return callHost('/v1/notifications');
  }
  throw new Error('unknown-tool');
}

async function handleMessage(message) {
  if (!message || message.jsonrpc !== '2.0') return null;
  const hasId = Object.prototype.hasOwnProperty.call(message, 'id');
  const reply = (result) => hasId ? { jsonrpc: '2.0', id: message.id, result } : null;
  const failure = (code, text) => hasId
    ? { jsonrpc: '2.0', id: message.id, error: { code, message: text } }
    : null;

  if (message.method === 'initialize') {
    const requested = message.params?.protocolVersion;
    return reply({
      protocolVersion: PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : PROTOCOL_VERSIONS[PROTOCOL_VERSIONS.length - 1],
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'relay-host', version: '0.1.0' },
      instructions: 'Control the local Relay Console host. Physical Cisco 7945 delivery is not implemented or verified.',
    });
  }
  if (message.method === 'notifications/initialized') return null;
  if (message.method === 'ping') return reply({});
  if (message.method === 'tools/list') return reply({ tools: TOOLS });
  if (message.method === 'tools/call') {
    if (!hasId) return null;
    try {
      const result = await callTool(message.params?.name, message.params?.arguments ?? {});
      return reply({
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
      });
    } catch (error) {
      return reply({
        content: [{ type: 'text', text: error.message || 'tool-error' }],
        isError: true,
      });
    }
  }
  return failure(-32601, 'method-not-found');
}

function startStdio() {
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        process.stdout.write(`${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'parse-error' },
        })}\n`);
        continue;
      }
      void handleMessage(message).then((response) => {
        if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
      });
    }
  });
  process.stdin.on('end', () => process.exit(0));
}

if (require.main === module) startStdio();

module.exports = { TOOLS, callTool, handleMessage };
