import './style.css';
import * as THREE from 'three';
import { addSky, makeArt } from './art.js';
import { createCity } from './city.js';
import { modelFactory } from './models.js';
import { Game } from './game.js';
import { HUD } from './hud.js';
import { Sound } from './sound.js';

const canvas = document.getElementById('scene');
const portSable = new URLSearchParams(location.search).get('world') === 'port-sable';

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
    if (!e.repeat) {
      game.action(e.code);
      hud.updateReticle();
      if (e.code === 'KeyF' && game.car) releaseMouse();
      else if (['KeyF', 'KeyQ', 'Digit1', 'Digit2'].includes(e.code)) captureMouse();
    }
  });
  window.addEventListener('keyup', (e) => game.keys.delete(e.code));
  const desktopMouse = matchMedia('(any-pointer: fine)');
  let pointer = null;
  let requestingLock = false, releaseRequested = false;
  const cancel = () => {
    pointer = null;
    game.dragging = false;
  };
  const releaseMouse = () => {
    releaseRequested = true;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  };
  const captureMouse = () => {
    if (game.car || game.paused || !desktopMouse.matches || !canvas.requestPointerLock ||
        document.pointerLockElement === canvas || requestingLock) return;
    releaseRequested = false;
    requestingLock = true;
    // Older implementations return void. In an iframe that denies lock, ordinary
    // movement over the canvas still turns the view without a button held down.
    try {
      canvas.requestPointerLock()?.catch(() => { requestingLock = false; });
    } catch {
      requestingLock = false;
    }
  };
  game.captureMouse = captureMouse;
  document.addEventListener('pointerlockerror', () => { requestingLock = false; });
  document.addEventListener('pointerlockchange', () => {
    requestingLock = false;
    cancel();
    if (document.pointerLockElement === canvas) {
      if (game.paused || game.car || releaseRequested) releaseMouse();
    } else if (!releaseRequested && !game.paused && !game.car) hud.open('pause');
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas && !game.paused && !game.car) game.orbit(e.movementX, e.movementY);
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (game.paused || pointer) return;
    canvas.focus({ preventScroll: true });
    game.sound.unlock();
    if (!game.car && e.pointerType === 'mouse') {
      captureMouse();
      if (e.button === 0) game.attack();
      return;
    }
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0, button: e.button };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (game.paused || (pointer && e.pointerId !== pointer.id)) return;
    if (!game.car && e.pointerType === 'mouse') {
      if (document.pointerLockElement !== canvas) game.orbit(e.movementX, e.movementY);
      return;
    }
    if (!pointer) return;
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
    if (!game.paused && pointer.travel < 5 && pointer.button === 0) game.attack();
    cancel();
  });
  canvas.addEventListener('lostpointercapture', cancel);
  canvas.addEventListener('pointercancel', cancel);
  game.cancelPointer = () => {
    if (pointer && canvas.hasPointerCapture(pointer.id)) canvas.releasePointerCapture(pointer.id);
    cancel();
    releaseMouse();
  };
  window.addEventListener('blur', () => {
    game.keys.clear();
    game.cancelPointer();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !game.paused) {
      game.keys.clear();
      hud.open('pause');
    }
  });
}

function loadFirstView(tiles, camera) {
  return new Promise((resolve, reject) => {
    let frame, settled = false;
    const eye = new THREE.Vector3();
    const onSettled = () => { settled = true; };
    function finish(error) {
      cancelAnimationFrame(frame);
      tiles.removeEventListener('load-error', failed);
      tiles.removeEventListener('tiles-load-end', onSettled);
      if (error) reject(error);
      else resolve();
    }
    const failed = ({ url }) => finish(new Error(`Could not load a local map tile: ${new URL(url, location.href).pathname}`));
    tiles.addEventListener('load-error', failed);
    tiles.addEventListener('tiles-load-end', onSettled);
    const update = () => {
      tiles.update();
      eye.copy(camera.position).applyMatrix4(tiles.group.matrixWorldInverse);
      // A distant coarse tile may arrive first. Reveal the car once its own
      // surroundings have detail, or once the available view has settled.
      const localDetail = [...tiles.visibleTiles].some(
        (tile) => tile.geometricError === 0 && tile.engineData.boundingVolume.distanceToPoint(eye) < 70,
      );
      if (localDetail || (settled && tiles.visibleTiles.size)) finish();
      else frame = requestAnimationFrame(update);
    };
    update();
  });
}

async function start() {
  if (portSable) document.querySelector('#boot small').textContent = 'LOADING PORT SABLE';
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
    positionSun = addSky(scene, !portSable);
  const art = makeArt(renderer, scene);
  let city;
  if (portSable) city = createCity(scene, art);
  else {
    const { createTuenMun } = await import('./tuen-mun.js');
    city = await createTuenMun(scene, camera, renderer);
  }
  const game = new Game(scene, camera, art, city, modelFactory(art), new Sound());
  document.title = `AFTERDARK — ${city.name}`;
  canvas.setAttribute('aria-label', `${city.name} 3D game world`);
  const hud = new HUD(game);
  const resize = () => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(6000000 / (w * h))));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    city.tiles?.setResolution(camera, canvas.width, canvas.height);
    if (game.menu === 'map') hud.renderMenu();
    else hud.update(1, true);
  };
  resize();
  window.addEventListener('resize', resize);
  game.updateCamera(1, true);
  if (city.tiles) await loadFirstView(city.tiles, camera);
  controls(game, hud);
  positionSun(game.pos, city.groundHeight(game.pos.x, game.pos.z));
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
    city.tiles?.update();
    positionSun(game.pos, city.groundHeight(game.pos.x, game.pos.z));
    renderer.render(scene, camera);
  };
  requestAnimationFrame(frame);
}

start().catch((err) => {
  console.error(err);
  const boot = document.getElementById('boot');
  if (boot) {
    boot.innerHTML =
      '<strong>AFTERDARK</strong><small>THE CITY COULD NOT START</small><p></p><button>Retry</button>';
    boot.querySelector('p').textContent = err.message || 'Check the local map files and WebGL 2 support.';
    boot.querySelector('button').onclick = () => location.reload();
  }
});
