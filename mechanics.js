'use strict';

const types = new Set(['shaft', 'turn_crank', 'small_gear', 'large_gear']);
const gears = new Set(['small_gear', 'large_gear']);
const axes = new Set(['x', 'y', 'z']);
const directions = [
  [1, 0, 0, 'x'], [-1, 0, 0, 'x'],
  [0, 1, 0, 'y'], [0, -1, 0, 'y'],
  [0, 0, 1, 'z'], [0, 0, -1, 'z']
];
const crankRpm = 32;
const crankCapacity = 256;
const turnDuration = 60000 / crankRpm;
const key = (x, y, z) => `${x},${y},${z}`;

function transmission(from, to, direction) {
  if (!from || !to || !types.has(from.placedType) || !types.has(to.placedType) ||
      !axes.has(from.axis) || from.axis !== to.axis) return null;
  if (direction === from.axis) return 1;
  if (!gears.has(from.placedType) || !gears.has(to.placedType)) return null;
  const size = type => type === 'large_gear' ? 2 : 1;
  return -size(from.placedType) / size(to.placedType);
}

function network(worldEdits, start) {
  const first = worldEdits.get(start);
  if (!first || !types.has(first.placedType)) return {error: 'Mechanical source no longer exists.'};
  const speeds = new Map([[start, 1]]);
  const queue = [start];
  for (let index = 0; index < queue.length; index++) {
    const currentKey = queue[index];
    const current = worldEdits.get(currentKey);
    for (const [dx, dy, dz, direction] of directions) {
      const nextKey = key(current.x + dx, current.y + dy, current.z + dz);
      const next = worldEdits.get(nextKey);
      const multiplier = transmission(current, next, direction);
      if (multiplier === null) continue;
      const speed = speeds.get(currentKey) * multiplier;
      if (!Number.isFinite(speed) || Math.abs(speed) > 1024) return {error: 'Mechanical speed is too high.'};
      if (speeds.has(nextKey)) {
        if (Math.abs(speeds.get(nextKey) - speed) > 1e-8) return {error: 'Conflicting mechanical connections.'};
        continue;
      }
      if (speeds.size >= 2048) return {error: 'Mechanical network is too large.'};
      speeds.set(nextKey, speed);
      queue.push(nextKey);
    }
  }
  return {speeds};
}

function createRuntime() {
  const angles = new Map();
  const active = [];
  function settle(now) {
    for (let i = active.length - 1; i >= 0; i--) {
      const turn = active[i];
      if (now < turn.startAt + turnDuration) continue;
      for (const part of turn.parts) {
        angles.set(part.key, (part.angle + part.multiplier * Math.PI * 2) % (Math.PI * 2));
      }
      active.splice(i, 1);
    }
  }
  function begin(worldEdits, source, now) {
    settle(now);
    if (worldEdits.get(source)?.placedType !== 'turn_crank') return {error: 'Crank no longer exists.'};
    const result = network(worldEdits, source);
    if (result.error) return result;
    if (active.some(turn => turn.parts.some(part => result.speeds.has(part.key)))) {
      return {error: 'This mechanical network is still turning.'};
    }
    const turn = {startAt: now, duration: turnDuration, parts: Array.from(result.speeds, ([partKey, multiplier]) => ({
      key: partKey, multiplier, angle: angles.get(partKey) || 0
    }))};
    active.push(turn);
    return {turn, serverNow: now};
  }
  function locked(x, y, z, now) {
    settle(now);
    return active.some(turn => turn.parts.some(part => {
      const [px, py, pz] = part.key.split(',').map(Number);
      return Math.abs(x - px) + Math.abs(y - py) + Math.abs(z - pz) <= 1;
    }));
  }
  function snapshot(now) {
    settle(now);
    return {serverNow: now, angles: Array.from(angles), active: active.slice()};
  }
  return {begin, locked, snapshot, remove: partKey => angles.delete(partKey)};
}

module.exports = {types, axes, crankRpm, crankCapacity, turnDuration, key, network, transmission, createRuntime};
