import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { cycle, Edge, Mode, Person } from './amigo-secreto-cycle';

type Actor = { id: number; role: string; restauranteId: number | null; impersonating?: boolean };
type Draft = { name: string; countryCode: string; mode: Mode; participants: Person[]; fixed: Edge[] };
const projection = { id: true, name: true, countryCode: true, mode: true, status: true, participants: true, fixed: true, createdAt: true, finalizedAt: true, actorId: true } as const;

@Injectable()
export class AmigoSecretoService {
  constructor(private readonly prisma: PrismaService) {}

  private async authorized(restauranteId: number, actor: Actor) {
    if (!Number.isInteger(restauranteId) || restauranteId <= 0 || !actor || actor.role !== UserRole.ADMIN || actor.restauranteId !== restauranteId || actor.impersonating) throw new ForbiddenException();
    if (!await this.prisma.restaurante.findFirst({ where: { id: restauranteId, ativo: true }, select: { id: true } })) throw new ForbiddenException();
  }

  private async get(restauranteId: number, id: number) {
    if (!Number.isInteger(id) || id <= 0) throw new NotFoundException();
    const entry = await this.prisma.amigoSecreto.findFirst({ where: { id, restauranteId } });
    if (!entry) throw new NotFoundException();
    return entry;
  }

  private async validate(input: Draft, restauranteId: number) {
    if (!input || Object.keys(input).sort().join(',') !== 'countryCode,fixed,mode,name,participants' || typeof input.name !== 'string' || !input.name.trim() || input.name.length > 150 || typeof input.countryCode !== 'string' || !/^[1-9]\d{0,2}$/.test(input.countryCode.replace(/^\+/, '')) || !Array.isArray(input.participants) || !Array.isArray(input.fixed) || input.fixed.length > 200) throw new BadRequestException('Nome, país ou participantes inválidos.');
    const names = new Set<string>(); const phones = new Set<string>(); const employees = new Set<number>();
    for (const person of input.participants) {
      if (!person || Object.keys(person).sort().join(',') !== (person.employeeId === undefined ? 'id,name,phone' : 'employeeId,id,name,phone') || typeof person.id !== 'string' || !person.id || person.id.length > 100 || typeof person.name !== 'string' || !person.name.trim() || person.name.length > 150 || typeof person.phone !== 'string' || person.phone.length > 40) throw new BadRequestException('Participante inválido.');
      const name = person.name.trim().toLocaleLowerCase('pt-BR');
      const phone = normalizePhone(person.phone, input.countryCode);
      if (!phone || names.has(name) || phones.has(phone)) throw new BadRequestException('Telefone inválido ou participantes duplicados.');
      names.add(name); phones.add(phone);
      if (person.employeeId !== undefined) {
        if (!Number.isInteger(person.employeeId) || employees.has(person.employeeId)) throw new BadRequestException('Funcionário duplicado ou inválido.');
        employees.add(person.employeeId);
      }
    }
    cycle(input.participants, input.mode, input.fixed);
    if (employees.size) {
      const valid = await this.prisma.usuario.findMany({ where: { id: { in: [...employees] }, restauranteId, role: UserRole.COLLABORATOR, ativo: true, aprovado: true }, select: { id: true } });
      if (valid.length !== employees.size) throw new BadRequestException('Funcionário não elegível neste restaurante.');
    }
  }

