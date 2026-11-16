import { World } from '../src/sim/world';
import { TICK_RATE } from '../src/sim/config';

for (const seed of [1, 2, 3]) {
  const w = new World(seed, 'fire', 'Bot0', 16, true);
  const t0 = performance.now();
  const counts: Record<string, number> = {};
  let kills = 0;
  while (!w.over && w.tick < TICK_RATE * 60 * 8) {
    w.step(new Map());
    for (const e of w.events) {
      if (e.type === 'cast') counts[e.ability] = (counts[e.ability] ?? 0) + 1;
      if (e.type === 'kill') kills++;
      if (e.type === 'combo') counts['combo:' + e.kind] = (counts['combo:' + e.kind] ?? 0) + 1;
    }
    w.events.length = 0;
  }
  const ms = performance.now() - t0;
  const win = w.players.find((p) => p.id === w.winnerId);
  console.log(`seed ${seed}: over=${w.over} t=${w.time.toFixed(0)}s kills=${kills} winner=${win?.name}(${win?.primary}, lvl ${win?.level}, ${win?.kills}k) ms/tick=${(ms / w.tick).toFixed(3)} objs=${w.map.objects.length} spawns=${w.map.spawns.length} effects=${w.effects.length}`);
  console.log('  ', JSON.stringify(counts));
}
