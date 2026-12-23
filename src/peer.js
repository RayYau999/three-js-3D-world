import { MATCH_SIZE, teamForSlot } from './duel.js';

function parseCode(text, type) {
  const code = JSON.parse(text.trim());
  if (code?.type !== type || typeof code.sdp !== 'string' || !code.sdp.startsWith('v=0') ||
    !Number.isInteger(code.slot) || code.slot < 1 || code.slot >= MATCH_SIZE) {
    throw new Error(`Paste a valid Port Sable ${type === 'offer' ? 'invite' : 'reply'} code.`);
  }
  return code;
}

export function createPeerLobby(root, { onConnect, onDisconnect, onMessage }) {
  const element = (name) => root.querySelector(`#pvp-${name}`);
  const hostButton = element('host');
  const joinButton = element('join');
  const connectButton = element('connect');
  const leaveButton = element('leave');
  const copyButton = element('copy');
  const input = element('input');
  const output = element('output');
  const status = element('status');
  const peers = new Map();
  let pending = null;
  let role = null;

  function connectedCount() {
    return [...peers.values()].filter((peer) => peer.connected).length;
  }

  function refresh(message) {
    hostButton.disabled = role === 'guest' || Boolean(pending) || peers.size >= MATCH_SIZE - 1;
    joinButton.disabled = role !== null;
    connectButton.disabled = role !== 'host' || !pending?.canAccept;
    leaveButton.disabled = role === null;
    copyButton.disabled = !output.value;
    const count = role === 'host' ? ` (${1 + connectedCount()}/${MATCH_SIZE} connected)` : '';
    status.textContent = `${message}${count}`;
  }

  function drop(peer, message) {
    if (peers.get(peer.slot) !== peer) return;
    const previousRole = role;
    peers.delete(peer.slot);
    if (pending === peer) {
      pending = null;
      output.value = '';
    }
    if (peers.size === 0) role = null;
    peer.channel?.close();
    peer.connection.close();
    refresh(message);
    if (peer.connected) onDisconnect(previousRole, peer.slot, connectedCount());
  }

  function close() {
    const previousRole = role;
    const wasConnected = connectedCount() > 0;
    const previousPeers = [...peers.values()];
    peers.clear();
    pending = role = null;
    for (const peer of previousPeers) {
      peer.channel?.close();
      peer.connection.close();
    }
    output.value = '';
    refresh('No peer connected.');
    if (wasConnected) onDisconnect(previousRole, null, 0);
  }

  function bindChannel(peer, channel) {
    if (peers.get(peer.slot) !== peer) return;
    peer.channel = channel;
    channel.addEventListener('open', () => {
      if (peers.get(peer.slot) !== peer) return;
      peer.connected = true;
      pending = null;
      output.value = '';
      input.value = '';
      if (role === 'host') {
        refresh(connectedCount() === MATCH_SIZE - 1 ? 'Match full. All players can enter.' :
          'Player connected. Create another invite or enter the match.');
      } else {
        refresh(`Connected to the host. You are on ${teamForSlot(peer.slot)} Team.`);
      }
      onConnect(role, peer.slot);
    });
    channel.addEventListener('message', ({ data }) => {
      if (peers.get(peer.slot) !== peer || typeof data !== 'string' || data.length > 24000) return;
      let packet;
      try { packet = JSON.parse(data); } catch { return; }
      onMessage(packet, peer.slot);
    });
    channel.addEventListener('close', () => drop(peer, 'A player disconnected.'));
  }

  function start(nextRole, slot) {
    const connection = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const peer = { slot, connection, channel: null, connected: false, canAccept: false };
    peers.set(slot, peer);
    pending = peer;
    role = nextRole;
    output.value = '';
    refresh('Gathering connection options…');
    connection.addEventListener('connectionstatechange', () => {
      if (connection.connectionState === 'failed') drop(peer, 'Direct connection failed. Try another network.');
    });
    return peer;
  }

  async function share(peer, description, message) {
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
          if (connection.iceGatheringState === 'complete') finish();
        }
        connection.addEventListener('icegatheringstatechange', changed);
      });
    }
    if (pending !== peer || peer.connected) return;
    const { type, sdp } = connection.localDescription;
    output.value = JSON.stringify({ type, sdp, slot });
    peer.canAccept = role === 'host';
    refresh(message);
  }

  hostButton.addEventListener('click', async () => {
    if (hostButton.disabled) return;
    const slot = [1, 2, 3].find((candidate) => !peers.has(candidate));
    let peer;
    try {
      peer = start('host', slot);
      bindChannel(peer, peer.connection.createDataChannel('port-sable-teams'));
      await share(peer, await peer.connection.createOffer(), `Send the ${teamForSlot(slot)} Team invite, then paste that player's reply.`);
    } catch (error) {
      if (peer) drop(peer, error.message);
      else refresh(error.message);
    }
  });

  joinButton.addEventListener('click', async () => {
    if (joinButton.disabled) return;
    let peer;
    try {
      const { slot, type, sdp } = parseCode(input.value, 'offer');
      peer = start('guest', slot);
      peer.connection.addEventListener('datachannel', ({ channel }) => bindChannel(peer, channel));
      await peer.connection.setRemoteDescription({ type, sdp });
      await share(peer, await peer.connection.createAnswer(), 'Send this reply to the host and wait for them to accept it.');
    } catch (error) {
      const message = error instanceof SyntaxError ? 'Paste the complete invite code first.' : error.message;
      if (peer) drop(peer, message);
      else refresh(message);
    }
  });

  connectButton.addEventListener('click', async () => {
    const peer = pending;
    if (!peer?.canAccept) return;
    try {
      const { type, sdp, slot } = parseCode(input.value, 'answer');
      if (slot !== peer.slot) throw new Error('This reply is for a different invite.');
      peer.canAccept = false;
      refresh('Connecting to the guest…');
      await peer.connection.setRemoteDescription({ type, sdp });
    } catch (error) {
      if (pending !== peer) return;
      peer.canAccept = true;
      refresh(error instanceof SyntaxError ? 'Paste the complete reply code first.' : error.message);
    }
  });

  copyButton.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(output.value); }
    catch { output.select(); }
  });
  leaveButton.addEventListener('click', close);

  return {
    close,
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
