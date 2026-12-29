import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

export const STEP = 1 / 120;
export const GRAVITY = -23;
export const MAX_RANGE = 34;
export const MIN_ATTACH_RANGE = 1.15;
export const ROPE_HEIGHT = 0.38;
const MIN_SWING_LENGTH = 2.4;
const MIN_REEL_LENGTH = 0.65;
const CAPSULE_RADIUS = 0.43;
const CAPSULE_HALF_STEM = 0.6;
const CROUCH_HALF_STEM = 0.25;
const SLIDE_DURATION = 3;
const WALL_CLIMB_HEIGHT = 3 * 3.04;
const WALL_CLIMB_SPEED = 5.5;
const WALL_CLIMB_PUSH = 3.5;
const ENDPOINT_REACH = CAPSULE_RADIUS + 0.12;
const LOOK_AWAY_LIMIT = Math.cos(THREE.MathUtils.degToRad(125));
const LOOK_AWAY_GRACE = 0.22;
const MAX_PULL = 205;
const GRAPPLE_JUMP_WINDOW = 0.32;
const HOOK_SPEED = 105;
const AIR_HOOK_SPEED = 175;
const AIR_GRAPPLE_GRAVITY_SCALE = 0.5;
const DOWN = { x: 0, y: -1, z: 0 };
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
const STATIC = RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC;
const STANDING_HEIGHT = CAPSULE_HALF_STEM + CAPSULE_RADIUS;
const trainClimbTop = (car) => car ? car.roofY + STANDING_HEIGHT + 0.10 : Infinity;

