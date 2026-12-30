import { MATCH_SIZE, ROOM_ID_LENGTH, ROOM_PATH, teamForSlot } from './teams.js';

const validSlot = (slot) => Number.isInteger(slot) && slot >= 0 && slot < MATCH_SIZE;
const roomServerUrl = import.meta.env.VITE_PVP_ROOM_SERVER_URL?.trim();

function getRoomEndpoint() {
  const url = new URL(roomServerUrl || ROOM_PATH, window.location.href);
  if (url.protocol === 'https:') url.protocol = 'wss:';
  else if (url.protocol === 'http:') url.protocol = 'ws:';
  if (!['ws:', 'wss:'].includes(url.protocol)) throw new Error('The PvP room server URL must use HTTP(S) or WS(S).');
  if (window.location.protocol === 'https:' && url.protocol !== 'wss:') {
    throw new Error('This HTTPS game needs a secure PvP room server (wss://).');
  }
  if (url.pathname === '/') url.pathname = ROOM_PATH;
  return url;
}

export function createPeerLobby(root, { getMode, onReady, onPeerJoin, onPeerLeave, onClose, onMessage }) {
  const element = (name) => root.querySelector(`#pvp-${name}`);
  const hostButton = element('host');
  const joinButton = element('join');
  const leaveButton = element('leave');
  const copyButton = element('copy');
  const input = element('input');
  const teamSelect = element('team');
  const rulesSelect = element('rules');
  const visibility = element('visibility');
  const browser = element('browser');
  const list = element('rooms');
  let listing = null;
  function browse() {
    listing?.close();
    listing = null;
    if (socket || !root.isConnected) return;
    const mode = getMode();
    list.textContent = 'Finding rooms…';
    try { listing = new WebSocket(getRoomEndpoint()); }
    catch (error) { list.textContent = error.message; return; }
    const query = listing;
    query.onopen = () => { if (listing === query) query.send(JSON.stringify({ type: 'list', mode })); };
    query.onclose = () => { if (listing === query) list.textContent = 'Room list unavailable. Try Refresh.'; };
    query.onmessage = ({ data }) => {
      if (listing !== query || mode !== getMode()) return;
      const { available } = JSON.parse(data);
      if (!Array.isArray(available)) return;
      listing = null;
      query.close();
      list.textContent = available.length ? '' : 'No open rooms. Create one or refresh.';
      for (const { id, count, blue, debug } of available) {
        const row = document.createElement('div');
        row.className = 'play-mode-row';
        const details = mode === 'pvp' ? `Blue ${blue}/2 · Red ${count - blue}/2` : debug ? 'Debug' : 'Last Light';
        row.textContent = `${id} · ${count}/${MATCH_SIZE} · ${details}`;
        const join = document.createElement('button');
        join.textContent = 'Join';
        join.onclick = () => { input.value = id; enter('join'); };
        row.append(join);
        list.append(row);
      }
    };
  }
  element('refresh').onclick = browse;
  const status = element('status');
  const peers = new Map();
  let socket = null;
  let room = null;
  let roster = [];
  let ready = false;

  function show(message) {
    hostButton.disabled = joinButton.disabled = teamSelect.disabled = Boolean(socket);
    rulesSelect.disabled = Boolean(socket);
    visibility.disabled = browser.hidden = Boolean(socket);
    input.readOnly = Boolean(socket);
    leaveButton.disabled = !socket;
    copyButton.disabled = !room;
    status.textContent = message;
  }

  function showRoom() {
    if (!room) return;
    if (room.mode === 'zombie-multiplayer') {
      show(`${ready ? 'Survivor squad' : 'Connecting to the host…'} · ${roster.length}/${MATCH_SIZE} players.`);
      return;
    }
    const blue = roster.filter((slot) => teamForSlot(slot) === 'Blue').length;
    const red = roster.length - blue;
    const state = ready ? `You are on ${teamForSlot(room.slot)} Team.` : 'Connecting to the host…';
    show(`${state} Blue ${blue}/2 · Red ${red}/2.`);
  }

  function signal(packet) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(packet));
  }

  function disposePeer(peer) {
    peers.delete(peer.slot);
    clearTimeout(peer.timeout);
    peer.channel?.close();
    peer.connection.close();
  }

  function close(message = 'No room joined.') {
    listing?.close();
    listing = null;
    const wasReady = ready;
    const previous = socket;
    socket = room = null;
    roster = [];
    ready = false;
    for (const peer of peers.values()) disposePeer(peer);
    previous?.close();
    show(message);
    if (wasReady) onClose();
    else if (previous) browse();
  }

  function isHost() {
    return room && room.slot === room.host;
  }

  function peerFailed(peer) {
    if (peers.get(peer.slot) !== peer) return;
    if (isHost()) {
      signal({ type: 'remove', to: peer.slot });
      disposePeer(peer);
      if (peer.connected) onPeerLeave(peer.slot);
      show(room.mode === 'zombie-multiplayer' ? 'A survivor lost the connection. They can rejoin.' :
        `A player on ${teamForSlot(peer.slot)} Team lost the connection. They can rejoin.`);
    } else {
      close('Could not connect directly to the host. Try joining again.');
    }
  }

  function bindChannel(peer, channel) {
    if (peers.get(peer.slot) !== peer) return;
    peer.channel = channel;
    channel.addEventListener('open', () => {
      if (peers.get(peer.slot) !== peer) return;
      clearTimeout(peer.timeout);
      peer.connected = true;
      if (isHost()) onPeerJoin(peer.slot);
      else {
        ready = true;
        onReady('guest', room.slot);
      }
      showRoom();
    });
    channel.addEventListener('message', ({ data }) => {
      if (peers.get(peer.slot) !== peer || typeof data !== 'string' || data.length > 24000) return;
      let packet;
      try { packet = JSON.parse(data); } catch { return; }
      onMessage(packet, peer.slot);
    });
    channel.addEventListener('close', () => peerFailed(peer));
  }

  function createPeer(slot) {
    const connection = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const peer = { slot, connection, channel: null, connected: false, timeout: null };
    peer.timeout = setTimeout(() => peerFailed(peer), 25_000);
    peers.set(slot, peer);
    connection.addEventListener('connectionstatechange', () => {
      if (connection.connectionState === 'failed') peerFailed(peer);
    });
    return peer;
  }

  async function shareDescription(peer, description) {
    const { connection, slot } = peer;
    await connection.setLocalDescription(description);
    if (connection.iceGatheringState !== 'complete') {
      await new Promise((resolve) => {
        const timer = setTimeout(finish, 6500);
        function finish() {
          clearTimeout(timer);
          connection.removeEventListener('icegatheringstatechange', changed);
          resolve();
        }
        function changed() {
          if (connection.iceGatheringState === 'complete' || connection.signalingState === 'closed') finish();
        }
        connection.addEventListener('icegatheringstatechange', changed);
      });
    }
    if (peers.get(slot) !== peer) return;
    const { type, sdp } = connection.localDescription;
    signal({ type: 'signal', to: slot, description: { type, sdp } });
  }

  async function offer(slot) {
    let peer;
    try {
      peer = createPeer(slot);
      bindChannel(peer, peer.connection.createDataChannel('port-sable-teams'));
      await shareDescription(peer, await peer.connection.createOffer());
    } catch {
      if (peer) peerFailed(peer);
      else signal({ type: 'remove', to: slot });
    }
  }

  async function receiveDescription({ slot, description }) {
    let peer = peers.get(slot);
    try {
      if (isHost()) {
        if (peer && description?.type === 'answer') await peer.connection.setRemoteDescription(description);
      } else if (slot === room.host && description?.type === 'offer' && !peer) {
        peer = createPeer(slot);
        peer.connection.addEventListener('datachannel', ({ channel }) => bindChannel(peer, channel));
        await peer.connection.setRemoteDescription(description);
        await shareDescription(peer, await peer.connection.createAnswer());
      }
    } catch {
      if (peer) peerFailed(peer);
      else close('Could not start a peer connection in this browser.');
    }
  }

  function receive(packet) {
    if (!room) {
      if (packet?.type !== 'room' || !validSlot(packet.slot) || !validSlot(packet.host)) return;
      if (getMode() === 'zombie-multiplayer' && packet.mode !== 'zombie-multiplayer') {
        close('This room server does not support Zombie Multiplayer. Update the room server and try again.');
        return;
      }
      room = packet;
      input.value = room.id;
      if (isHost()) {
        ready = true;
        onReady('host', room.slot);
      }
      showRoom();
      return;
    }
    if (packet?.type === 'roster') {
      roster = packet.slots;
      showRoom();
    } else if (packet?.type === 'guest-joined' && isHost()) {
      offer(packet.slot);
    } else if (packet?.type === 'guest-left' && isHost()) {
      const peer = peers.get(packet.slot);
      if (peer) {
        disposePeer(peer);
        if (peer.connected) onPeerLeave(peer.slot);
      }
    } else if (packet?.type === 'signal') receiveDescription(packet);
  }

  function enter(type) {
    if (socket) return;
    const id = input.value.trim().toUpperCase();
    if (type === 'join' && (id.length !== ROOM_ID_LENGTH || !/^[A-Z0-9]+$/.test(id))) {
      show(`Enter the ${ROOM_ID_LENGTH}-character room ID.`);
      return;
    }
    let connection;
    try {
      connection = new WebSocket(getRoomEndpoint());
    } catch (error) {
      show(error.message);
      return;
    }
    socket = connection;
    const mode = getMode();
    const request = { type, room: id, mode, team: mode === 'pvp' ? teamSelect.value : 'Any',
      listed: visibility.value === 'public', debug: rulesSelect.value === 'outbreak-debug' };
    show('Contacting the room server…');
    let opened = false;
    connection.addEventListener('open', () => {
      opened = true;
      if (socket === connection) signal(request);
    });
    connection.addEventListener('message', ({ data }) => {
      if (socket !== connection) return;
      let packet;
      try { packet = JSON.parse(data); } catch { return; }
      receive(packet);
    });
    connection.addEventListener('close', ({ reason }) => {
      if (socket !== connection) return;
      const fallback = roomServerUrl ? 'Cannot reach the PvP room server. Check the server URL and allowed game origin.' :
        'No PvP room server responded. For a static deployment, set VITE_PVP_ROOM_SERVER_URL and rebuild.';
      close(reason || (opened ? 'Room server disconnected. Create or join the room again.' : fallback));
    });
  }

  hostButton.addEventListener('click', () => enter('create'));
  joinButton.addEventListener('click', () => enter('join'));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !joinButton.disabled) enter('join');
  });
  copyButton.addEventListener('click', async () => {
    if (!room) return;
    try { await navigator.clipboard.writeText(room.id); }
    catch { input.select(); }
  });
  leaveButton.addEventListener('click', () => close());
  show('No room joined.');

  return {
    close, browse,
    finish() { if (isHost()) signal({ type: 'finished' }); },
    send(packet) {
      const text = JSON.stringify(packet);
      for (const { channel } of peers.values()) {
        if (channel?.readyState === 'open' && (packet.type !== 'state' || channel.bufferedAmount < 128000)) {
          channel.send(text);
        }
      }
    },
  };
}
