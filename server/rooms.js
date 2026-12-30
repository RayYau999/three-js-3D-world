import { randomInt } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { MATCH_SIZE, ROOM_ID_LENGTH, ROOM_PATH, teamForSlot } from '../src/teams.js';

const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_ROOMS = 128;
const slots = Array.from({ length: MATCH_SIZE }, (_, slot) => slot);

function send(socket, packet) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(packet));
}

export function attachRoomServer(server, { allowedOrigins = [], sameOrigin = true } = {}) {
  const origins = new Set(allowedOrigins.map((origin) => new URL(origin).origin));
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 24_000 });
  const rooms = new Map();
  const members = new Map();
  const alive = new Set();

  function makeRoomId() {
    let id;
    do {
      id = Array.from({ length: ROOM_ID_LENGTH }, () => alphabet[randomInt(alphabet.length)]).join('');
    } while (rooms.has(id));
    return id;
  }

  function updateRoster(room) {
    const roster = [...room.players.keys()];
    for (const socket of room.players.values()) send(socket, { type: 'roster', slots: roster });
  }

  function leave(socket) {
    const member = members.get(socket);
    if (!member) return;
    const { room, slot } = member;
    members.delete(socket);
    room.players.delete(slot);
    if (slot === room.host) {
      rooms.delete(room.id);
      for (const guest of room.players.values()) {
        members.delete(guest);
        guest.close(4000, 'The host closed the room.');
      }
    } else {
      send(room.players.get(room.host), { type: 'guest-left', slot });
      updateRoster(room);
    }
  }

  function enter(socket, packet) {
    const fail = (message) => socket.close(4000, message);
    if (packet?.type === 'list') {
      const available = [];
      for (const room of rooms.values()) {
        if (!room.listed || room.mode !== packet.mode || room.players.size >= MATCH_SIZE) continue;
        const blue = [...room.players.keys()].filter((id) => teamForSlot(id) === 'Blue').length;
        available.push({ id: room.id, count: room.players.size, blue, debug: room.debug });
      }
      send(socket, { type: 'rooms', available });
      socket.close();
      return;
    }
    if ((packet?.type !== 'create' && packet?.type !== 'join') || !['Blue', 'Red', 'Any'].includes(packet.team)) {
      return fail('Pick Blue, Red, or either team.');
    }
    const mode = packet.mode ?? 'pvp';
    if (mode !== 'pvp' && mode !== 'zombie-multiplayer') return fail('Unknown room mode.');
    const hosting = packet.type === 'create';
    let room;
    let slot;
    if (hosting) {
      if (rooms.size >= MAX_ROOMS) return fail('The room server is full. Try again later.');
      slot = mode === 'pvp' && packet.team === 'Red' ? 1 : 0;
      room = { id: makeRoomId(), host: slot, mode, players: new Map(), listed: packet.listed === true, debug: packet.debug === true };
      rooms.set(room.id, room);
    } else {
      const id = typeof packet.room === 'string' ? packet.room.trim().toUpperCase() : '';
      room = id.length === ROOM_ID_LENGTH ? rooms.get(id) : null;
      if (!room) return fail('Room not found. Check the ID and game address.');
      if (room.mode !== mode) return fail(`This is a ${room.mode === 'pvp' ? 'PvP' : 'Zombie Multiplayer'} room. Select that play mode first.`);
      if (room.players.size === MATCH_SIZE) return fail('That room is full.');
      const available = slots.filter((candidate) => !room.players.has(candidate));
      if (mode === 'zombie-multiplayer') slot = available[0];
      else if (packet.team === 'Any') {
        const blue = [...room.players.keys()].filter((id) => teamForSlot(id) === 'Blue').length;
        const preferred = blue > room.players.size - blue ? 'Red' : 'Blue';
        slot = available.find((id) => teamForSlot(id) === preferred) ?? available[0];
      } else {
        slot = available.find((id) => teamForSlot(id) === packet.team);
        if (slot === undefined) return fail(`${packet.team} Team is full. Pick the other team.`);
      }
    }
    room.players.set(slot, socket);
    members.set(socket, { room, slot, offered: false, answered: false });
    send(socket, { type: 'room', id: room.id, slot, host: room.host, mode: room.mode });
    if (!hosting) send(room.players.get(room.host), { type: 'guest-joined', slot });
    updateRoster(room);
  }

  function relay(member, packet) {
    const { room, slot } = member;
    const hosting = slot === room.host;
    if (hosting && packet?.type === 'finished') {
      room.listed = false;
      return;
    }
    if (hosting && packet?.type === 'remove' && packet.to !== slot) {
      const guest = room.players.get(packet.to);
      if (guest) {
        leave(guest);
        guest.close(4000, 'Could not connect to the host. Try joining again.');
      }
      return;
    }
    if (packet?.type !== 'signal' || packet.to === slot || (!hosting && packet.to !== room.host)) return;
    const to = room.players.get(packet.to);
    const type = hosting ? 'offer' : 'answer';
    const sdp = packet.description?.sdp;
    if (!to || packet.description?.type !== type || typeof sdp !== 'string' || !sdp.startsWith('v=0')) return;
    const guest = hosting ? members.get(to) : member;
    if (hosting) {
      if (guest.offered) return;
      guest.offered = true;
    } else {
      if (!guest.offered || guest.answered) return;
      guest.answered = true;
    }
    send(to, { type: 'signal', slot, description: { type, sdp } });
  }

  sockets.on('connection', (socket) => {
    alive.add(socket);
    const joinTimeout = setTimeout(() => {
      if (!members.has(socket)) socket.close(4000, 'No room was requested.');
    }, 10_000);
    socket.on('error', () => socket.terminate());
    socket.on('pong', () => alive.add(socket));
    socket.on('close', () => {
      clearTimeout(joinTimeout);
      alive.delete(socket);
      leave(socket);
    });
    socket.on('message', (data, binary) => {
      if (binary) return;
      let packet;
      try { packet = JSON.parse(data); } catch { return; }
      const member = members.get(socket);
      if (member) relay(member, packet);
      else if (socket.readyState === WebSocket.OPEN) enter(socket, packet);
    });
  });

  function upgrade(request, socket, head) {
    if (request.url !== ROOM_PATH) return;
    let allowed = false;
    try {
      const origin = new URL(request.headers.origin);
      allowed = origins.has(origin.origin) || (sameOrigin && origin.host === request.headers.host);
    } catch { /* Missing or invalid origin. */ }
    if (!allowed) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, socket, head, (client) => sockets.emit('connection', client));
  }
  server.on('upgrade', upgrade);

  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!alive.delete(socket)) socket.terminate();
      else if (socket.readyState === WebSocket.OPEN) socket.ping();
    }
  }, 20_000);
  heartbeat.unref();
  server.once('close', () => {
    clearInterval(heartbeat);
    server.off('upgrade', upgrade);
    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
  });
}