  async list(restauranteId: number, actor: Actor) {
    await this.authorized(restauranteId, actor);
    const entries = await this.prisma.amigoSecreto.findMany({ where: { restauranteId }, select: { ...projection, pairs: true }, orderBy: { createdAt: 'desc' }, take: 100 });
    return entries.map(({ pairs, ...entry }) => ({ ...entry, drawn: pairs !== null }));
  }
  async detail(restauranteId: number, actor: Actor, id: number) {
    await this.authorized(restauranteId, actor);
    const entry = await this.prisma.amigoSecreto.findFirst({ where: { id, restauranteId }, select: { ...projection, pairs: true } });
    if (!entry) throw new NotFoundException();
    const { pairs, ...detail } = entry;
    return { ...detail, drawn: pairs !== null };
  }
  async pairs(restauranteId: number, actor: Actor, id: number) {
    await this.authorized(restauranteId, actor);
    const entry = await this.get(restauranteId, id);
    if (entry.mode === 'secret' || !entry.pairs) throw new NotFoundException();
    return { pairs: entry.pairs };
  }
  async create(restauranteId: number, actor: Actor, input: Draft) {
    await this.authorized(restauranteId, actor);
    await this.validate(input, restauranteId);
    return this.prisma.amigoSecreto.create({ data: { restauranteId, actorId: actor.id, name: input.name.trim(), countryCode: input.countryCode, mode: input.mode, participants: input.participants as unknown as Prisma.InputJsonValue, fixed: input.fixed as unknown as Prisma.InputJsonValue }, select: projection });
  }
  async update(restauranteId: number, actor: Actor, id: number, input: Draft) {
    await this.authorized(restauranteId, actor);
    const entry = await this.get(restauranteId, id);
    if (entry.status !== 'DRAFT') throw new ConflictException('Finalizado: crie novo sorteio para alterações.');
    await this.validate(input, restauranteId);
    const result = await this.prisma.amigoSecreto.updateMany({ where: { id, restauranteId, status: 'DRAFT', name: entry.name, countryCode: entry.countryCode, mode: entry.mode, participants: { equals: entry.participants as Prisma.InputJsonValue }, fixed: { equals: entry.fixed as Prisma.InputJsonValue }, pairs: entry.pairs ? { equals: entry.pairs as Prisma.InputJsonValue } : { equals: Prisma.DbNull } }, data: { name: input.name.trim(), countryCode: input.countryCode, mode: input.mode, participants: input.participants as unknown as Prisma.InputJsonValue, fixed: input.fixed as unknown as Prisma.InputJsonValue, pairs: Prisma.DbNull } });
    if (result.count !== 1) throw new ConflictException('Sorteio alterado simultaneamente.');
    return this.detail(restauranteId, actor, id);
  }
  async draw(restauranteId: number, actor: Actor, id: number) {
    await this.authorized(restauranteId, actor);
    const entry = await this.get(restauranteId, id);
    if (entry.status !== 'DRAFT') throw new ConflictException('Finalizado: não é possível sortear novamente.');
    const people = entry.participants as Person[]; const fixed = entry.fixed as Edge[];
    await this.validate({ name: entry.name, countryCode: entry.countryCode, mode: entry.mode as Mode, participants: people, fixed }, restauranteId);
    const pairs = cycle(people, entry.mode as Mode, fixed);
    const result = await this.prisma.amigoSecreto.updateMany({ where: { id, restauranteId, status: 'DRAFT', name: entry.name, countryCode: entry.countryCode, mode: entry.mode, participants: { equals: entry.participants as Prisma.InputJsonValue }, fixed: { equals: entry.fixed as Prisma.InputJsonValue }, pairs: entry.pairs ? { equals: entry.pairs as Prisma.InputJsonValue } : { equals: Prisma.DbNull } }, data: { pairs: pairs as unknown as Prisma.InputJsonValue } });
    if (result.count !== 1) throw new ConflictException('Sorteio alterado simultaneamente.');
    return entry.mode === 'secret' ? { id, pairs: undefined } : { id, pairs };
  }
  async finalize(restauranteId: number, actor: Actor, id: number) {
    await this.authorized(restauranteId, actor);
    const entry = await this.get(restauranteId, id);
    if (entry.status !== 'DRAFT' || !entry.pairs) throw new ConflictException('Sorteie antes de finalizar; sorteio já finalizado não muda.');
    const result = await this.prisma.amigoSecreto.updateMany({ where: { id, restauranteId, status: 'DRAFT', pairs: { equals: entry.pairs as Prisma.InputJsonValue } }, data: { status: 'FINAL', finalizedAt: new Date() } });
    if (result.count !== 1) throw new ConflictException('Sorteio alterado simultaneamente.');
    return { id, status: 'FINAL' };
  }
  async reveal(restauranteId: number, actor: Actor, id: number) {
    await this.authorized(restauranteId, actor);
    return this.prisma.$transaction(async tx => {
      const entry = await tx.amigoSecreto.findFirst({ where: { id, restauranteId, status: 'FINAL' }, select: { pairs: true } });
      if (!entry?.pairs) throw new NotFoundException();
      await tx.amigoSecretoRevelacao.create({ data: { sorteioId: id, actorId: actor.id, restauranteId } });
      return { pairs: entry.pairs };
    });
  }
}

export function normalizePhone(raw: string, countryCode: string): string | null {
  const code = countryCode.trim().replace(/^\+/, '');
  if (!/^[1-9]\d{0,2}$/.test(code) || !/^[+\d\s().-]+$/.test(raw.trim())) return null;
  const digits = raw.replace(/\D/g, '');
  // Prefixo sem + curto demais é ambíguo; nunca duplicar DDI e arriscar outro destinatário.
  const minNational = code === '55' || code === '1' ? 10 : code === '351' ? 9 : 8;
  if (!raw.trim().startsWith('+') && digits.startsWith(code) && digits.length >= minNational && digits.length < code.length + minNational && code !== '55' && code !== '1') return null;
  const full = raw.trim().startsWith('+') ? digits : digits.startsWith(code) && digits.length >= code.length + minNational ? digits : code + digits;
  if (!/^[1-9]\d{7,14}$/.test(full)) return null;
  if (full.startsWith('55') && !/^55[1-9]\d(?:[2-9]\d{7,8})$/.test(full)) return null;
  return full;
}
