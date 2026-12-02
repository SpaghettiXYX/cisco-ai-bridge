'use strict';

const assert = require('node:assert');
const { startMockEsl } = require('./mock-esl.cjs');
const { createEslClient } = require('../electron/freeswitch.cjs');

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const mock = await startMockEsl();
  const client = createEslClient({
    host: '127.0.0.1',
    port: mock.port,
    password: 'ClueCon',
  });

  const events = [];
  client.on('event', (event) => events.push(event));

  const connected = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out waiting for ESL connect')), 3000);
    client.on('status', (status) => {
      if (status.state === 'connected') {
        clearTimeout(timer);
        resolve();
      }
    });
  });

  client.connect();
  await connected;

  const answer = await client.command('answer', 'uuid-123');
  assert.match(answer.reply, /\+OK/, 'answer should acknowledge');
  assert.ok(mock.commands.includes('api uuid_answer uuid-123'), 'uuid_answer dispatched');

  mock.emitEvent('CHANNEL_CREATE', {
    'Unique-ID': 'uuid-123',
    'Call-Direction': 'inbound',
    'Caller-Caller-ID-Number': '+852 9123 4567',
    'variable_extension': '4101',
    'variable_sip_to_user': '4101',
  });
  await wait(80);

  assert.strictEqual(events.length, 1, 'one event parsed');
  assert.strictEqual(events[0].event_name, 'CHANNEL_CREATE');
  assert.strictEqual(events[0].unique_id, 'uuid-123');
  assert.strictEqual(events[0].call_direction, 'inbound');
  assert.strictEqual(events[0].variable_extension, '4101');

  const transfer = await client.command('transfer', 'uuid-123', '8801');
  assert.match(transfer.reply, /\+OK/);
  assert.ok(
    mock.commands.includes('api uuid_transfer uuid-123 8801 XML default'),
    'uuid_transfer dispatched',
  );

  const hangup = await client.command('hangup', 'uuid-123');
  assert.match(hangup.reply, /\+OK/);
  assert.ok(mock.commands.includes('api uuid_kill uuid-123'), 'uuid_kill dispatched');

  client.disconnect();
  await mock.close();
  console.log('PASS freeswitch ESL: auth, event parsing, command dispatch');
}

main().catch((err) => {
  console.error('FAIL freeswitch ESL:', err.message);
  process.exit(1);
});
