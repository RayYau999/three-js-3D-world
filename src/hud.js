import * as THREE from 'three';
import { clamp, distance } from './geometry.js';
import { district, streetName, STREETS, ROAD, EDGE, GARAGE } from './city.js';
import { cars } from './models.js';
import { createPeerLobby } from './peer.js';
import { MATCH_SIZE, ROOM_ID_LENGTH } from './teams.js';
import { routes, stations } from './skyline.js';

const teamColors = { Blue: '#78b9ff', Red: '#f58a7f' };
const isRoomMode = (mode) => mode === 'pvp' || mode === 'zombie-multiplayer';

const paths = {
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 6.5v5.8l3.8 2.2"/>',
  wallet: '<rect x="3" y="6" width="17" height="13" rx="2"/><path d="M4 6.5 16 3.8v2.5m4 4.5h-5v4h5"/>',
  star: '<path d="m12 2.7 2.75 5.57 6.15.89-4.45 4.34 1.05 6.13L12 16.74l-5.5 2.89 1.05-6.13L3.1 9.16l6.15-.89Z"/>',
  heart:
    '<path d="M20.1 5.8a4.9 4.9 0 0 0-7 .1L12 7l-1.1-1.1a4.95 4.95 0 0 0-7 7L12 21l8.1-8.1a5 5 0 0 0 0-7.1Z"/>',
  case: '<rect x="3" y="7.5" width="18" height="13" rx="2"/><path d="M8.2 7.5V5c0-.7.5-1.2 1.2-1.2h5.2c.7 0 1.2.5 1.2 1.2v2.5M3 12c4.5 2.4 13.5 2.4 18 0m-9-.2v3"/>',
  pin: '<path d="M19.2 10.1C19.2 15.4 12 21 12 21S4.8 15.4 4.8 10.1a7.2 7.2 0 1 1 14.4 0Z"/><circle cx="12" cy="10" r="2.4"/>',
  car: '<path d="m3 13 1.6-1.9 2.2-4.5h9.1l3 4.5L21 13v4h-2.7m-12.4 0H3m5.8 0h6.4M5 11.1h13.8"/><circle cx="7.4" cy="16.9" r="1.7"/><circle cx="16.7" cy="16.9" r="1.7"/>',
  walk: '<circle cx="13.5" cy="4.7" r="1.9"/><path d="m5 13.6 3.9-2 2-4 3.3 1 1.5 3.6 3.8 1.3M12.1 9l-1.2 6 3.8 3.1 1 3.2m-5.4-7.6-2.1 4.8-2.4 2.6"/>',
  sound: '<path d="M4 10h3.5L12 6v12l-4.5-4H4zM15 9a4 4 0 0 1 0 6m2.8-8.7a7.5 7.5 0 0 1 0 11.4"/>',
  mute: '<path d="M4 10h3.5L12 6v12l-4.5-4H4zM16 9l5 6m0-6-5 6"/>',
  map: '<path d="m3 5.8 6-2.4 6 2.4 6-2.4v14.8l-6 2.4-6-2.4-6 2.4zm6-2.4v14.8m6-12.4v14.8"/>',
  pause: '<path d="M8.3 5.2v13.6M15.7 5.2v13.6" stroke-width="3.4"/>',
  play: '<path d="m8 4 11 8-11 8z"/>',
  controls:
    '<rect x="2.5" y="5.5" width="19" height="13" rx="2"/><path d="M6 9h1m2.5 0h1m2.5 0h1m2.5 0h1M6 12h1m2.5 0h1m2.5 0h1m2.5 0h1M8 15h8"/>',
  cross: '<path d="m6 6 12 12M18 6 6 18"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.6 8.3-2.1 5.1-5.1 2.2 2.1-5.1z"/>',
  radio: '<path d="M4 9h16v11H4zM5 9l13-6m-5 10h4m-4 3h4"/><circle cx="8" cy="14.5" r="2.1"/>',
  flag: '<path d="M5.5 21V4m.3 1.2c4.5-4.6 8.1 3.2 14-.7v10c-5.9 3.9-9.5-3.9-14 .7"/>',
  garage: '<path d="m2.5 10.2 9.5-7 9.5 7M4.6 9v11h14.8V9m-11 11v-7.7h7.2V20m-7.2-4h7.2"/>',
  reset: '<path d="M3.5 5.5v5.2h5.2M4.5 10a8 8 0 1 1 .8 7.1"/>',
};
const icon = (name, size = 18) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
const logo =
  '<svg class="brand-mark" width="39" height="34" viewBox="0 0 44 36" aria-hidden="true"><path fill="currentColor" d="M0 31 18.8 4.5h8.0L8 31zm13.3 0L32.1 4.5h8L21.3 31zm13.5 0 10.7-15.1L42 31z"/></svg>';
const brand = `<div class="brand-line">${logo}<strong>AFTERDARK</strong></div>`;
const get = (id) => document.getElementById(id);
const meters = (d) => (d >= 1000 ? `${(d / 1000).toFixed(1)} KM` : `${Math.round(d)} M`);
const cash = (n) => '$' + n.toLocaleString('en-US');

