'use strict';

/**
 * Tiny in-process FreeSWITCH Event Socket mock used by the ESL tests.
 * Implements just enough of the inbound protocol: auth/request, auth,
 * events subscription, api/response and text/event-plain emission.
 */

const net = require('node:net');

function startMockEsl() {
  const sockets = new Set();
  const commands = [];

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));

    socket.write('Content-Type: auth/request\n\n');

    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let index;
      while ((index = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, index).replace(/\r/g, '');
        buffer = buffer.slice(index + 2);
        const line = frame.split('\n')[0].trim();

        if (line.startsWith('auth ')) {
          socket.write('Content-Type: command/reply\nReply-Text: +OK accepted\n\n');
        } else if (line.startsWith('events ')) {
          socket.write(
            'Content-Type: command/reply\nReply-Text: +OK event listener enabled plain\n\n',
          );
        } else if (line.startsWith('api ')) {
          commands.push(line);
          const body = '+OK';
          socket.write(
            `Content-Type: api/response\nContent-Length: ${Buffer.byteLength(body)}\n\n${body}`,
          );
        }
      }
    });
  });

  function emitEvent(eventName, headers = {}) {
    const all = { 'Event-Name': eventName, ...headers };
    const body = `${Object.entries(all)
      .map(([key, value]) => `${key}: ${value}`)
      .join('\n')}\n`;
    const frame = `Content-Length: ${Buffer.byteLength(body)}\nContent-Type: text/event-plain\n\n${body}`;
    for (const socket of sockets) socket.write(frame);
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        port,
        commands,
        emitEvent,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

module.exports = { startMockEsl };
