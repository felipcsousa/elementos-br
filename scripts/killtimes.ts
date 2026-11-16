import { World } from '../src/sim/world';
const w = new World(2, 'fire', 'Bot0', 16, true);
const times: string[] = [];
let zoneDeaths = 0;
while (!w.over && w.tick < 30 * 600) {
  w.step(new Map());
  for (const e of w.events) if (e.type === 'kill') { times.push(w.time.toFixed(0) + (e.killer < 0 ? 'z' : '')); if (e.killer < 0) zoneDeaths++; }
  w.events.length = 0;
  if (w.tick === 30 * 5) {
    const ps = w.players;
    let minD = 99; for (const a of ps) for (const b of ps) if (a !== b) minD = Math.min(minD, Math.hypot(a.x - b.x, a.y - b.y));
    console.log('min dist at 5s', minD.toFixed(1));
  }
}
console.log(times.join(' '), 'zoneDeaths', zoneDeaths);
