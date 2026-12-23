function parseCode(text, type) {
  const code = JSON.parse(text.trim());
  if (code?.type !== type || typeof code.sdp !== 'string' || !code.sdp.startsWith('v=0')) {
    throw new Error(`Paste a valid ${type === 'offer' ? 'invite' : 'reply'} code.`);
  }
  return { type, sdp: code.sdp };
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
  let connection = null;
  let channel = null;
  let role = null;
  let connected = false;

  function close(message) {
    const wasConnected = connected;
    connected = false;
    const oldChannel = channel;
    const oldConnection = connection;
    channel = connection = role = null;
    oldChannel?.close();
    oldConnection?.close();
    hostButton.disabled = joinButton.disabled = false;
    connectButton.disabled = leaveButton.disabled = copyButton.disabled = true;
    output.value = '';
    status.textContent = message;
    if (wasConnected) onDisconnect();
  }

  function bindChannel(session, dataChannel) {
    channel = dataChannel;
    dataChannel.addEventListener('open', () => {
      if (connection !== session) return;
      connected = true;
      connectButton.disabled = true;
      status.textContent = `Connected as ${role}. Both players can enter the duel.`;
      onConnect(role);
    });
    dataChannel.addEventListener('message', ({ data }) => {
      if (connection !== session || typeof data !== 'string' || data.length > 24000) return;
      let packet;
      try { packet = JSON.parse(data); } catch { return; }
      onMessage(packet);
    });
    dataChannel.addEventListener('close', () => {
      if (connection === session) close('The peer left. You can play solo or start another duel.');
    });
  }

  function start(nextRole) {
    const session = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    connection = session;
    role = nextRole;
    hostButton.disabled = joinButton.disabled = true;
    leaveButton.disabled = false;
    status.textContent = 'Gathering connection options…';
    session.addEventListener('connectionstatechange', () => {
      if (connection === session && session.connectionState === 'failed') {
        close('Direct connection failed. Try another network or allow WebRTC.');
      }
    });
    return session;
  }

  async function share(session, description, message) {
    await session.setLocalDescription(description);
    if (session.iceGatheringState !== 'complete') {
      await new Promise((resolve) => {
        const timer = setTimeout(finish, 6500);
        function finish() {
          clearTimeout(timer);
          session.removeEventListener('icegatheringstatechange', changed);
          resolve();
        }
        function changed() {
          if (session.iceGatheringState === 'complete') finish();
        }
        session.addEventListener('icegatheringstatechange', changed);
      });
    }
    if (connection !== session || connected) return;
    output.value = JSON.stringify(session.localDescription);
    copyButton.disabled = false;
    connectButton.disabled = role !== 'host';
    status.textContent = message;
  }

  hostButton.addEventListener('click', async () => {
    let session;
    try {
      session = start('host');
      bindChannel(session, session.createDataChannel('port-sable-duel'));
      await share(session, await session.createOffer(), 'Send the invite to your friend, then paste their reply and choose Accept reply.');
    } catch (error) {
      if (!session || connection === session) close(error.message);
    }
  });

  joinButton.addEventListener('click', async () => {
    let session;
    try {
      const offer = parseCode(input.value, 'offer');
      session = start('guest');
      session.addEventListener('datachannel', ({ channel: remote }) => {
        if (connection === session) bindChannel(session, remote);
      });
      await session.setRemoteDescription(offer);
      await share(session, await session.createAnswer(), 'Send this reply to the host and wait for them to accept it.');
    } catch (error) {
      if (!session || connection === session) close(error instanceof SyntaxError ? 'Paste the complete invite code first.' : error.message);
    }
  });

  connectButton.addEventListener('click', async () => {
    const session = connection;
    try {
      const answer = parseCode(input.value, 'answer');
      connectButton.disabled = true;
      await session.setRemoteDescription(answer);
      if (connection === session && !connected) status.textContent = 'Connecting to the guest…';
    } catch (error) {
      if (connection !== session) return;
      connectButton.disabled = false;
      status.textContent = error instanceof SyntaxError ? 'Paste the complete reply code first.' : error.message;
    }
  });
  copyButton.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(output.value); }
    catch { output.select(); }
  });
  leaveButton.addEventListener('click', () => close('No peer connected.'));

  return {
    close() { close('No peer connected.'); },
    send(packet) {
      if (channel?.readyState !== 'open') return;
      if (packet.type === 'state' && channel.bufferedAmount >= 128000) return;
      channel.send(JSON.stringify(packet));
    },
  };
}