function fittedCanvas(canvas) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    ratio = Math.min(devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const c = canvas.getContext('2d');
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, w, h);
  return { c, w, h };
}
const basemaps = new WeakMap();
function basemap(city) {
  if (basemaps.has(city)) return basemaps.get(city);
  const tile = document.createElement('canvas');
  tile.width = tile.height = 1536;
  const c = tile.getContext('2d');
  c.scale(2, 2);
  c.translate(384, 384);
  c.fillStyle = '#324a52';
  c.fillRect(-384, -384, 768, 768);
  c.strokeStyle = '#54707a55';
  c.lineWidth = 0.5;
  for (let i = 0; i < 130; i++) {
    const x = -370 + ((i * 37) % 140),
      z = -380 + ((i * 53) % 760);
    c.beginPath();
    c.moveTo(x, z);
    c.lineTo(x + 3 + (i % 11), z);
    c.stroke();
  }
  c.fillStyle = '#505f5c';
  c.fillRect(-227, -384, 611, 768);
  for (let x = -215; x < 384; x += 48)
    for (let z = -377; z < 384; z += 48) {
      c.fillStyle = '#465451';
      c.fillRect(x + 5, z + 4, 38, 38);
      c.strokeStyle = '#64726b';
      c.lineWidth = 0.6;
      c.strokeRect(x + 5, z + 4, 38, 38);
    }
  c.fillStyle = '#68726a';
  c.fillRect(-EDGE - 11, -EDGE - 11, EDGE * 2 + 22, EDGE * 2 + 22);
  for (const z of [-150, -72, 25, 142]) {
    c.fillStyle = '#73807b';
    c.fillRect(-254, z - 8, 28, 16);
    c.fillStyle = '#505e61';
    c.fillRect(-251, z - 1.6, 22, 3.2);
  }
  c.fillStyle = '#7d8580';
  c.fillRect(-384, -252, 695, 8);
  c.fillStyle = '#4b595c';
  c.fillRect(-384, -250, 695, 4);
  c.strokeStyle = '#52635b';
  c.lineWidth = 0.8;
  c.setLineDash([2, 4]);
  c.beginPath();
  c.moveTo(-384, -247.5);
  c.lineTo(311, -247.5);
  c.stroke();
  c.setLineDash([]);
  for (const p of city.parks) {
    c.fillStyle = '#526f5e';
    c.fillRect(p.x - p.w / 2, p.z - p.d / 2, p.w, p.d);
    c.fillStyle = '#7f8973';
    c.fillRect(p.x - 1.3, p.z - p.d / 2, 2.6, p.d);
    c.fillRect(p.x - p.w / 2, p.z - 1.3, p.w, 2.6);
    for (const dx of [-13, 13])
      for (const dz of [-13, 13]) {
        c.fillStyle = '#426050';
        c.beginPath();
        c.arc(p.x + dx, p.z + dz, 4, 0, Math.PI * 2);
        c.fill();
      }
  }
  const roofs = ['#73776d', '#858477', '#727b76', '#84847a', '#6d7873'];
  city.blocks.forEach((b, i) => {
    c.fillStyle = '#4b5955';
    c.fillRect(b.x0 + 1, b.z0 + 1.4, b.w, b.d);
    c.fillStyle = b.w === 13.2 ? '#8a7b6e' : roofs[i % roofs.length];
    c.fillRect(b.x0, b.z0, b.w, b.d);
    c.strokeStyle = '#a1a195';
    c.lineWidth = 0.48;
    c.strokeRect(b.x0 + 0.3, b.z0 + 0.3, b.w - 0.6, b.d - 0.6);
    if (b.w > 14 && b.d > 8) {
      c.fillStyle = '#63706a';
      c.fillRect(b.x - b.w * 0.19, b.z - b.d * 0.15, b.w * 0.3, b.d * 0.18);
      c.fillStyle = '#929488';
      c.fillRect(b.x + b.w * 0.19, b.z + b.d * 0.23, 2.3, 1.8);
    }
  });
  c.strokeStyle = '#a1a697';
  c.lineWidth = ROAD * 1.88;
  c.beginPath();
  for (const n of STREETS) {
    c.moveTo(n, -EDGE - 6);
    c.lineTo(n, EDGE + 6);
    c.moveTo(-EDGE - 6, n);
    c.lineTo(EDGE + 6, n);
  }
  c.stroke();
  c.strokeStyle = '#324044';
  c.lineWidth = ROAD * 1.69;
  c.stroke();
  c.strokeStyle = '#67746e';
  c.lineWidth = 0.59;
  c.setLineDash([3.5, 4.0]);
  c.stroke();
  c.setLineDash([]);
  basemaps.set(city, tile);
  return tile;
}
function mapPaint(canvas, game, full) {
  const { c, w, h } = fittedCanvas(canvas);
  if (!w || !h) return;
  const scale = full ? Math.min((w - 24) / 484, (h - 18) / 482) : w / 229,
    origin = full ? { x: -7, z: 0 } : game.pos;
  const ox = w / 2 - origin.x * scale,
    oy = h * (full ? 0.5 : 0.59) - origin.z * scale;
  const point = (x, z) => [ox + x * scale, oy + z * scale];
  c.fillStyle = '#2e444c';
  c.fillRect(0, 0, w, h);
  c.save();
  c.translate(ox, oy);
  c.scale(scale, scale);
  c.drawImage(basemap(game.city), -384, -384, 768, 768);
  c.beginPath();
  for (const p of game.city.railway.path) c.lineTo(p.x, p.z);
  c.closePath();
  c.lineWidth = (full ? 3.5 : 2) / scale;
  c.strokeStyle = '#153942';
  c.stroke();
  c.lineWidth = (full ? 1.95 : 1.15) / scale;
  c.strokeStyle = '#6cddd4';
  c.stroke();
  c.strokeStyle = game.waypoint ? '#99dccb' : '#f3bb64';
  c.lineWidth = full ? 2.45 / scale : 2.6 / scale;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  if ((!game.duel || game.mission) && game.route.length) {
    c.beginPath();
    game.route.forEach((p, i) => {
      if (!i) c.moveTo(p.x, p.z);
      else c.lineTo(p.x, p.z);
    });
    c.stroke();
  }
  c.restore();
  const marker = (p, color, symbol, pin = false) => {
    let [x, y] = point(p.x, p.z);
    const s = full ? 6.2 : 5.1;
    if (pin && !full) {
      x = clamp(x, 9, w - 9);
      y = clamp(y, 9, h - 9);
    } else if (x < -9 || x > w + 9 || y < -9 || y > h + 9) return;
    c.save();
    c.translate(x, y);
    c.rotate(Math.PI / 4);
    c.fillStyle = '#202a2d';
    c.fillRect(-s - 1.2, -s - 1.2, s * 2 + 2.4, s * 2 + 2.4);
    c.fillStyle = color;
    c.fillRect(-s, -s, s * 2, s * 2);
    c.rotate(-Math.PI / 4);
    c.fillStyle = '#2d302b';
    c.font = `bold ${full ? 10 : 9}px Arial`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(symbol, 0, 0.4);
    c.restore();
  };
  for (const train of game.skytrain.trains) {
    const { x, z, yaw } = train.cars[1].pose;
    c.save();
    c.translate(...point(x, z));
    c.rotate(-yaw);
    c.fillStyle = '#b7fff6';
    c.strokeStyle = '#143239';
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(-3, -6); c.lineTo(3, -6); c.lineTo(3, 3); c.lineTo(0, 7); c.lineTo(-3, 3);
    c.closePath(); c.fill(); c.stroke();
    c.restore();
  }
  stations.forEach((station, i) => {
    marker(station, '#90eee4', full ? String(i + 1) : 'S');
    if (!full) return;
    const [x, y] = point(station.x, station.z);
    c.save();
    c.textAlign = 'center';
    c.fillStyle = '#11272de8';
    c.fillRect(x - 36, y - 24, 72, 14);
    c.fillRect(x - 33, y + 9, 66, 13);
    c.fillStyle = '#b7fff4';
    c.font = '700 11px Barlow, sans-serif';
    c.fillText(station.name, x, y - 13, 68);
    const times = routes.map((route) => game.skytrain.arrival(i, route));
    c.font = '600 10px Barlow, sans-serif';
    c.fillText(`↻ ${times[0] ? times[0] + 's' : 'NOW'}  ↺ ${times[1] ? times[1] + 's' : 'NOW'}`, x, y + 18);
    c.restore();
  });
  if (game.practice) {
    marker(game.practice.target, '#71efdb', '◎', true);
  } else if (game.mission) {
    const { objective, phase, boss, round } = game.mission;
    if ((phase === 'hold' || phase === 'arrival') && round < 5) {
      const half = game.mission.halfSize;
      const [x, y] = point(objective.x - half, objective.z - half);
      c.strokeStyle = '#ffbe74';
      c.fillStyle = '#e9ac5b33';
      c.fillRect(x, y, half * 2 * scale, half * 2 * scale);
      c.strokeRect(x, y, half * 2 * scale, half * 2 * scale);
    }
    marker(objective, '#ffbf6e', phase === 'board' ? 'H' : '•', true);
    if (!game.duel) for (const car of game.vehicles) if (car !== game.car && car.hp > 0) marker(car, '#90d9c6', 'C');
    if (game.duel?.transport) {
      const [x, z] = game.duel.transport;
      marker({ x, z }, '#90d9c6', 'C', true);
    }
    if (boss?.hp > 0) marker(boss, '#ff766d', '!');
  } else if (!game.duel) {
    marker(GARAGE, '#8dcfc0', 'G');
    marker(game.objective, '#f9be64', '•', !game.waypoint);
    if (game.waypoint) marker(game.waypoint, '#92ded0', '×', true);
  } else if (game.duel.heist) {
    for (const { position, color, label } of game.duel.heist.markers) marker(position, color, label, true);
  }
  for (const car of game.duel ? [] : game.vehicles) {
    if (car.mode !== 'police' || car.hp <= 0) continue;
    const [x, y] = point(car.x, car.z);
    c.fillStyle = Math.floor(game.time * 3) % 2 ? '#f48c83' : '#82bce8';
    c.beginPath();
    c.arc(x, y, 3.2, 0, Math.PI * 2);
    c.fill();
  }
  const playerMarker = (pose, color) => {
    const [px, py] = point(pose.x, pose.z);
    if (px < -8 || py < -8 || px > w + 8 || py > h + 8) return;
    c.save();
    c.translate(px, py);
    c.rotate(pose.h);
    c.shadowBlur = 4;
    c.shadowColor = '#141c22';
    c.fillStyle = color;
    c.strokeStyle = '#202b2c';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, -8);
    c.lineTo(6, 7);
    c.lineTo(0, 4.2);
    c.lineTo(-6, 7);
    c.closePath();
    c.stroke();
    c.fill();
    c.restore();
  };
  if (game.duel) {
    for (const player of game.duel.mapPlayers) playerMarker(player, teamColors[player.team]);
  }
  playerMarker(game.pos, '#f7f1df');
  if (!full) {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(9,16,19,.20)');
    g.addColorStop(0.24, 'rgba(9,16,19,0)');
    g.addColorStop(0.86, 'rgba(9,16,19,0)');
    g.addColorStop(1, 'rgba(9,16,19,.25)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  return (x, y) => ({ x: clamp((x - ox) / scale, -EDGE, EDGE), z: clamp((y - oy) / scale, -EDGE, EDGE) });
}

export class HUD {
  constructor(game) {
    this.game = game;
    this.root = get('hud');
    this.overlay = get('overlay');
    this.last = {};
    this.elapsed = 1;
    this.menuReturn = '';
    this.noticeTimer = 0;
    this.root.innerHTML = `<div class="wash top-wash"></div><div class="wash bottom-wash"></div>
      <header class="identity">${brand}<div class="brand-sub"><span>PORT SABLE</span><i></i> <b id="play-label">FREE ROAM</b></div></header>
      <div class="compass-hud"><canvas id="compass"></canvas><i></i></div>
      <div id="player-hp" role="meter" aria-label="Player health" aria-valuemin="0" aria-valuemax="100">
        ${icon('heart', 14)}<div class="hp-track"><i id="hp-fill"></i></div><b id="hp-count">100</b>
      </div>
      <aside id="dispatch" hidden role="status"><strong>${icon('radio', 15)} CAPT. VALE &nbsp; / &nbsp; CH 05</strong><p id="dispatch-text"></p></aside>
      <section class="status glass-panel" aria-label="Player status"><div class="status-main"><span class="time">${icon('clock', 15)} <b id="time">20:48</b></span><i></i><span class="cash">${icon('wallet', 15)} <b id="cash">$1,250</b></span></div>
        <div class="status-sub"><span class="vitals">${icon('heart', 12)}<b id="health">100</b></span><div class="heat"><span id="heat-label">HEAT</span><span id="stars">${Array.from({ length: 5 }, () => icon('star', 13)).join('')}</span></div></div></section>
      <section class="job-card"><div class="job-top"><span class="job-emblem">${icon('case', 13)}</span><strong id="job-label">STREET JOB</strong><i></i><span id="job-num">01</span></div><h1 id="job-name">Night Courier</h1><p id="job-text"></p><div class="job-range"><b class="tiny-diamond"></b><span id="job-range"></span></div></section>
      <div id="destination" aria-hidden="true"><div class="dest-diamond">${icon('case', 15)}</div><span id="dest-dist"></span><i></i></div>
      <aside id="match-progress" role="status" hidden><b id="match-label"></b><span id="match-detail"></span><i><em id="match-fill"></em></i></aside>
      <span id="grapple-status" hidden></span>
      <aside class="radar-block"><button id="radar-button" class="radar" data-action="map" title="Open city map (M)" aria-label="Open city map"><canvas id="radar"></canvas><span class="radar-n">N</span><span class="radar-key">M</span><span class="radar-corner"></span></button>
      <div class="location">${icon('pin', 22)}<div><strong id="district">Old Quarter</strong><span id="street">Marlow Avenue</span></div></div></aside>
      <div id="context" hidden></div><nav class="quick-bar" aria-label="Game shortcuts"><button data-action="help" title="Show all controls"><kbd id="move-key">WASD</kbd><span id="move-label">Drive</span></button><button data-action="interact"><kbd>F</kbd><span id="interact-label">Exit car</span></button><button id="attack-hint" data-action="touch-attack" hidden><kbd>LMB</kbd><span>Fire</span></button><button id="equip-hint" data-action="equip" hidden><kbd>RMB</kbd><span>Grapple</span></button><button data-action="map"><kbd>M</kbd><span>Map</span></button><button data-action="pause"><kbd>ESC</kbd><span>Pause</span></button></nav>
      <section id="telemetry" class="telemetry" aria-label="Vehicle telemetry">
        <div class="vehicle-name"><span id="vehicle-icon">${icon('car', 17)}</span><span id="vehicle-name">VESPER GT</span><small id="condition" title="Vehicle condition"></small></div>
        <div class="speed-line"><b id="speed">000</b><div class="speed-unit"><em id="gear">N</em><span id="unit">KM/H</span></div></div>
        <div class="rev-bar">${'<i></i>'.repeat(18)}</div>
        <div class="rev-label"><span id="meter-label">ENGINE</span><span id="meter-value">IDLE</span></div>
      </section>
      <div id="notice" role="status" aria-live="polite"></div><div id="aim-reticle" hidden aria-hidden="true"></div><div id="ammo-readout" hidden><div class="ammo-line"><b id="ammo-count">50</b><span id="ammo-spare" aria-label="Magazine capacity">/ 50</span></div><em id="ammo-hint">R · RELOAD</em><div class="ammo-bar"><i id="ammo-bar-fill"></i></div></div><div id="flash"></div>
      <div class="touch-controls"><div class="touch-pad"><button data-hold="KeyA" aria-label="Left">◀</button><button data-hold="KeyW" aria-label="Forward">▲</button><button data-hold="KeyD" aria-label="Right">▶</button><button data-hold="KeyS" aria-label="Back or brake">▼</button></div><div class="touch-actions"><button data-action="touch-f" id="touch-interact">Exit</button><button data-hold="KeyE" id="touch-heist" aria-label="Heist interaction" hidden>Use</button><button data-action="grenade" id="touch-grenade" aria-label="Throw grenade" hidden>Frag</button><button data-action="touch-attack" id="touch-attack">Horn</button><button data-action="touch-mode" id="touch-mode">View</button><button data-hold="Space" id="touch-space">Brake</button><button data-action="map" aria-label="City map">${icon('map', 16)}</button><button data-action="pause" aria-label="Pause game">${icon('pause', 16)}</button></div></div>`;
    this.root.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (el) this.click(el.dataset.action);
    });
    this.overlay.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (el) this.click(el.dataset.action);
    });
    this.root.insertAdjacentHTML('beforeend', `<div id="scope" hidden></div><div id="respawn" hidden></div>
      <div id="loadout" hidden><span id="weapon-label"></span>
        <div id="hook-charge" role="progressbar" aria-label="Next grapple charge" aria-valuemin="0" aria-valuemax="100" hidden><i></i></div>
      </div>`);
    const touchActions = this.root.querySelector('.touch-actions');
    touchActions.insertAdjacentHTML('beforeend', '<button id="touch-switch" data-action="equip" hidden>Swap</button><button id="touch-aim" hidden>Aim</button>');
    const aim = get('touch-aim');
    aim.onpointerdown = (event) => {
      aim.setPointerCapture(event.pointerId);
      game.hookHeld = game.hookRequested = true;
    };
    aim.onlostpointercapture = () => { game.hookHeld = game.hookRequested = false; };
    this.lobbyPanel = document.createElement('div');
    this.lobbyPanel.className = 'pvp-lobby';
    this.lobbyPanel.innerHTML = `
      <label class="play-mode-row" for="pvp-rules">Host rules <select id="pvp-rules">
         <option value="outbreak">Last Light</option><option value="outbreak-debug">Debug (5s)</option></select></label>
      <label class="play-mode-row" for="pvp-team">Team <select id="pvp-team">
        <option value="Any">Either team</option><option value="Blue">Blue · Civic Center</option>
        <option value="Red">Red · Ironworks</option></select></label>
      <div id="pvp-browser"><div class="pvp-actions"><button id="pvp-refresh">Refresh rooms</button></div>
        <div id="pvp-rooms" aria-live="polite"></div></div>
      <label class="play-mode-row" for="pvp-visibility">Host visibility <select id="pvp-visibility"><option value="public">Public</option><option value="private">Private · ID only</option></select></label>
      <label class="play-mode-row" for="pvp-input">Room ID <input id="pvp-input" type="text" placeholder="${ROOM_ID_LENGTH}-character ID"
        maxlength="${ROOM_ID_LENGTH}" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
      <div class="pvp-actions"><button id="pvp-host">Create room</button><button id="pvp-join">Join room</button>
        <button id="pvp-copy" disabled>Copy room ID</button><button id="pvp-leave" disabled>Leave room</button></div>
      <p id="pvp-status" role="status">No room joined.</p>`;
    this.lobby = createPeerLobby(this.lobbyPanel, {
      getMode: () => game.playMode,
      onReady: (role, slot) => {
        const rules = game.playMode === 'pvp' ? 'heist' : this.lobbyPanel.querySelector('#pvp-rules').value;
        game.startDuel(role, slot, this.lobby.send, rules);
        if (rules === 'heist') this.open('class');
        else if (role === 'host') this.open('settings');
        else this.close({ capturePointer: false });
      },
      onPeerJoin: (slot) => game.duel?.addPlayer(slot),
      onPeerLeave: (slot) => game.duel?.removePlayer(slot),
      onClose: () => {
        game.stopDuel();
        if (isRoomMode(game.playMode)) this.open('settings');
      },
      onMessage: (packet, slot) => {
        game.duel?.receive(packet, slot);
        if (packet?.type === 'input' && game.duel?.host && document.hidden) this.onBackgroundInput?.();
      },
    });
    this.overlay.addEventListener('change', (e) => {
      if (e.target.id !== 'play-mode') return;
      if (game.playMode === e.target.value) return;
      game.playMode = e.target.value;
      this.lobby.close();
      game.stopPractice();
      game.stopOutbreak();
      if (game.playMode === 'practice') game.startPractice();
      if (game.playMode === 'zombie' || game.playMode === 'zombie-debug') game.startOutbreak();
      this.renderMenu();
    });
    game.onEvacuated = () => { this.lobby.finish(); this.open('evacuated'); };
    game.onPracticeComplete = () => this.open('practice-complete');
    this.root.querySelectorAll('[data-hold]').forEach((el) => {
      let heldKey;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        game.sound.unlock();
        heldKey = el.id === 'touch-space' && !game.car ? 'KeyC' : el.dataset.hold;
        game.keys.add(heldKey);
        game.action(heldKey);
      });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'])
        el.addEventListener(ev, () => game.keys.delete(heldKey));
    });
    game.onNotice = ({ title, detail, type }) => {
      const n = get('notice');
      n.replaceChildren();
      const strong = document.createElement('strong');
      strong.textContent = title;
      n.append(strong);
      if (detail) {
        const s = document.createElement('span');
        s.textContent = detail;
        n.append(s);
      }
      n.className = `visible ${type}`;
      this.noticeTimer = 3.15;
    };
    game.onDamage = () => {
      const f = get('flash');
      f.classList.remove('hit');
      void f.offsetWidth;
      f.classList.add('hit');
    };
    this.starEls = [...get('stars').children];
    this.revEls = [...this.root.querySelectorAll('.rev-bar i')];
    this.project = new THREE.Vector3();
    this.update(1, true);
  }
  set(id, value) {
    value = String(value);
    if (this.last[id] !== value) {
      get(id).textContent = value;
      this.last[id] = value;
    }
  }
  click(action) {
    const g = this.game;
    g.sound.unlock();
    if (action === 'rifleman' || action === 'sniper') {
      g.duel.chooseClass(action === 'sniper');
      this.close();
      return;
    }
    if (action === 'retry-practice') {
      g.practice.restart();
      this.close();
      return;
    }
    if (action === 'free-roam' || action === 'replay') {
      if (g.practice) g.stopPractice();
      if (g.duel) {
        g.playMode = 'single';
        this.lobby.close();
        this.close();
        return;
      }
      g.stopOutbreak();
      if (action === 'replay') g.startOutbreak();
      else g.playMode = 'single';
      this.close();
      return;
    }
    if (['pause', 'map', 'help', 'settings'].includes(action)) {
      this.open(action);
      return;
    }
    if (action === 'close') {
      this.close();
      return;
    }
    if (action === 'back') {
      this.open('pause');
      return;
    }
    if (action === 'sound') {
      g.sound.toggle();
      g.save();
      this.renderMenu();
      return;
    }
    if (action === 'radio') {
      g.sound.radio = !g.sound.radio;
      g.save();
      this.renderMenu();
      return;
    }
    if (action === 'restart' && !g.duel) {
      this.close();
      g.restart();
      return;
    }
    if (action === 'clear-waypoint') {
      g.setWaypoint(null);
      this.renderMenu();
      return;
    }
    if (action === 'interact' || action === 'touch-f') g.action('KeyF');
    if (action === 'touch-attack') g.attack();
    if (action === 'equip') g.action('KeyQ');
    if (action === 'touch-mode') g.action(g.car ? 'KeyC' : 'Space');
    if (action === 'grenade') g.action('KeyG');
    get('scene').focus({ preventScroll: true });
    this.update(1, true);
  }
  open(mode) {
    const g = this.game;
    if (g.duel?.heist?.finished) mode = 'heist-complete';
    if (g.practice?.stage === 4) mode = 'practice-complete';
    if (g.mission?.phase === 'complete') mode = 'evacuated';
    if (g.menu === 'pause' && mode !== 'pause') this.menuReturn = 'pause';
    else if (!g.menu || mode === 'pause') this.menuReturn = '';
    g.menu = mode;
    g.paused = true;
    g.keys.clear();
    if (g.car === null) {
      g.firing = false;
      g.hookHeld = false;
      g.hookRequested = g.shotRequested = false;
      g.movement?.release();
    }
    if (document.pointerLockElement) {
      g.ignoreLockLoss = true;
      document.exitPointerLock?.();
    }
    this.root.inert = true;
    this.root.classList.add('behind-menu');
    this.overlay.hidden = false;
    this.renderMenu();
  }
  close({ capturePointer = true } = {}) {
    const g = this.game;
    if (g.duel?.needsClass) return this.open('class');
    g.menu = '';
    g.paused = false;
    g.keys.clear();
    this.menuReturn = '';
    this.overlay.hidden = true;
    this.overlay.replaceChildren();
    this.root.inert = false;
    this.root.classList.remove('behind-menu');
    this.update(0, true);
    const canvas = get('scene');
    canvas.focus({ preventScroll: true });
    if (capturePointer && g.car === null) {
      try {
        const request = canvas.requestPointerLock?.();
        request?.catch?.(() => {});
      } catch {
        /* drag to look if pointer lock is unavailable */
      }
    }
  }
  escape() {
    if (this.game.menu === 'class') return this.open('settings');
    if (['evacuated', 'practice-complete', 'heist-complete'].includes(this.game.menu)) return;
    if (!this.game.menu) this.open('pause');
    else if (this.menuReturn === 'pause') this.open('pause');
    else this.close();
  }
  renderMenu() {
    const g = this.game,
      button = (action, ic, label, end = '') =>
        `<button data-action="${action}" class="menu-row">${icon(ic, 19)}<span>${label}</span><small>${end}</small></button>`;
    const closeAction = this.menuReturn ? 'back' : 'close';
    const results = (unit) => `<div class="results">${g.duel.results.map(({ id, mine, points, team }) =>
      `<div><strong>${team} ${id + 1}${mine ? ' · YOU' : ''}</strong><span>${points} ${unit}</span></div>`).join('')}</div>`;
    if (g.menu === 'class') {
      const duel = g.duel;
      const card = (id, name, description, hooks) => `<button class="class-card" data-action="${id}">
        <strong>${name}</strong><span>${description}</span><b>${hooks}</b>
        <small>${duel.dead && duel.sniper === (id === 'sniper') ? 'Current class' : 'Select →'}</small></button>`;
      this.overlay.innerHTML = `<section class="menu-panel class-panel" role="dialog" aria-modal="true" aria-labelledby="class-title">
        <div class="overline"><i></i> CASH HEIST · ${duel.team.toUpperCase()} TEAM · ROOM <span id="class-room"></span></div>
        <h2 id="class-title">Choose your class<span>.</span></h2>
        <p class="menu-caption" id="class-timer">Select a loadout to deploy.</p>
        <div class="class-options">
          ${card('rifleman', 'Rifleman', 'Automatic rifle · 50 rounds', '2 grapple charges')}
          ${card('sniper', 'Sniper', 'Scoped rifle · 75 damage · 5 rounds', '1 grapple charge')}
        </div>
        <p class="help-note">1 · Primary &nbsp; 2 · Grapple &nbsp; 3 · Rocket &nbsp; Q · Switch<br>Hold RMB to scope or grapple. Each charge takes 8s.</p>
        ${button('settings', 'controls', 'Room settings', 'ESC')}</section>`;
      get('class-room').textContent = this.lobbyPanel.querySelector('#pvp-input').value;
      if (duel.dead) get('class-timer').textContent = `Respawn in ${Math.ceil(duel.dead)}s · Keep current class if no selection`;
    } else if (g.menu === 'heist-complete') {
      this.overlay.innerHTML = `<section class="menu-panel pause-panel" role="dialog" aria-label="Cash Heist results">
        <div class="overline"><i></i> CASH HEIST &nbsp; / &nbsp; FINAL SCORE</div>
        <h2>${g.duel.heist.result} wins<span>.</span></h2><p class="menu-caption">Blue &nbsp; ${g.duel.score} &nbsp; Red</p>
        ${results('banked')}<button class="primary-row" data-action="free-roam">Leave room ${icon('arrow', 18)}</button></section>`;
    } else if (g.menu === 'practice-complete') {
      this.overlay.innerHTML = `<section class="menu-panel pause-panel" role="dialog" aria-label="Practice results">
        <div class="overline"><i></i> OLD QUARTER &nbsp; / &nbsp; GRAPPLE RUN</div>
        <h2>${g.practice.time.toFixed(1)} seconds<span>.</span></h2><p class="menu-caption">${g.practice.time <= 60 ? 'Under the 60-second target!' : 'Route complete. Try to beat 60 seconds.'}</p>
        <button class="primary-row" data-action="retry-practice">Run again ${icon('arrow', 18)}</button>${button('free-roam', 'play', 'Free roam')}</section>`;
    } else if (g.menu === 'evacuated') {
      this.overlay.innerHTML = `<section class="menu-panel pause-panel" role="dialog" aria-label="Mission complete">
        <div class="overline"><i></i> OPERATION LAST LIGHT &nbsp; / &nbsp; 05 OF 05</div>
        <h2>Extracted<span>.</span></h2><p class="menu-caption">Five districts secured. ${g.mission.kills} infected down. The last ferry is clear of the bay.</p>
        ${g.duel ? results('infected down') : ''}<button class="primary-row" data-action="free-roam">Return to free roam ${icon('arrow', 18)}</button>
        ${g.duel ? '' : button('replay', 'play', 'Play again')}</section>`;
    } else if (g.menu === 'pause') {
      const modeName = g.practice ? 'GRAPPLE RUN' : g.mission ? 'LAST LIGHT' : g.duel ? 'CASH HEIST' : 'FREE ROAM';
      const restartLabel = g.practice ? 'Restart run' : g.outbreak ? 'Restart checkpoint' : 'Return to garage';
      this.overlay.innerHTML = `<section class="menu-panel pause-panel" role="dialog" aria-modal="true" aria-label="Pause menu"><div class="menu-brand">${brand}</div><div class="overline"><i></i> PORT SABLE &nbsp;/&nbsp; ${modeName}</div><h2>${g.duel ? 'Match menu' : 'Game paused'}<span>.</span></h2><p class="menu-caption">${g.duel ? 'The match continues while this menu is open.' : `${district(g.pos)} <b>·</b> ${streetName(g.pos)}`}</p><button class="primary-row" data-action="close">${icon('play', 17)} Resume game ${icon('arrow', 18)}</button><div class="menu-rows">${button('settings', 'controls', 'Settings', g.playMode.toUpperCase())}${button('map', 'map', 'City map', 'M')}${button('help', 'controls', 'Controls', '?')}${g.duel ? '' : button('restart', 'garage', restartLabel, '↗')}</div><div class="menu-foot">AFTERDARK <i></i> PORT SABLE CITY</div></section>`;
    } else if (g.menu === 'settings') {
      this.overlay.innerHTML = `<section class="menu-panel settings-panel" role="dialog" aria-modal="true" aria-label="Settings">
        <div class="dialog-head"><div><div class="overline"><i></i> GAME OPTIONS</div><h2>Settings<span>.</span></h2></div>
        <button class="icon-btn" data-action="${closeAction}" aria-label="Close settings">${icon('cross')}</button></div>
        <div class="menu-rows"><label class="play-mode-row" for="play-mode">Play mode <select id="play-mode">
        <option value="single" ${g.playMode === 'single' ? 'selected' : ''}>Single player</option>
        <option value="practice" ${g.playMode === 'practice' ? 'selected' : ''}>Grapple Run · 60s</option>
        <option value="zombie" ${g.playMode === 'zombie' ? 'selected' : ''}>Zombie · Last Light</option>
        <option value="zombie-debug" ${g.playMode === 'zombie-debug' ? 'selected' : ''}>Zombie · Debug (5s)</option>
        <option value="zombie-multiplayer" ${g.playMode === 'zombie-multiplayer' ? 'selected' : ''}>Zombie Multiplayer · 1–4</option>
        <option value="pvp" ${g.playMode === 'pvp' ? 'selected' : ''}>PvP · Cash Heist</option></select></label>
        ${button('sound', g.sound.muted ? 'mute' : 'sound', 'Game audio', g.sound.muted ? 'OFF' : 'ON')}
         ${button('radio', 'radio', 'Dusk FM · 98.6', g.sound.radio ? 'ON' : 'OFF')}</div>
        <div id="lobby-slot"></div>${g.duel ? `<button class="primary-row" data-action="close">${icon('play', 17)} Enter match ${icon('arrow', 18)}</button>` : ''}</section>`;
      if (isRoomMode(g.playMode)) {
        this.lobbyPanel.querySelector('label[for="pvp-rules"]').hidden = g.playMode === 'pvp';
        this.lobbyPanel.querySelector('label[for="pvp-team"]').hidden = g.playMode === 'zombie-multiplayer';
        get('lobby-slot').append(this.lobbyPanel);
        this.lobby.browse();
      }
      if (g.playMode === 'zombie-multiplayer') get('lobby-slot').insertAdjacentHTML('afterbegin',
        '<p class="help-note">Everyone starts on foot and plays on the same team. Clear each defense to unlock the convoy, then have the host press F to board together.</p>');
      if (g.playMode === 'pvp') get('lobby-slot').insertAdjacentHTML('afterbegin',
        '<p class="help-note">Hold E for 8s to unlock or bank. First to 3 deposits wins. Q cycles weapons: 1 gun, 2 grapple, 3 rockets. Hold RMB to scope or use the grapple, including towing. Each hook takes 8s to recharge. Street supplies drop once at 1:00.</p>');
      if (g.practice) get('lobby-slot').innerHTML = `<p class="help-note">Follow the teal rings: grapple to a fire escape, swing to Old Quarter station, ride one stop, then grapple onto the train roof. Aim for 60 seconds.</p>
        <button class="primary-row" data-action="close">${icon('play', 17)} Enter Grapple Run ${icon('arrow', 18)}</button>`;
      if (g.outbreak) get('lobby-slot').innerHTML = `<p class="help-note">${g.outbreak.debug
        ? 'Hold each amber square on foot for five seconds, then drive to the next. Bosses spawn, but defeating them is optional in Debug mode.'
        : 'Captain Vale needs five districts secured. Hold each amber square on foot for three minutes, then drive to the next. Press F to use a car or open a supply crate.'}</p>
        <button class="primary-row" data-action="close">${icon('play', 17)} Continue Last Light ${icon('arrow', 18)}</button>`;
    } else if (g.menu === 'help') {
      const row = (key, label) => `<div class="binding"><span>${label}</span><kbd>${key}</kbd></div>`;
      this.overlay.innerHTML = `<section class="menu-panel help-panel" role="dialog" aria-modal="true" aria-label="Game controls"><div class="dialog-head"><div><div class="overline"><i></i> FIELD MANUAL</div><h2>Controls<span>.</span></h2></div><button class="icon-btn" data-action="${closeAction}" aria-label="Close controls">${icon('cross')}</button></div><div class="bind-grid"><div><h3>${icon('car')} Driving</h3>${row('W / ↑', 'Accelerate')}${row('S / ↓', 'Brake / reverse')}${row('A D / ← →', 'Steer')}${row('SPACE', 'Handbrake')}${row('F', 'Exit vehicle')}${row('H / CLICK', 'Horn')}${row('C', 'Camera view')}${row('R', 'Toggle radio')}</div><div><h3>${icon('walk')} On foot</h3>${row('W A S D', 'Move')}${row('MOUSE / DRAG', 'Aim')}${row('SHIFT', 'Sprint')}${row('SPACE', 'Jump / wall climb')}${row('C', 'Hold to crouch or slide')}${row('RMB', 'Grapple / swing')}${row('LMB / J', 'Rifle fire')}${row('R', 'Reload (50 rounds)')}${row('E / X', 'Reel in / slack')}${row('F', 'Enter vehicle')}${row('M / ESC', 'Map / pause')}</div></div><p class="help-note">Jump while moving into a wall to climb up to three storeys. Hold right mouse to grapple, swing with WASD, then let go to fly. Hold crouch at running speed to slide to a stop. In Cash Heist, follow green beams to crates and the red beam to the cash.</p><button class="primary-row" data-action="${closeAction}">Got it ${icon('arrow', 18)}</button></section>`;
    } else if (g.menu === 'map') {
      this.overlay.innerHTML = `
        <section class="menu-panel map-panel" role="dialog" aria-modal="true" aria-label="City map">
          <div class="dialog-head">
            <div><div class="overline"><i></i> PORT SABLE &nbsp;/&nbsp; NAVIGATION</div><h2>City atlas<span>.</span></h2></div>
            <button class="icon-btn" data-action="${closeAction}" aria-label="Close city map">${icon('cross')}</button>
          </div>
          <div class="atlas-body">
            <div class="atlas-canvas">
               <canvas id="atlas" aria-label="${g.duel ? 'City map with team and match markers' : 'Click the city map to set a waypoint'}"></canvas>
              <span class="atlas-n">N ↑</span><span class="map-scale">━━ &nbsp; 50 M</span>
            </div>
            <aside class="map-info">
              <span class="overline">CURRENT DISTRICT</span><h3>${district(g.pos)}</h3>
              <span class="map-street">${streetName(g.pos)}</span><hr/>
                ${g.practice ? `<span class="overline amber">GRAPPLE RUN</span><h4>${g.practice.name}</h4><p>${g.practice.instruction}</p>` :
                g.mission ? `<span class="overline amber">LAST LIGHT · ${g.mission.round}/5</span><h4>${g.objective.name}</h4>
                <p id="atlas-mission-text">${g.mission.instruction}</p><small id="atlas-mission-progress">${g.mission.progress}</small><hr/><p id="atlas-mission-radio"></p>
               <div class="legend"><span><b class="amber">◆</b>Objective</span><span><b class="teal">C</b>Vehicle</span><span><b>!</b>Boss</span></div>` :
                g.duel ? `<span class="overline amber">CASH HEIST</span><h4 id="atlas-score">${g.duel.score}</h4><p>Blue · Red</p>
                <div class="legend"><span><b>➤</b>You</span><span><b class="team-blue">➤</b>Blue player</span><span><b class="team-red">➤</b>Red player</span></div>
                <p>Green 1–3 — Unopened crates<br>Red $ — Live cash location<br>A — ATM<br>Gold + — Street supplies</p><p>${g.duel.heist?.course.routes ?? ''}</p>` : `<span class="overline amber">ACTIVE JOB</span><h4>${g.job.name}</h4>
               <p>${g.jobStage ? g.job.last : g.job.first}</p><small>${meters(distance(g.pos, g.objective))} &nbsp; / &nbsp; ${cash(g.job.reward)}</small><hr/>
               <div class="legend"><span><b>➤</b>You</span><span><b class="amber">◆</b>Street job</span><span><b class="teal">◆</b>Repair garage</span></div>`}
            </aside>
          </div>
            <div class="atlas-tip">${icon('pin', 15)} ${g.mission ? 'Follow the amber marker.' : g.duel ? 'Port Sable duel' : g.waypoint ? 'Custom waypoint set.' : 'Click a street to set your waypoint.'} <span>SkyTrain · ↻ / ↺ arrivals</span>
             ${!g.duel && g.waypoint ? '<button class="clear-waypoint" data-action="clear-waypoint">Clear waypoint ×</button>' : '<span><kbd>ESC</kbd> Close</span>'}
          </div>
        </section>`;
      if (g.mission) get('atlas-mission-radio').textContent = g.mission.radio;
      this.mapTransform = mapPaint(get('atlas'), g, true);
      get('atlas').addEventListener('click', (e) => {
        if (g.duel || g.outbreak || g.practice) return;
        const rect = e.currentTarget.getBoundingClientRect(),
          p = this.mapTransform(e.clientX - rect.left, e.clientY - rect.top);
        if (g.city.blocked(p.x, p.z, 0.25)) {
          const nx = Math.round(p.x / 72) * 72,
            nz = Math.round(p.z / 72) * 72;
          if (Math.abs(nx - p.x) < Math.abs(nz - p.z)) p.x = nx;
          else p.z = nz;
        }
        g.setWaypoint(p);
        this.renderMenu();
      });
    }
    this.overlay.querySelector('button')?.focus({ preventScroll: true });
  }
  compass() {
    const { c, w, h } = fittedCanvas(get('compass'));
    if (!w) return;
    const degrees = (this.game.camYaw * 180) / Math.PI,
      step = 2.05,
      labels = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    c.textAlign = 'center';
    c.textBaseline = 'top';
    for (let d = Math.floor((degrees - w / 2 / step) / 5) * 5; d <= degrees + w / 2 / step; d += 5) {
      const x = w / 2 + (d - degrees) * step,
        major = d % 45 === 0;
      c.fillStyle = major ? '#f0ede8' : 'rgba(241,238,232,.62)';
      c.fillRect(Math.round(x), h - 7, 1, major ? 6 : d % 15 === 0 ? 5 : 3);
      if (major) {
        c.font = '700 12px Barlow, sans-serif';
        c.fillText(labels[(((d / 45) % 8) + 8) % 8], x, 2);
      } else if (d % 15 === 0) {
        c.font = '500 8px Barlow, sans-serif';
        c.fillText(((d % 360) + 360) % 360, x, 6);
      }
    }
  }
  update(dt, force = false) {
    const g = this.game;
    this.elapsed += dt;
    if (g.duel?.heist?.finished && g.menu !== 'heist-complete') {
      this.lobby.finish();
      this.open('heist-complete');
      return;
    }
    if (g.menu === 'class') {
      if (!g.duel?.needsClass) return this.close({ capturePointer: false });
      if (g.duel.dead) get('class-timer').textContent = `Respawn in ${Math.ceil(g.duel.dead)}s · Keep current class if no selection`;
      return;
    }
    if (!g.paused && g.duel?.needsClass) return this.open('class');
    if (g.paused) {
      if (g.duel && g.menu === 'map' && (force || this.elapsed >= 0.085)) {
        this.elapsed = 0;
        mapPaint(get('atlas'), g, true);
        if (g.mission && get('atlas-mission-progress')) {
          get('atlas-mission-progress').textContent = g.mission.progress;
          get('atlas-mission-text').textContent = g.mission.instruction;
          get('atlas-mission-radio').textContent = g.mission.radio;
        } else if (get('atlas-score')) get('atlas-score').textContent = g.duel.score;
      }
      return;
    }
    if (this.noticeTimer > 0) {
      this.noticeTimer -= dt;
      if (this.noticeTimer <= 0) get('notice').className = '';
    }
    const p = g.pos,
      dist = distance(p, g.objective);
    const heist = g.duel?.heist;
    const dead = g.duel?.dead;
    const grappling = heist && g.duel.weapon === 2;
    get('scope').hidden = !g.scoped;
    get('respawn').hidden = !dead;
    if (dead) this.set('respawn', `Respawning in ${Math.ceil(dead)}s`);
    get('loadout').hidden = !heist || Boolean(dead);
    get('touch-switch').hidden = !heist;
    get('touch-aim').hidden = !grappling && !(heist && g.duel.sniper && g.duel.weapon === 1);
    this.set('touch-aim', grappling ? 'Hook' : 'Aim');
    const equip = get('equip-hint');
    const equipMode = heist ? 'heist' : 'default';
    if (equip.dataset.mode !== equipMode) {
      equip.dataset.mode = equipMode;
      equip.querySelector('kbd').textContent = heist ? 'Q' : 'RMB';
      equip.querySelector('span').textContent = heist ? 'Switch' : 'Grapple';
    }
    if (heist) {
      const d = g.duel;
      const name = d.weapon === 3 ? 'Rocket' : grappling ? 'Grapple · RMB' : d.sniper ? 'Sniper · RMB scope' : 'Rifleman';
      const recharge = d.recharge ? ` +${Math.ceil(d.recharge)}s` : '';
      this.set('weapon-label', `${name}  |  2 Hook ${d.charges}/${d.sniper ? 1 : 2}${recharge}${d.rockets ? `  |  3 Rocket ×${d.rockets}` : ''}`);
      const charge = get('hook-charge');
      charge.hidden = !d.recharge;
      if (d.recharge) {
        charge.setAttribute('aria-valuenow', Math.round(d.rechargeProgress * 100));
        charge.firstElementChild.style.transform = `scaleX(${d.rechargeProgress})`;
      }
    }
    const atmMarker = heist?.markers.find(({ label }) => label === 'A')?.position;
    const practice = g.practice;
    const destDistance = atmMarker ? distance(p, atmMarker) : dist;
    if (practice) this.project.copy(practice.target).y += 1.2;
    else if (atmMarker) this.project.copy(atmMarker).y += 1.65;
    else this.project.set(g.objective.x, 3.21 + Math.sin(g.time * 2) * 0.14, g.objective.z);
    this.project.project(g.camera);
    const dest = get('destination'),
      show =
        (!g.duel || g.mission || atmMarker) && !g.mission?.flying && this.project.z > 0 &&
        this.project.z < 1 &&
        Math.abs(this.project.x) < 0.93 &&
        Math.abs(this.project.y) < 0.81 &&
        destDistance > (practice ? 2 : 6) &&
        (atmMarker || practice || destDistance < 175);
    dest.hidden = !show;
    if (show) {
      dest.style.left = `${(this.project.x * 0.5 + 0.5) * 100}%`;
      dest.style.top = `${(-this.project.y * 0.5 + 0.5) * 100}%`;
    }
    if (this.elapsed < 0.085 && !force) return;
    this.elapsed = 0;
    const minutes = (20 * 60 + 48 + Math.floor(g.time / 11)) % 1440;
    this.set(
      'time',
      `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
    );
    this.set('cash', cash(g.money));
    const mission = g.mission;
    const warning = mission?.giantWarning;
    const banking = heist?.banking;
    const banner = get('match-progress');
    banner.hidden = !warning && !banking;
    if (warning || banking) {
      banner.classList.toggle('danger', Boolean(warning?.danger));
      this.set('match-label', warning?.label ?? `${banking.team.toUpperCase()} TEAM · BANKING`);
      this.set('match-detail', warning ? (warning.time === null ? 'Grapple the giant · aim for its neck' :
        `SLAM ${warning.time.toFixed(1)}s · ${warning.danger ? 'RUN OR GRAPPLE UP' : 'OUT OF RANGE'}`) : `${banking.left.toFixed(1)}s left`);
      get('match-fill').style.width = `${100 * (warning?.progress ?? banking.progress)}%`;
    }
    const hp = clamp(Math.ceil(g.duel?.health ?? g.health), 0, heist ? 200 : 100);
    const maxHp = hp > 100 ? 200 : 100;
    get('player-hp').setAttribute('aria-valuemax', String(maxHp));
    this.set('play-label', practice ? 'GRAPPLE RUN' : g.duel?.campaign ? `SURVIVORS ${g.duel.playerCount}/${MATCH_SIZE}` :
      g.duel ? `${g.duel.team.toUpperCase()} TEAM` : mission ? 'LAST LIGHT' : 'FREE ROAM');
    this.set('health', hp);
    this.set('hp-count', hp);
    get('player-hp').setAttribute('aria-valuenow', String(hp));
    get('player-hp').style.setProperty('--hp-color', hp > 100 ? '#6edaff' : `hsl(${hp * 1.34} 76% 59%)`);
    get('hp-fill').style.width = `${hp * 100 / maxHp}%`;
    get('dispatch').hidden = !mission || mission.radioTime <= 0;
    if (mission) this.set('dispatch-text', mission.radio);
    this.root.classList.toggle('evacuating', Boolean(mission?.flying));
    this.set('heat-label', mission ? 'OUTBREAK' : g.duel ? 'PVP' : g.searching ? 'SEARCH' : 'HEAT');
    get('stars').hidden = Boolean(g.duel || mission);
    this.starEls.forEach((star, i) => star.classList.toggle('on', i < g.heat));
    get('stars').classList.toggle('searching', g.searching);
    this.set('job-label', practice ? 'OLD QUARTER' : mission ? (mission.index === 5 ? 'EXTRACTION' : 'LAST LIGHT') : heist ? heist.course.name.toUpperCase() : g.duel ? 'PVP SCORE' : 'STREET JOB');
    this.set('job-num', practice ? `${practice.stage + 1}/4` : mission ? `${mission.round}/5` : g.duel ? `${g.duel.playerCount}/${MATCH_SIZE}` : String(g.jobIndex + 1).padStart(2, '0'));
    this.set('job-name', practice?.name ?? mission?.objective.name ?? g.duel?.score ?? g.job.name);
    const riding = g.duel?.campaign && g.duel.seated && !g.duel.host;
    this.set('job-text', riding ? 'In the convoy · the host drives and gets everyone out' :
      practice?.instruction ?? mission?.instruction ?? heist?.instruction ?? (g.duel ? 'Blue · Red' : g.jobStage ? g.job.last : g.job.first));
    const grenadeCooldown = g.duel?.grenadeCooldown ?? g.grenadeCooldown;
    const grenadeHint = grenadeCooldown > 0 ? `${Math.ceil(grenadeCooldown)}s` : 'ready';
    const progress = mission?.progress ?? (heist ? 'Blue · Red' : g.duel ? `Your points: ${g.duel.points}` : meters(dist));
    const canThrow = !practice && !heist?.towing && !g.car && !g.duel?.seated && (!g.duel || Boolean(heist || g.duel.campaign));
    this.set('job-range', practice ? `${practice.time.toFixed(1)}s · Target 60s` : canThrow ? `${progress} | G: grenade ${grenadeHint}` : progress);
    this.set('dest-dist', `${atmMarker ? (heist.trainId !== null ? 'TRAIN ATM · ' : 'ATM · ') : ''}${meters(destDistance)}`);
    this.set('district', district(p));
    this.set('street', streetName(p));
    const car = g.car;
    const supply = mission && !car && !g.duel?.seated && g.combat.nearbySupply(g.footPlayer.current);
    this.set('move-label', car ? 'Drive' : 'Move');
    this.set('interact-label', mission?.canBoard ? 'Board' : supply ? 'Open crate' : car ? 'Exit car' : 'Enter car');
    this.set('touch-attack', car ? 'Horn' : 'Fire');
    get('touch-attack').hidden = Boolean(grappling);
    this.set('touch-mode', car ? 'View' : 'Jump');
    this.set('touch-space', car ? 'Brake' : 'Crouch');
    this.set('touch-interact', mission?.canBoard ? 'Board' : supply ? 'Open' : car ? 'Exit' : 'Enter');
    this.set('vehicle-name', car ? cars[car.type].name : 'On foot');
    this.set('condition', car && car.hp < 99 ? `${Math.ceil(car.hp)}%` : '');
    this.set(
      'gear',
      car
        ? Math.abs(car.speed) < 0.48
          ? 'N'
          : car.speed < 0
            ? 'R'
            : 1 + Math.min(4, Math.floor(car.speed / 7.5))
        : g.footPlayer?.rope
          ? 'G'
          : 'F',
    );
    this.set(
      'speed',
      car
        ? String(Math.round(Math.abs(car.speed) * 3.6)).padStart(3, '0')
        : String(Math.round((g.footSpeed || 0) * 3.6)).padStart(3, '0'),
    );
    this.set('unit', 'KM/H');
    this.set('meter-label', car ? 'ENGINE' : 'GRAPPLE');
    this.set(
      'meter-value',
      car
        ? car.hp < 32
          ? 'DAMAGED'
          : Math.abs(car.speed) < 0.48
            ? 'IDLE'
            : 'RPM × 1000'
        : g.footPlayer?.rope
          ? g.footPlayer.rope.tension > 0.015
            ? 'SWINGING'
            : 'SLACK'
          : g.footPlayer?.hook
            ? 'HOOK OUT'
            : g.aimTarget
              ? 'AIM READY'
              : 'STOWED',
    );
    const amount = car
      ? 2 + Math.floor(((Math.abs(car.speed) % 7.5) / 7.5) * 13 + (Math.abs(car.speed) / 34) * 2)
      : Math.min(18, Math.ceil(((g.footSpeed || 0) / 28) * 16));
    this.revEls.forEach((el, i) => el.classList.toggle('active', i < amount));
    if (this.last.driving !== !!car) {
      get('vehicle-icon').innerHTML = icon(car ? 'car' : 'walk', 17);
      get('telemetry').classList.toggle('foot', !car);
      get('attack-hint').hidden = !!car;
      get('equip-hint').hidden = !!car;
      this.last.driving = !!car;
    }
    const vehicleControl = !practice && (!g.duel || g.duel.host && Boolean(g.duel.campaign));
    const nearby = vehicleControl && !car && g.nearestCar();
    const canUseVehicle = vehicleControl && (car || !g.convoyLocked || mission?.canBoard);
    const rail = !car && !g.duel?.seated && g.skytrain.hint(g.footPlayer.current, g.defenseBoundary);
    const trainDoor = rail && !heist?.towing && !g.defenseBoundary && g.skytrain.atDoor(g.footPlayer.current);
    if (trainDoor) {
      this.set('interact-label', trainDoor.inside ? 'Exit train' : 'Board train');
      this.set('touch-interact', trainDoor.inside ? 'Exit' : 'Board');
    }
    get('touch-interact').hidden = !canUseVehicle && !trainDoor && !supply;
    get('touch-heist').hidden = !heist;
    get('attack-hint').hidden = Boolean(car || grappling);
    get('touch-grenade').hidden = !canThrow;
    this.root.classList.toggle('grenades', canThrow);
    get('interact-label').parentElement.hidden = !canUseVehicle && !trainDoor && !supply;
    const ctx = get('context');
    const heistHint = heist?.hint;
    ctx.hidden = !nearby && !supply && !mission?.canBoard && !heistHint && !rail;
    if (heistHint) ctx.textContent = heistHint;
    else if (rail) ctx.textContent = rail;
    else if (mission?.canBoard) ctx.innerHTML = '<kbd>F</kbd> Board rescue helicopter';
    else if (supply) ctx.innerHTML = '<kbd>F</kbd> Open supply crate';
    else if (nearby && g.convoyLocked) ctx.textContent = 'Convoy locked until the defense is clear';
    else if (nearby) ctx.innerHTML = `<kbd>F</kbd> Enter ${cars[nearby.type].name}`;
    const reticle = get('aim-reticle');
    reticle.hidden = !!car || Boolean(riding || dead || g.scoped);
    const status = heist?.towing ? 'tow' : g.footPlayer.rope || g.footPlayer.hook ? 'attached' : heist && (!grappling || !g.duel.charges) ? 'none' : g.movement.aimStatus;
    const feedback = get('grapple-status');
    feedback.hidden = reticle.hidden || (!practice && !grappling) || status === 'none' || status === 'tow';
    this.set('grapple-status', ({ ready: 'RMB · GRAPPLE', blocked: 'BLOCKED', far: 'TOO FAR', attached: 'E · REEL IN' })[status] ?? '');
    reticle.dataset.aim = status;
    if (!reticle.hidden) {
      const spread = g.duel?.hipSpread;
      const diameter = spread ? `${100 * spread / Math.tan(THREE.MathUtils.degToRad(g.camera.fov / 2))}vh` : '';
      reticle.style.width = reticle.style.height = diameter;
      reticle.classList.toggle('hip-fire', Boolean(spread));
      reticle.style.left = '50%';
      reticle.style.top = '50%';
      reticle.classList.toggle('locked', Boolean(g.aimTarget || g.footPlayer?.rope || g.footPlayer?.hook));
      reticle.classList.toggle('hit-confirmed', g.weapon.hitFlash);
    }
    const ammoBox = get('ammo-readout');
    ammoBox.hidden = !!car || Boolean(riding || practice || dead || g.scoped);
    if (!ammoBox.hidden) {
      const { ammo: count, magazine: mag, reloading, reloadProgress, reserve } = g.weapon;
      this.set('ammo-count', reloading ? '··' : String(count).padStart(2, '0'));
      this.set('ammo-spare', mission ? `+ ${reserve} reserve` : `/ ${mag}`);
      get('ammo-spare').setAttribute('aria-label', mission ? 'Reserve ammunition' : 'Magazine capacity');
      ammoBox.classList.toggle('low', !reloading && count <= 10);
      ammoBox.classList.toggle('reloading', reloading);
      this.set('ammo-hint', grappling ? (count ? 'RMB · HOOK' : 'CHARGING') : heist && g.duel.weapon === 3 ? 'LMB · ROCKET' : reloading ? 'RELOADING' : mission && reserve === 0 ? (count ? 'NO RESERVE' : 'F · OPEN SUPPLY CRATE') :
        count < mag ? 'R · RELOAD' : `${mag} ROUNDS`);
      get('ammo-bar-fill').style.width = `${reloading ? Math.round(reloadProgress * 100) : 0}%`;
    }
    this.compass();
    mapPaint(get('radar'), g, false);
  }
}
