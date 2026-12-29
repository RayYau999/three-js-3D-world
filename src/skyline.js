// Local +Z follows the loop clockwise, +X is the outside of the viaduct.
export const PLATFORM = 16.5;
export const STATION_STAIRS = { across: 9.79, bottom: 14, top: -12, landing: -14, street: 0.14 };
export const LANE = 1.85;
export const DWELL = 8;
const SPEED = 60 / 3.6;
const RADIUS = 19;
const corners = [[-144, -144], [144, -144], [144, 0], [0, 0], [0, 144], [-144, 144]];
export const stations = [
  { name: 'Civic Center', x: 36, z: -144, edge: 0, color: '#4fc6cd' },
  { name: 'East Gardens', x: 144, z: -40, edge: 1, color: '#9bc579' },
  { name: 'Old Quarter', x: 0, z: 40, edge: 3, color: '#ed9962' },
  { name: 'Ironworks', x: -40, z: 144, edge: 4, color: '#e56a50' },
  { name: 'West Docks', x: -144, z: -36, edge: 5, color: '#7d9ce4' },
];
const wrap = (n, size) => ((n % size) + size) % size;

// Exact circular fillets and straight tangents. Each track has its own arc
// lengths so coupled cars don't bunch together on the inside of a curve.
export function buildTrack(offset = 0) {
  const parts = [];
  let length = 0;
  for (let i = 0; i < corners.length; i++) {
    const [x, z] = corners[i];
    const [ex, ez] = corners[(i + 1) % corners.length];
    const [nx, nz] = corners[(i + 2) % corners.length];
    const dx = Math.sign(ex - x), dz = Math.sign(ez - z);
    const turn = dz * Math.sign(nx - ex) - dx * Math.sign(nz - ez);
    const yaw = Math.atan2(dx, dz);
    const straight = Math.hypot(ex - x, ez - z) - 2 * RADIUS;
    parts.push({ x: x + dx * RADIUS + offset * dz, z: z + dz * RADIUS - offset * dx,
      yaw, start: length, length: straight, turn: 0 });
    length += straight;
    const radius = RADIUS - offset * turn;
    const arc = Math.PI / 2 * radius;
    parts.push({ x: ex - dx * RADIUS + dz * turn * RADIUS, z: ez - dz * RADIUS - dx * turn * RADIUS,
      yaw, start: length, length: arc, turn, radius });
    length += arc;
  }
  const stops = stations.map(({ x, z, edge }) => {
    const part = parts[edge * 2];
    return part.start + (x - part.x) * Math.sin(part.yaw) + (z - part.z) * Math.cos(part.yaw);
  });
  function at(distance, out = {}) {
    const s = wrap(distance, length);
    const part = parts.find((p) => s < p.start + p.length) ?? parts[0];
    const d = s - part.start;
    const yaw = part.yaw + (part.turn ? part.turn * d / part.radius : 0);
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    out.yaw = yaw;
    out.x = part.x + (part.turn ? -part.turn * part.radius * cos : sin * d);
    out.z = part.z + (part.turn ? part.turn * part.radius * sin : cos * d);
    return out;
  }
  return { parts, length, stops, at };
}

export const centerLine = buildTrack();
const poses = centerLine.stops.map((s) => centerLine.at(s));

export function platformPoint(index, across, along, lift = 0) {
  const { x, z, yaw } = poses[index];
  return { x: x + across * Math.cos(yaw) + along * Math.sin(yaw), y: PLATFORM + lift,
    z: z - across * Math.sin(yaw) + along * Math.cos(yaw) };
}

export function platformAt(position) {
  if (position.y < PLATFORM - 0.1 || position.y > PLATFORM + 3.6) return null;
  for (const [index, pose] of poses.entries()) {
    const dx = position.x - pose.x, dz = position.z - pose.z;
    const across = dx * Math.cos(pose.yaw) - dz * Math.sin(pose.yaw);
    const along = dx * Math.sin(pose.yaw) + dz * Math.cos(pose.yaw);
    if (Math.abs(across) >= 3.4 && Math.abs(across) <= 8.05 && Math.abs(along) <= 19) return { index, across, along };
  }
  return null;
}

export function stationStairPath(index, side) {
  const { across, bottom, top, landing, street } = STATION_STAIRS;
  return [platformPoint(index, side * across, bottom + 1.4, street - PLATFORM),
    platformPoint(index, side * across, bottom, street - PLATFORM),
    platformPoint(index, side * across, top), platformPoint(index, side * across, landing),
    platformPoint(index, side * 6.4, landing)];
}

export function stationAccessAt(position) {
  const deck = platformAt(position);
  if (deck) return deck;
  const { across: center, bottom, top, landing, street } = STATION_STAIRS;
  for (const [index, pose] of poses.entries()) {
    const dx = position.x - pose.x, dz = position.z - pose.z;
    const across = dx * Math.cos(pose.yaw) - dz * Math.sin(pose.yaw);
    const along = dx * Math.sin(pose.yaw) + dz * Math.cos(pose.yaw);
    if (Math.abs(Math.abs(across) - center) > 1.45 || along < landing - 1.5 || along > bottom) continue;
    const floor = street + Math.min(1, (bottom - along) / (bottom - top)) * (PLATFORM - street);
    if (position.y >= floor + 0.35 && position.y < floor + 2.5) return { index, across, along, onStairs: true };
  }
  return null;
}

export const routes = [1, -1].map((side) => {
  const track = buildTrack(side * LANE);
  const legs = [];
  let cycle = 0;
  for (let i = 0; i < stations.length; i++) {
    const station = wrap(2 + side * i, stations.length);
    const next = wrap(station + side, stations.length);
    const start = track.stops[station];
    const length = wrap(side * (track.stops[next] - start), track.length);
    const ramp = Math.min(3.5, length / SPEED);
    const run = length / SPEED + ramp;
    legs.push({ station, next, start, length, ramp, run, time: cycle });
    cycle += DWELL + run;
  }
  function service(clock, state) {
    const t = wrap(clock, cycle);
    const leg = legs.find((leg) => t < leg.time + DWELL + leg.run) ?? legs[0];
    const elapsed = t - leg.time;
    const driving = Math.max(0, elapsed - DWELL);
    const remaining = leg.run - driving;
    const { ramp } = leg;
    const travelled = driving < ramp ? SPEED * driving ** 2 / (2 * ramp) :
      remaining < ramp ? leg.length - SPEED * remaining ** 2 / (2 * ramp) : SPEED * (driving - ramp / 2);
    state.distance = leg.start + side * travelled;
    state.speed = SPEED * Math.min(1, driving / ramp, remaining / ramp);
    state.open = Math.max(0, Math.min(1, elapsed / 0.65, (DWELL - elapsed) / 0.65));
    state.station = elapsed < DWELL ? leg.station : null;
    state.next = leg.next;
    state.eta = DWELL + leg.run - elapsed;
    state.departure = Math.max(0, DWELL - elapsed);
  }
  function arrival(clock, station) {
    const leg = legs.find((leg) => leg.station === station);
    const elapsed = wrap(clock + offset - leg.time, cycle / 2);
    return elapsed < DWELL ? 0 : cycle / 2 - elapsed;
  }
  const offset = side > 0 ? 0 : cycle / 2 - 26;
  return { track, cycle, side, offset, service, arrival };
});