export function createMovement(world, spawn, surfaces, climbableWalls) {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(spawn.x, spawn.y, spawn.z).lockRotations().setCcdEnabled(true).setCanSleep(false));
  const capsule = world.createCollider(RAPIER.ColliderDesc.capsule(CAPSULE_HALF_STEM, CAPSULE_RADIUS).setFriction(0).setMass(1), body);

  const current = spawn.clone();
  const previous = spawn.clone();
  const velocity = new THREE.Vector3();
  const ropeOrigin = new THREE.Vector3();
  const radial = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const planar = new THREE.Vector3();
  const groundVelocity = new THREE.Vector3();
  const lastCarry = new THREE.Vector3();
  let trainSupport = null;
  let lastTrain = null;
  const change = new THREE.Vector3();
  const foot = new THREE.Vector3();
  const footProbe = new RAPIER.Ball(0.36);
  const standingProbe = new RAPIER.Capsule(CAPSULE_HALF_STEM, CAPSULE_RADIUS - 0.035);
  const stanceCenter = new THREE.Vector3();
  const wallNormal = new THREE.Vector3();
  let crouched = false;
  let slideLeft = 0;
  let slideDecel = 0;
  let ground = null;
  let coyote = 0;
  let jumpBuffer = 0;
  let jumpCooldown = 0;
  let grappleJumpFlash = 0;
  let rope = null;
  let hook = null;
  let bounds = null;
  let climbLimit = null;
  let climbWall = null;
  let climbTrain = null;
  let releasedGrapple = false;
  let climbedSinceLanding = false;

  function lineClear(from, to) {
    direction.subVectors(to, from);
    const distance = direction.length();
    if (distance <= 0.18) return true;
    direction.multiplyScalar(1 / distance);
    return !world.castRay(new RAPIER.Ray(from, direction), distance - 0.18, true, STATIC);
  }

  function surfaceTarget(origin, aim, from) {
    const anchor = surfaces.pick(origin, aim, MAX_RANGE + origin.distanceTo(from) + 30);
    aimStatus = 'none';
    if (!anchor) return null;
    const { position, surfaceNormal } = anchor;
    aimStatus = 'blocked';
    if (direction.subVectors(from, position).dot(surfaceNormal) <= 0) return null;
    const distance = position.distanceTo(from);
    if (distance > MAX_RANGE) { aimStatus = 'far'; return null; }
    if (distance < MIN_ATTACH_RANGE || !surfaces.clear(from, position)) return null;
    aimStatus = 'ready';
    return anchor;
  }

  let aimStatus = 'none';

  function groundNormal() {
    foot.copy(current).y -= (crouched ? CROUCH_HALF_STEM : CAPSULE_HALF_STEM) - 0.04;
    const hit = world.castShape(foot, IDENTITY, DOWN, footProbe, 0, 0.23, false, STATIC);
    if (!hit || hit.normal1.y <= 0.64) return null;
    const support = hit.collider.parent();
    trainSupport = support?.userData?.trainCar;
    if (trainSupport) trainSupport.carry(current, groundVelocity);
    else if (support?.isKinematic()) groundVelocity.copy(support.velocityAtPoint(foot));
    return normal.copy(hit.normal1);
  }

  function fireHook(anchor) {
    if (!anchor || rope || hook) return;
    ropeOrigin.copy(current).y += ROPE_HEIGHT;
    const distance = anchor.position.distanceTo(ropeOrigin);
    if (distance > MAX_RANGE || distance < MIN_ATTACH_RANGE || !surfaces.clear(ropeOrigin, anchor.position)) return;
    const floorTarget = anchor.surfaceNormal?.y > 0.64 && anchor.position.y < current.y;
    const groundedAtFire = jumpCooldown === 0 && body.linvel().y < 4.5 && groundNormal();
    const speed = groundedAtFire ? HOOK_SPEED : AIR_HOOK_SPEED;
    hook = { anchor, origin: ropeOrigin.clone(), flightTime: Math.max(0.035, distance / speed), progress: 0, floorTarget };
  }

  function updateHook() {
    if (!hook) return;
    hook.progress += STEP / hook.flightTime;
    if (hook.progress < 1) return;

    const { anchor, floorTarget } = hook;
    hook = null;
    ropeOrigin.copy(current).y += ROPE_HEIGHT;
    const distance = radial.subVectors(anchor.position, ropeOrigin).length();
    if (distance > MAX_RANGE || !surfaces.clear(ropeOrigin, anchor.position)) return;
    radial.normalize();
    // Add a small tug without replacing running or airborne momentum.
    velocity.addScaledVector(radial, THREE.MathUtils.clamp(8 - velocity.dot(radial), 0, 6));
    rope = {
      anchor, length: Math.max(distance, MIN_SWING_LENGTH), reelSpeed: 0,
      takeUpLeft: Math.min(18, Math.max(0, distance - MIN_SWING_LENGTH) * 0.69),
      autoReel: true, slowFor: 0,
      tension: 0, blockedFor: 0, facingAwayFor: 0,
      jumpWindow: floorTarget ? GRAPPLE_JUMP_WINDOW : 0,
    };
  }

  function release() {
    if (rope) releasedGrapple = true;
    hook = null;
    rope = null;
  }

  function reset(position) {
    release();
    capsule.setHalfHeight(CAPSULE_HALF_STEM);
    crouched = false;
    slideLeft = 0;
    body.setTranslation(position, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    current.copy(position);
    previous.copy(position);
    velocity.set(0, 0, 0);
    ground = null;
    lastTrain = trainSupport = null;
    climbLimit = climbWall = climbTrain = null;
    releasedGrapple = climbedSinceLanding = false;
    coyote = jumpBuffer = jumpCooldown = grappleJumpFlash = 0;
  }

  function updateStance(held) {
    if (!held) slideLeft = 0;
    if (held === crouched) return;
    stanceCenter.copy(current).y += (CAPSULE_HALF_STEM - CROUCH_HALF_STEM) * (held ? -1 : 1);
    if (!held && world.intersectionWithShape(stanceCenter, IDENTITY, standingProbe, undefined, undefined, undefined, body)) return;
    crouched = held;
    capsule.setHalfHeight(held ? CROUCH_HALF_STEM : CAPSULE_HALF_STEM);
    body.setTranslation(stanceCenter, true);
    current.copy(stanceCenter);
  }

  function grappleJumpReady() {
    return Boolean(rope?.jumpWindow > 0 && coyote > 0);
  }

  function launchGrappleJump() {
    direction.subVectors(rope.anchor.position, current).y = 0;
    direction.normalize();
    const forwardBoost = THREE.MathUtils.clamp(19 - velocity.dot(direction), 0, 11);
    velocity.addScaledVector(direction, forwardBoost);
    velocity.y = Math.max(velocity.y, 16.2);

    // The jump needs a slack cable so it can rise above the attachment point.
    feedCable(6);
    grappleJumpFlash = 0.45;
  }

  function feedCable(amount) {
    if (!rope) return;
    ropeOrigin.copy(current).y += ROPE_HEIGHT;
    rope.autoReel = false;
    rope.slowFor = 0;
    rope.takeUpLeft = 0;
    rope.reelSpeed = 0;
    rope.jumpWindow = 0;
    rope.length = Math.min(MAX_RANGE, Math.max(rope.length, ropeOrigin.distanceTo(rope.anchor.position)) + amount);
  }

  function pullRope(input) {
    ropeOrigin.copy(current).y += ROPE_HEIGHT;
    const anchor = rope.anchor.position;
    rope.blockedFor = surfaces.clear(ropeOrigin, anchor) ? 0 : rope.blockedFor + STEP;
    const distance = radial.subVectors(ropeOrigin, anchor).length();
    rope.tension = 0;
    if (distance < 0.001) return;
    radial.multiplyScalar(1 / distance);
    const facing = -radial.dot(input.view);
    rope.facingAwayFor = facing < LOOK_AWAY_LIMIT ? rope.facingAwayFor + STEP : 0;
    if (rope.blockedFor > 0.075 || rope.facingAwayFor >= LOOK_AWAY_GRACE) {
      release();
      return;
    }

    if (rope.autoReel && rope.takeUpLeft === 0 && !input.reel) {
      const speedSq = velocity.lengthSq();
      if (speedSq < 16) rope.slowFor += STEP;
      else if (speedSq > 49 || rope.slowFor < 0.18) rope.slowFor = 0;
    }
    const recovering = !input.reel && rope.slowFor >= 0.18;
    if (input.feed) {
      feedCable(13 * STEP);
    } else if (input.reel || rope.takeUpLeft > 0 || recovering) {
      // A short motor pull gets the swing going; turning across the cable eases the reel-in.
      let speed = 9 + 5 * THREE.MathUtils.clamp(facing, 0, 1);
      if (recovering) {
        // Take up idle slack without a snap, then pull until swing speed returns.
        rope.length = Math.min(rope.length, Math.max(MIN_REEL_LENGTH, distance + 0.25));
        speed = 7;
      }
      if (input.reel) speed = 20;
      rope.reelSpeed = THREE.MathUtils.damp(rope.reelSpeed, speed, 17, STEP);
      const takeUp = input.reel || recovering ? rope.reelSpeed * STEP : Math.min(rope.reelSpeed * STEP, rope.takeUpLeft);
      const minimum = input.reel || recovering ? MIN_REEL_LENGTH : MIN_SWING_LENGTH;
      rope.length -= Math.min(takeUp, Math.max(0, rope.length - minimum));
      rope.takeUpLeft = Math.max(0, rope.takeUpLeft - takeUp);
    } else {
      rope.reelSpeed = 0;
    }

    // Solve a maximum distance, including the next step's tangential travel and gravity.
    // A slack cable never pushes. Under tension only the outward radial velocity changes.
    change.copy(velocity).y += GRAVITY * (ground ? 1 : AIR_GRAPPLE_GRAVITY_SCALE) * STEP;
    const outward = change.dot(radial);
    const tangentDistanceSq = Math.max(0, change.lengthSq() - outward * outward) * STEP * STEP;
    const allowedRadius = Math.sqrt(Math.max(0, rope.length ** 2 - tangentDistanceSq));
    const radialLimit = Math.max(-18, (allowedRadius - distance) * (distance > rope.length ? 0.32 : 1) / STEP);
    const correction = THREE.MathUtils.clamp(outward - radialLimit, 0, MAX_PULL * STEP);
    velocity.addScaledVector(radial, -correction);
    rope.tension = correction / (MAX_PULL * STEP);
  }

  function steer(input) {
    const topSpeed = input.sprint ? 12.5 : 8.5;
    if (ground) {
      planar.copy(velocity).sub(groundVelocity).projectOnPlane(ground);
      if (crouched) {
        const speed = planar.length();
        const nextSpeed = slideLeft > 0 ? Math.max(0, speed - slideDecel * STEP) : 0;
        if (speed > 0) velocity.addScaledVector(planar, nextSpeed / speed - 1);
      } else if (input.move.lengthSq() > 0) {
        direction.copy(input.move).projectOnPlane(ground).normalize();
        const along = planar.dot(direction);
        velocity.addScaledVector(direction, THREE.MathUtils.clamp(topSpeed - along, -10 * STEP, 46 * STEP));
        change.copy(planar).addScaledVector(direction, -along);
        velocity.addScaledVector(change, -Math.min(1, 8 * STEP));
      } else {
        velocity.addScaledVector(planar, -Math.min(1, 6 * STEP));
      }
    } else if (rope) {
      change.copy(input.move);
      ropeOrigin.copy(current).y += ROPE_HEIGHT;
      radial.subVectors(ropeOrigin, rope.anchor.position);
      // Steer normally with slack in the line; pump the swing as the cable goes taut.
      if (radial.length() >= rope.length - 0.2) change.projectOnPlane(radial.normalize());
      const steering = velocity.dot(change) < 0 ? 32 : 22;
      velocity.addScaledVector(change, steering * STEP);
    } else {
      // Air steering can redirect inherited momentum without adding speed above running pace.
      planar.set(velocity.x, 0, velocity.z);
      change.copy(planar).addScaledVector(input.move, 7 * STEP);
      change.clampLength(0, Math.max(topSpeed, planar.length()));
      velocity.x = change.x;
      velocity.z = change.z;
    }
    if (!ground) velocity.multiplyScalar(1 - 0.08 * STEP);
  }

  function wallClimb(input) {
    const grappleClimb = releasedGrapple && !climbedSinceLanding && jumpBuffer > 0;
    if (climbLimit === null && !grappleClimb) return false;
    const limit = climbLimit ?? current.y + WALL_CLIMB_HEIGHT;
    const roofClearance = trainClimbTop(climbTrain);
    const remaining = Math.min(limit, roofClearance) - current.y;
    const pushing = climbWall === null ? input.move.lengthSq() > 0 : input.move.dot(wallNormal) < -0.35;
    if (!ground && !crouched && !hook && !rope && pushing && remaining > 0.001) {
      // Check near the soles so the player keeps climbing until their feet clear a ledge.
      foot.copy(current).y -= CAPSULE_HALF_STEM + CAPSULE_RADIUS - 0.025;
      if (climbWall === null) direction.copy(input.move).normalize();
      else direction.copy(wallNormal).negate();
      const range = CAPSULE_RADIUS + 0.22;
      const low = world.castRayAndGetNormal(new RAPIER.Ray(foot, direction), range, true, STATIC);
      let hit = low;
      // At an open doorway the floor probe sees no wall. Grab the overhead lip
      // instead, while the capsule stays outside the carriage until roof height.
      if (!hit && !climbTrain && climbWall === null) {
        for (const height of [0.8, 1.7]) {
          foot.copy(current).y += height;
          const upper = world.castRayAndGetNormal(new RAPIER.Ray(foot, direction), range, true, STATIC);
          const car = upper?.collider.parent()?.userData?.trainCar;
          if (!car || foot.y < car.roofY - 0.29 || foot.y > car.roofY) continue;
          hit = upper;
          break;
        }
      }
      const train = hit?.collider.parent()?.userData?.trainCar;
      const exterior = !train || change.subVectors(current, train.body.translation()).dot(hit.normal) > 1.2;
      if (hit && (train ? exterior : climbableWalls.has(hit.collider.handle)) && Math.abs(hit.normal.y) < 0.1 &&
        input.move.dot(hit.normal) < -0.35 && (climbWall === null || (climbTrain ? climbTrain === train : climbWall === hit.collider.handle))) {
        if (climbWall === null) {
          // An airborne climb after a grapple measures its rise from the wall grab.
          climbLimit ??= current.y + WALL_CLIMB_HEIGHT;
          climbedSinceLanding = true;
          jumpBuffer = 0;
        }
        climbWall = hit.collider.handle;
        climbTrain = train ?? null;
        wallNormal.copy(hit.normal);
        velocity.copy(wallNormal).multiplyScalar(low ? -WALL_CLIMB_PUSH : 0);
        if (climbTrain) {
          climbTrain.carry(current, planar);
          velocity.add(planar);
        }
        velocity.y = Math.min(WALL_CLIMB_SPEED, (Math.min(climbLimit, trainClimbTop(climbTrain)) - current.y) / STEP);
        return true;
      }
      if (climbWall === null) return false;
      if (!hit && climbTrain) {
        climbTrain.carry(current, velocity);
        velocity.y = Math.min(WALL_CLIMB_SPEED, remaining / STEP);
        return true;
      }
      // Carry the player onto a low ledge once their feet clear the face.
      if (!hit) velocity.copy(wallNormal).multiplyScalar(-WALL_CLIMB_PUSH);
    }
    if (climbTrain && pushing && !crouched && !hook && !rope && current.y >= roofClearance - 0.001) {
      climbTrain.carry(current, velocity);
      velocity.addScaledVector(wallNormal, -WALL_CLIMB_PUSH);
    }
    if (climbWall !== null) velocity.y = Math.min(0, velocity.y);
    climbLimit = climbWall = climbTrain = null;
    return false;
  }

  function prepareStep(input) {
    previous.copy(current);
    velocity.copy(body.linvel());
    jumpCooldown = Math.max(0, jumpCooldown - STEP);
    jumpBuffer = Math.max(0, jumpBuffer - STEP);
    grappleJumpFlash = Math.max(0, grappleJumpFlash - STEP);
    const wasGrounded = Boolean(ground);
    const wasCrouched = crouched;
    groundVelocity.set(0, 0, 0);
    trainSupport = null;
    ground = jumpCooldown === 0 && velocity.y < 4.5 ? groundNormal() : null;
    // Keep the player's own movement relative to the train as it accelerates and turns.
    if (trainSupport && trainSupport === lastTrain) velocity.sub(lastCarry).add(groundVelocity);
    lastTrain = trainSupport;
    lastCarry.copy(groundVelocity);
    if (ground) releasedGrapple = climbedSinceLanding = false;
    coyote = ground ? 0.10 : Math.max(0, coyote - STEP);
    updateStance(input.slide);

    if ((rope ?? hook)?.anchor.refresh?.() === false) release();
    updateHook();
    if (input.slide && ground && slideLeft === 0 && (!wasGrounded || !wasCrouched)) {
      const speed = planar.copy(velocity).sub(groundVelocity).projectOnPlane(ground).length();
      if (speed >= 5) {
        slideLeft = SLIDE_DURATION;
        slideDecel = speed / SLIDE_DURATION;
      }
    }
    steer(input);
    if (ground) slideLeft = Math.max(0, slideLeft - STEP);
    const waitingForCatch = hook?.floorTarget && (1 - hook.progress) * hook.flightTime <= jumpBuffer;
    if (jumpBuffer > 0 && coyote > 0 && !waitingForCatch) {
      if (grappleJumpReady()) launchGrappleJump();
      else {
        velocity.y = Math.max(velocity.y, 9.2);
        if (!crouched && !hook && !rope) climbLimit = current.y + WALL_CLIMB_HEIGHT;
      }
      jumpBuffer = coyote = 0;
      jumpCooldown = 0.16;
      ground = null;
    }
    const climbing = wallClimb(input);
    if (rope) {
      rope.jumpWindow = Math.max(0, rope.jumpWindow - STEP);
      pullRope(input);
    }
    body.setLinvel(velocity, true);
    const gravityScale = climbing ? 0 : !ground && (hook || rope) ? AIR_GRAPPLE_GRAVITY_SCALE : 1;
    if (body.gravityScale() !== gravityScale) body.setGravityScale(gravityScale, true);
  }

  function finishStep() {
    current.copy(body.translation());
    velocity.copy(body.linvel());
    if (climbWall !== null && velocity.y <= 0) climbLimit = climbWall = climbTrain = null;
    if (bounds) {
      const x = THREE.MathUtils.clamp(current.x, bounds.x - bounds.halfSize, bounds.x + bounds.halfSize);
      const z = THREE.MathUtils.clamp(current.z, bounds.z - bounds.halfSize, bounds.z + bounds.halfSize);
      if (current.x !== x || current.z !== z) {
        if ((current.x - x) * velocity.x > 0) velocity.x = 0;
        if ((current.z - z) * velocity.z > 0) velocity.z = 0;
        current.set(x, current.y, z);
        body.setTranslation(current, true);
        body.setLinvel(velocity, true);
      }
    }
    if (rope) {
      // Check the actual hook point against the player's capsule, not the cable length.
      change.subVectors(rope.anchor.position, current);
      const halfStem = crouched ? CROUCH_HALF_STEM : CAPSULE_HALF_STEM;
      change.y -= THREE.MathUtils.clamp(change.y, -halfStem, halfStem);
      if (change.lengthSq() <= ENDPOINT_REACH ** 2) release();
    }
  }

  function step(input) {
    prepareStep(input);
    world.step();
    finishStep();
  }

  function shotHit(origin, aim, range, filter) {
    return world.castRay(new RAPIER.Ray(origin, aim), range, true, undefined, undefined, undefined, body, filter);
  }

  return {
    current, previous, velocity, surfaces, climbableWalls, fireHook, release, reset, step, prepareStep, finishStep, lineClear, surfaceTarget, shotHit,
    touchesSide(other) {
      let touching = false;
      world.contactPair(capsule, other, (manifold) => {
        if (manifold.numSolverContacts() > 0 && Math.abs(manifold.normal().y) < 0.64) touching = true;
      });
      return touching;
    },
    ownsCollider(collider) { return collider.parent()?.handle === body.handle; },
    push(impulse) { body.applyImpulse(impulse, true); },
    setEnabled(enabled) { body.setEnabled(enabled); },
    cancelActions() {
      release();
      jumpBuffer = slideLeft = 0;
      climbLimit = climbWall = climbTrain = null;
      releasedGrapple = false;
    },
    get aimStatus() { return aimStatus; },
    remove() { world.removeRigidBody(body); },
    setBounds(area) { bounds = area; },
    queueJump() { jumpBuffer = 0.13; },
    slacken() { feedCable(0.85); },
    get rope() { return rope; },
    get hook() { return hook; },
    get grounded() { return Boolean(ground); },
    get crouched() { return crouched; },
    get height() { return 2 * (CAPSULE_RADIUS + (crouched ? CROUCH_HALF_STEM : CAPSULE_HALF_STEM)); },
    get grappleJumpReady() { return grappleJumpReady(); },
    get grappleJumpFlash() { return grappleJumpFlash > 0; },
  };
}
