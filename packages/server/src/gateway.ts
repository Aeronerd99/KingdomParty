import type { FastifyInstance } from 'fastify';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Room } from './room.ts';

const TICK_EVERY_MS = 100;
const MAX_UNREAD_BYTES = 1024 * 1024;

/** Connects a room to the network: one WebSocket per device, at /ws. */
export function attachGateway(app: FastifyInstance, room: Room): void {
  const sockets = new WebSocketServer({
    server: app.server,
    path: '/ws',
    maxPayload: 64 * 1024,
    // Otherwise any website open in a browser on this network could act as a host.
    verifyClient: ({ origin, req }, done) => done(isSameSite(origin, req.headers.host), 403),
  });

  // Such as a port already in use, which app.listen() also reports to main.ts.
  sockets.on('error', () => {});

  sockets.on('connection', (socket: WebSocket) => {
    const device = room.connect({
      send: (message) => {
        if (socket.readyState !== socket.OPEN) return;
        // A device that stopped reading would otherwise fill the server's memory.
        if (socket.bufferedAmount > MAX_UNREAD_BYTES) socket.terminate();
        else socket.send(JSON.stringify(message));
      },
      // Not a polite close: a sleeping phone would never answer it.
      close: () => socket.terminate(),
    });
    // ws gives one Buffer per message with its default settings.
    socket.on('message', (data) => room.receive(device, (data as Buffer).toString()));
    socket.on('close', () => room.disconnect(device));
    socket.on('error', (error) => app.log.warn({ err: error }, 'A device connection failed'));
  });

  const ticking = setInterval(() => room.tick(), TICK_EVERY_MS);

  app.addHook('preClose', (done) => {
    clearInterval(ticking);
    // Notes the time left on timers, which is otherwise saved only with an event.
    room.tick();
    room.save();
    for (const socket of sockets.clients) socket.terminate();
    sockets.close(() => done());
  });
}

function isSameSite(origin: string | undefined, host: string | undefined): boolean {
  // Browsers always send an origin; scripts and test clients do not.
  if (!origin) return true;
  return URL.canParse(origin) && new URL(origin).host === host;
}
