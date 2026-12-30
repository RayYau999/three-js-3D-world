import './style.css';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { addSky, makeArt } from './art.js';
import { createCity } from './city.js';
import { loadPortAssets, placePortAssets } from './port-assets.js';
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
    'KeyE',
    'KeyG',
    'KeyH',
    'KeyJ',
    'KeyQ',
    'KeyR',
    'KeyX',
    'Digit1',
    'Digit2',
  ]);
  let pointer = null;
  let locked = false;
  let wasLocked = false;
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' && e.target instanceof Element && e.target.closest('input, select, textarea')) return;
    if (e.altKey || e.metaKey || e.ctrlKey) return;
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
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerlockchange', () => {
    wasLocked = locked;
    locked = document.pointerLockElement === canvas;
    if (locked) {
      game.sound.unlock();
      return;
    }
    game.firing = false;
    game.hookHeld = false;
    if (game.car === null) game.movement.release();
    if (wasLocked && !game.paused && !game.menu && !game.ignoreLockLoss) hud.open('pause');
    game.ignoreLockLoss = false;
  });
  document.addEventListener('pointerlockerror', () => {
    locked = false;
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (game.paused) return;
    canvas.focus({ preventScroll: true });
    game.sound.unlock();
    if (game.car === null) {
      if (!locked) {
        pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0, button: e.button };
        canvas.setPointerCapture(e.pointerId);
        if (e.pointerType === 'mouse') {
          try {
            const request = canvas.requestPointerLock?.();
            request?.catch?.(() => {});
          } catch {
            /* pointer lock unavailable */
          }
        }
        return;
      }
      if (e.button === 0) game.firing = true;
      if (e.button === 2) {
        game.hookHeld = true;
        game.hookRequested = true;
      }
      return;
    }
    if (pointer) return;
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0, button: e.button };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (game.paused || locked || !pointer || e.pointerId !== pointer.id) return;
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
    if (game.car === null) {
      if (!locked) {
        pointer = null;
        game.dragging = false;
      }
      return;
    }
    if (pointer?.id !== e.pointerId) return;
    if (pointer.travel < 5 && pointer.button === 0 && !game.paused) game.attack();
    pointer = null;
    game.dragging = false;
  });
  canvas.addEventListener('lostpointercapture', () => {
    pointer = null;
    game.dragging = false;
  });
  window.addEventListener('mousemove', (e) => {
    if (game.paused || !locked || game.car !== null) return;
    game.look(e.movementX, e.movementY);
  });
  window.addEventListener('mousedown', (e) => {
    if (game.paused || game.car !== null) return;
    if (e.button === 0 && locked) {
      game.firing = true;
      if (game.duel?.heist) game.shotRequested = true;
    }
    if (e.button === 2) {
      game.hookHeld = true;
      game.hookRequested = true;
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (game.car !== null) return;
    if (e.button === 0) game.firing = false;
    if (e.button === 2) {
      game.hookHeld = false;
      game.movement?.release();
    }
  });
  window.addEventListener('blur', () => {
    game.keys.clear();
    game.dragging = false;
    pointer = null;
    game.firing = false;
    game.hookHeld = false;
    if (game.car === null) game.movement?.release();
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
    RAPIER.init(),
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
    portAssets = await loadPortAssets(),
    city = createCity(scene, art, portAssets);
  placePortAssets(scene, city, portAssets);
  const game = new Game(scene, camera, art, city, modelFactory(art), new Sound());
  const hud = new HUD(game);
  window.__afterdark = game;
  controls(game, hud);
  const resize = () => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6, Math.sqrt(2350000 / (w * h))));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (game.rifle) {
      game.rifle.camera.aspect = w / h;
      game.rifle.camera.updateProjectionMatrix();
    }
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
  const gameStep = 1 / 60;
  let previousFrame = performance.now(),
    previousUpdate = previousFrame,
    accumulator = 0,
    paintedPause = false;
  const advanceGame = (now) => {
    const dt = Math.min(0.12, Math.max(0, (now - previousUpdate) / 1000));
    previousUpdate = now;
    if (game.paused && !game.duel) {
      game.update(0);
      accumulator = 0;
      return;
    }
    accumulator += dt;
    while (accumulator >= gameStep) {
      game.update(gameStep);
      accumulator -= gameStep;
    }
  };
  // An active guest can drive the simulation while the host's animation frames are suspended.
  hud.onBackgroundInput = () => advanceGame(performance.now());

  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.12, Math.max(0, (now - previousFrame) / 1000));
    previousFrame = now;
    advanceGame(performance.now());
    if (game.paused && !game.duel) {
      if (!paintedPause) {
        renderer.render(scene, camera);
        paintedPause = true;
      }
      return;
    }
    paintedPause = false;
    hud.update(dt);
    positionSun(game.pos);
    renderer.render(scene, camera);
    if (game.car === null && !game.paused && !game.mission?.flying && !game.duel?.seated && !game.duel?.dead && !game.scoped) {
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(game.rifle.scene, game.rifle.camera);
      renderer.autoClear = true;
    }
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
