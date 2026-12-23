// Even slots belong to Blue; odd slots belong to Red.
export const TEAM_SPAWNS = [
  { x: 141.8, z: -164, yaw: Math.PI },
  { x: -74.2, z: 168, yaw: 0 },
  { x: 146.2, z: -164, yaw: Math.PI },
  { x: -69.8, z: 168, yaw: 0 },
];
export const MATCH_SIZE = TEAM_SPAWNS.length;
export const teamForSlot = (slot) => slot % 2 === 0 ? 'Blue' : 'Red';
export const ROOM_PATH = '/pvp-rooms';
export const ROOM_ID_LENGTH = 6;
