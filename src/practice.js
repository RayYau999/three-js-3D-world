import * as THREE from 'three';
import { PLATFORM, platformAt, platformPoint, stations } from './skyline.js';

const OLD_QUARTER = 2;
const lessons = ['Fire escape', 'Station transfer', 'Ride the loop', 'Roof landing'];

export function createPractice(game) {
  const deck = game.city.balconies.filter(({ h }) => h === 0.16)
    .map(({ position }) => new THREE.Vector3().fromArray(position))
    .filter(({ x, z }) => Math.abs(x) < 13 && z > 20 && z < 58)
    .sort((a, b) => a.y - b.y || Math.abs(a.z - 40) - Math.abs(b.z - 40))[0];
  const side = Math.sign(deck.x);
  const target = deck.clone();
  const marker = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.05, 8, 36),
    new THREE.MeshBasicMaterial({ color: '#71efdb', toneMapped: false, depthWrite: false }));
  marker.rotation.x = Math.PI / 2;
  game.scene.add(marker);
  let stage = 0, elapsed = 0, train = null, caught = false;

  function restart() {
    stage = elapsed = 0;
    caught = false;
    train = null;
    // Start a fresh run with a train due on the near platform in 22 seconds.
    const service = game.skytrain.trains.find((entry) => entry.route.side === side);
    const headway = service.route.cycle / 2;
    game.skytrain.skip(headway - ((game.skytrain.clock + service.offset + 22) % headway));
    game.clearFootControls();
    const start = new THREE.Vector3(side * 3.5, game.SPAWN.y, deck.z + 3);
    game.movement.reset(start);
    game.camYaw = Math.atan2(deck.x - start.x, start.z - deck.z);
    game.pitch = Math.atan2(deck.y - start.y, Math.hypot(deck.x - start.x, deck.z - start.z));
    Object.assign(game.player, { x: start.x, z: start.z, h: game.camYaw });
    game.updateCamera(1, true);
    target.copy(deck);
    marker.visible = true;
    marker.position.copy(target).y += 0.25;
  }

  function advance() {
    stage++;
    game.sound.fx('job');
    if (stage === lessons.length) {
      marker.visible = false;
      game.onPracticeComplete?.();
    }
  }

  restart();
  return {
    restart, target,
    get stage() { return stage; },
    get time() { return elapsed; },
    get name() { return lessons[stage] ?? 'Run complete'; },
    get instruction() {
      if (stage === 0) return 'Hold RMB to grapple. Reel with E and land on the marked balcony.';
      if (stage === 1) return 'Swing out, release RMB and land on the Old Quarter platform.';
      if (stage === 2) return train ? `Ride to ${stations[train.next].name}. Exit when the doors open.` : 'Board at Old Quarter with F. Ride one stop.';
      if (stage === 3) return 'Get out at the station. Jump into the side to climb, or grapple onto the roof.';
      return 'Roof landing complete.';
    },
    update(dt) {
      if (stage === lessons.length) return;
      elapsed += dt;
      const { current, grounded, rope } = game.movement;
      const platform = platformAt(current);
      const riding = game.skytrain.ride(current);
      if (rope) caught = true;
      if (stage === 0 && caught && grounded && Math.abs(current.y - deck.y - 1) < 0.65 &&
        Math.hypot(current.x - deck.x, current.z - deck.z) < 1.95) {
        advance();
        target.copy(platformPoint(OLD_QUARTER, side * 5.6, 0));
      } else if (stage === 1 && !rope && grounded && platform?.index === OLD_QUARTER) {
        advance();
        target.copy(platformPoint(OLD_QUARTER, Math.sign(platform.across) * 4.6, 0));
      } else if (stage === 2) {
        if (!train && riding?.station === OLD_QUARTER && current.y < PLATFORM + 2.55) train = riding;
        if (train) {
          if (train.station !== null && train.station !== OLD_QUARTER) {
            advance();
            caught = false;
          } else if (riding !== train) train = null;
          if (train) target.copy(train.cars[1].root.position);
        }
      } else if (stage === 3) {
        const closest = game.skytrain.trains.reduce((a, b) =>
          a.cars[1].root.position.distanceToSquared(current) < b.cars[1].root.position.distanceToSquared(current) ? a : b);
        target.copy(closest.cars[1].root.position).y += 2.87;
        if (riding && grounded && current.y > PLATFORM + 3.3) advance();
      }
      marker.position.copy(target).y += 0.25 + Math.sin(elapsed * 3) * 0.08;
    },
    dispose() {
      marker.removeFromParent();
      marker.geometry.dispose();
      marker.material.dispose();
    },
  };
}
