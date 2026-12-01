import './style.css';
import * as THREE from 'three';
import { addSky, makeArt } from './art.js';
import { createCity } from './city.js';
import { modelFactory } from './models.js';
import { Game } from './game.js';
import { HUD } from './hud.js';
import { Sound } from './sound.js';

const canvas = document.getElementById('scene');

function controls(game, hud) {
  const keys = new Set([
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'ShiftLeft',
    'ShiftRight',
    'Space',
    'KeyF',
    'KeyC',
    'KeyH',
    'KeyJ',
    'KeyQ',
    'KeyR',
    'Digit1',
    'Digit2',
  ]);
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (['Escape', 'KeyP', 'KeyM', 'Slash', 'F1'].includes(e.code)) {
      e.preventDefault();
      if (e.repeat) return;
      game.sound.unlock();
      if (e.code === 'Escape' || e.code === 'KeyP') hud.escape();
      else {
        const mode = e.code === 'KeyM' ? 'map' : 'help';
        if (game.menu === mode) hud.escape();
        else hud.open(mode);
      }
      return;
    }
    if (game.paused || !keys.has(e.code)) return;
    e.preventDefault();
    game.sound.unlock();
    game.keys.add(e.code);
    if (!e.repeat) game.action(e.code);
  });
  window.addEventListener('keyup', (e) => game.keys.delete(e.code));
  let pointer = null;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    if (game.paused || pointer) return;
    canvas.focus({ preventScroll: true });
    game.sound.unlock();
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0, button: e.button };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointer || e.pointerId !== pointer.id || game.paused) return;
    const dx = e.clientX - pointer.x,
      dy = e.clientY - pointer.y;
    pointer.travel += Math.abs(dx) + Math.abs(dy);
    if (pointer.travel > 4) {
      game.dragging = true;
      game.orbit(dx, dy);
    }
    pointer.x = e.clientX;
    pointer.y = e.clientY;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (pointer?.id !== e.pointerId) return;
    if (pointer.travel < 5 && pointer.button === 0 && !game.paused) game.attack();
    pointer = null;
    game.dragging = false;
  });
  canvas.addEventListener('lostpointercapture', () => {
    pointer = null;
    game.dragging = false;
  });
  window.addEventListener('blur', () => {
    game.keys.clear();
    game.dragging = false;
    pointer = null;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !game.paused) {
      game.keys.clear();
      hud.open('pause');
    }
  });
}

async function start() {
  await Promise.all([
    document.fonts.load('700 24px "Barlow Condensed"'),
    document.fonts.load('600 16px Barlow'),
    document.fonts.load('italic 800 32px "Barlow Condensed"'),
  ]);
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(55, 1, 0.09, 1200),
    positionSun = addSky(scene);
  const art = makeArt(renderer, scene),
    city = createCity(scene, art),
    game = new Game(scene, camera, art, city, modelFactory(art), new Sound());
  const hud = new HUD(game);
  controls(game, hud);
  const resize = () => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6, Math.sqrt(2350000 / (w * h))));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (game.menu === 'map') hud.renderMenu();
    else hud.update(1, true);
  };
  resize();
  window.addEventListener('resize', resize);
  game.updateCamera(1, true);
  positionSun(game.pos);
  renderer.render(scene, camera);
  document.getElementById('boot').remove();
  canvas.focus({ preventScroll: true });
  let previous = performance.now(),
    accumulator = 0,
    paintedPause = false;
  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.12, Math.max(0, (now - previous) / 1000));
    previous = now;
    if (game.paused) {
      game.update(0);
      if (!paintedPause) {
        renderer.render(scene, camera);
        paintedPause = true;
      }
      accumulator = 0;
      return;
    }
    paintedPause = false;
    accumulator += dt;
    while (accumulator >= 1 / 60) {
      game.update(1 / 60);
      accumulator -= 1 / 60;
    }
    hud.update(dt);
    positionSun(game.pos);
    renderer.render(scene, camera);
  };
  requestAnimationFrame(frame);
}

start().catch((err) => {
  console.error(err);
  const boot = document.getElementById('boot');
  if (boot) {
    boot.innerHTML =
      '<strong>AFTERDARK</strong><small>THE CITY COULD NOT START</small><p>Use a browser with WebGL 2 and hardware acceleration enabled.</p><button>Retry</button>';
    boot.querySelector('button').onclick = () => location.reload();
  }
});
