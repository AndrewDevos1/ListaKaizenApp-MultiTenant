export type Participant = { id: string; name: string; phone: string; employeeId?: number };
export type Pair = { giver: Participant; receiver: Participant };
export type Employee = { id: number; nome: string };

export function normalizePhone(raw: string, countryCode: string): string | null {
  const code = countryCode.trim().replace(/^\+/, '');
  if (!/^[1-9]\d{0,2}$/.test(code) || !/^[+\d\s().-]+$/.test(raw.trim())) return null;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  // Prefixo sem + curto demais é ambíguo; nunca duplicar DDI e arriscar outro destinatário.
  const minNational = code === '55' || code === '1' ? 10 : code === '351' ? 9 : 8;
  if (!raw.trim().startsWith('+') && digits.startsWith(code) && digits.length >= minNational && digits.length < code.length + minNational && code !== '55' && code !== '1') return null;
  const full = raw.trim().startsWith('+') ? digits : digits.startsWith(code) && digits.length >= code.length + minNational ? digits : code + digits;
  if (!/^[1-9]\d{7,14}$/.test(full)) return null;
  // ponytail: Brasil exige DDD e assinante plausíveis; demais países seguem E.164 estrutural.
  if (full.startsWith('55') && (!/^55[1-9]\d(?:[2-9]\d{7,8})$/.test(full) || /^0+$/.test(full.slice(4)))) return null;
  return full; // Não verifica existência de conta WhatsApp.
}

export function parsePaste(text: string, countryCode: string): { groupName: string; participants: Participant[]; errors: string[] } {
  const participants: Participant[] = [];
  const errors: string[] = [];
  const invalidCode = !/^[1-9]\d{0,2}$/.test(countryCode.trim().replace(/^\+/, ''));
  let groupName = '';
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    if (!participants.length && !groupName && !/\d/.test(line) && /amigo\s+secreto/i.test(line)) {
      groupName = line;
      return;
    }
    const match = line.match(/^([^\d()]+?)[\s,;:\t]+(\+?[\d(][\d\s().-]{5,})$/);
    if (!match || !match[1].trim() || !normalizePhone(match[2], countryCode)) {
      errors.push(invalidCode ? 'Código do país inválido: informe de 1 a 3 dígitos, com ou sem +.' : `Linha ${index + 1}: informe nome e telefone válido com DDD (com ou sem 55).`);
      return;
    }
    participants.push({ id: crypto.randomUUID(), name: match[1].trim(), phone: match[2].trim() });
  });
  return { groupName, participants, errors };
}

export function addEmployees(current: Participant[], employees: Employee[]): Participant[] {
  const result = [...current];
  for (const employee of employees) {
    if (!result.some(p => p.employeeId === employee.id)) result.push({ id: crypto.randomUUID(), employeeId: employee.id, name: employee.nome, phone: '' });
  }
  return result;
}

export function validate(participants: Participant[], countryCode: string): string[] {
  const errors: string[] = [];
  if (!/^[1-9]\d{0,2}$/.test(countryCode.trim().replace(/^\+/, ''))) errors.push('Código do país inválido: informe de 1 a 3 dígitos, com ou sem +.');
  if (participants.length < 2) errors.push('Necessita pelo menos 2 participantes.');
  const names = new Set<string>();
  const phones = new Set<string>();
  for (const [index, p] of participants.entries()) {
    const name = p.name.trim().toLocaleLowerCase('pt-BR');
    const phone = normalizePhone(p.phone, countryCode);
    if (!name) errors.push(`Participante ${index + 1}: nome vazio.`);
    else if (names.has(name)) errors.push(`Participante ${index + 1}: nome duplicado.`);
    if (!phone) {
      if (!errors.some(error => error.startsWith('Código do país inválido'))) errors.push(`Participante ${index + 1}: telefone inválido. Confira o DDD e o número (com ou sem 55).`);
    } else if (phones.has(phone)) errors.push(`Participante ${index + 1}: telefone duplicado.`);
    names.add(name);
    if (phone) phones.add(phone);
  }
  return errors;
}

function randomIndex(max: number): number {
  const limit = Math.floor(0x100000000 / max) * max;
  const bytes = new Uint32Array(1);
  do { crypto.getRandomValues(bytes); } while (bytes[0] >= limit);
  return bytes[0] % max;
}

export function draw(participants: Participant[], countryCode: string): Pair[] {
  const errors = validate(participants, countryCode);
  if (errors.length) throw new Error(errors.join(' '));
  const shuffled = [...participants];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.map((giver, index) => ({ giver, receiver: shuffled[(index + 1) % shuffled.length] }));
}

export const DEFAULT_TEMPLATE = 'Olá {giver_name}! Você tirou {receiver_name} no {group_name}!';
export function renderMessage(template: string, pair: Pair, groupName: string): string {
  const values: Record<string, string> = {
    giver_name: pair.giver.name,
    receiver_name: pair.receiver.name,
    group_name: groupName.trim() || 'Amigo Secreto',
    receiver_phone: pair.receiver.phone,
  };
  return template.replace(/\{(giver_name|receiver_name|group_name|receiver_phone)\}/g, (_, key: string) => values[key]);
}
export function whatsappUrl(pair: Pair, countryCode: string, message: string): string {
  const phone = normalizePhone(pair.giver.phone, countryCode);
  if (!phone) throw new Error('Telefone do destinatário inválido.');
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
