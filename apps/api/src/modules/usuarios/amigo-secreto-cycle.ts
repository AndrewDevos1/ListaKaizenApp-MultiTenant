import { BadRequestException } from '@nestjs/common';
import { randomInt } from 'crypto';

export type Person = { id: string; name: string; phone: string; employeeId?: number };
export type Edge = { giverId: string; receiverId: string };
export type Mode = 'random' | 'manual' | 'secret';

export function cycle(people: Person[], mode: Mode, fixed: Edge[]): Edge[] {
  const ids = people.map(p => p.id);
  if (ids.length < 2 || ids.length > 200 || new Set(ids).size !== ids.length || !['random', 'manual', 'secret'].includes(mode)) throw new BadRequestException('Participantes ou modo inválidos.');
  if (mode !== 'secret' && fixed.length) throw new BadRequestException('Preferências disponíveis apenas no modo sigiloso.');
  const next = new Map<string, string>();
  const targets = new Set<string>();
  for (const edge of fixed) {
    if (!edge || Object.keys(edge).sort().join(',') !== 'giverId,receiverId' || !ids.includes(edge.giverId) || !ids.includes(edge.receiverId) || edge.giverId === edge.receiverId || next.has(edge.giverId) || targets.has(edge.receiverId)) throw new BadRequestException('Preferências conflitantes ou inválidas.');
    next.set(edge.giverId, edge.receiverId); targets.add(edge.receiverId);
  }
  const starts = ids.filter(id => !targets.has(id));
  const chains: string[][] = [];
  for (const start of starts) {
    const chain = [start];
    while (next.has(chain.at(-1)!)) {
      const dest = next.get(chain.at(-1)!)!;
      if (chain.includes(dest)) throw new BadRequestException('Preferências formam subciclo inviável.');
      chain.push(dest);
    }
    chains.push(chain);
  }
  if (chains.flat().length !== ids.length) {
    if (next.size !== ids.length) throw new BadRequestException('Preferências formam subciclo inviável.');
    let current = ids[0]; const seen = new Set<string>();
    while (!seen.has(current)) { seen.add(current); current = next.get(current)!; }
    if (seen.size !== ids.length || current !== ids[0]) throw new BadRequestException('Preferências formam subciclo inviável.');
    return ids.map(giverId => ({ giverId, receiverId: next.get(giverId)! }));
  }
  if (chains.length === 1 && chains[0].length !== ids.length) throw new BadRequestException('Preferências inviáveis: ciclo único impossível.');
  if (mode !== 'manual') for (let i = chains.length - 1; i > 0; i--) { const j = randomInt(i + 1); [chains[i], chains[j]] = [chains[j], chains[i]]; }
  chains.forEach((chain, i) => next.set(chain.at(-1)!, chains[(i + 1) % chains.length][0]));
  return ids.map(giverId => ({ giverId, receiverId: next.get(giverId)! }));
}
