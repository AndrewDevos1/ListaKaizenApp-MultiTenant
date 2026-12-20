import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePaste, normalizePhone, validate, draw, renderMessage, whatsappUrl, addEmployees } from './logic.ts';

const people = [
  { id: 'a', name: 'Ana', phone: '11987654321' },
  { id: 'b', name: 'Beto', phone: '21987654321' },
  { id: 'c', name: 'Caio', phone: '31987654321' },
];
test('colagem aceita título e linhas nome telefone, relata linha inválida', () => {
  const result = parsePaste('Amigo Secreto - Equipe\nAna\t(11) 98765-4321\nBeto 21987654321\nSem telefone', '55');
  assert.equal(result.groupName, 'Amigo Secreto - Equipe');
  assert.deepEqual(result.participants.map(p => p.name), ['Ana', 'Beto']);
  assert.equal(result.errors.length, 1);
  assert.equal(parsePaste('Maria-Joana\nAna 11987654321', '55').errors.length, 1);
});
test('código do país e telefone editado são revalidados; rejeita entradas ambíguas', () => {
  assert.equal(normalizePhone('(11) 98765-4321', '55'), '5511987654321');
  assert.equal(normalizePhone('+1 (415) 555-2671', '55'), '14155552671');
  assert.equal(normalizePhone('14155552671', '1'), '14155552671');
  assert.equal(normalizePhone('351912345678', '351'), '351912345678');
  assert.equal(normalizePhone('+351 912 345 678', '351'), '351912345678');
  assert.equal(normalizePhone('912345678', '351'), '351912345678');
  assert.equal(normalizePhone('35191234567', '351'), null);
  assert.ok(validate([{ id: 'a', name: 'Ana', phone: '14155552671' }, { id: 'b', name: 'Beto', phone: '+1 415 555 2671' }], '1').some(e => e.includes('telefone duplicado')));
  assert.equal(normalizePhone('12345', '55'), null);
  assert.equal(normalizePhone('abc11987654321', '55'), null);
  assert.equal(normalizePhone('11987654321', '0'), null);
  assert.equal(normalizePhone('11000000000', '55'), null);
  for (const code of ['55', '+55', ' 55 ']) {
    for (const phone of ['53987654321', '5553987654321', '+55 (53) 98765-4321', '(53) 98765-4321']) {
      assert.equal(normalizePhone(phone, code), '5553987654321', `${code}: ${phone}`);
    }
  }
  assert.equal(normalizePhone('(53) 3222-1234', '+55'), '555332221234');
  assert.ok(validate([{ id: 'a', name: 'Ana', phone: '53987654321' }, { id: 'b', name: 'Beto', phone: '+55 (53) 98765-4321' }], '+55').some(e => e.includes('duplicado')));
  assert.deepEqual(validate([{ id: 'a', name: 'Ana', phone: '53987654321' }, { id: 'b', name: 'Beto', phone: '11987654321' }], '+55'), []);
  assert.ok(validate(people, '+abc').some(e => e.includes('Código do país inválido')));
  assert.ok(validate([{ id: 'a', name: 'Ana', phone: '123' }, people[1]], '55').some(e => e.includes('DDD')));
  assert.equal(normalizePhone('53987654321', '0'), null);
  assert.equal(normalizePhone('abc53987654321', '+55'), null);
});
test('funcionários e manuais combinam sem repetir ID; nomes e números duplicados impedem sorteio', () => {
  assert.equal(addEmployees(people, [{ id: 7, nome: 'Dani' }, { id: 7, nome: 'Dani' }]).length, 4);
  assert.ok(validate([...people, { id: 'd', name: ' ANA ', phone: '41987654321' }], '55').some(e => e.includes('duplicado')));
  assert.ok(validate([...people, { id: 'd', name: 'Dani', phone: '+55 11 98765-4321' }], '55').some(e => e.includes('duplicado')));
  assert.ok(validate([{ id: 'd', name: 'Dani', phone: '' }], '55').length);
  assert.deepEqual(validate(people, '55'), []);
});
test('ciclo de 2/3/10: cada pessoa aparece uma vez como origem e destino, ninguém sorteia a si', () => {
  for (const n of [2, 3, 10]) {
    const participants = Array.from({ length: n }, (_, i) => ({ id: String(i), name: `Pessoa ${i}`, phone: String(11987650000 + i) }));
    const pairs = draw(participants, '55');
    assert.equal(pairs.length, n);
    assert.equal(new Set(pairs.map(p => p.giver.id)).size, n);
    assert.equal(new Set(pairs.map(p => p.receiver.id)).size, n);
    assert.ok(pairs.every(p => p.giver.id !== p.receiver.id));
  }
});
test('template editável é idêntico para cópia e URL; destinatário não é divulgado por padrão', () => {
  const pair = { giver: people[0], receiver: people[1] };
  const template = 'Olá {giver_name}, {receiver_name} no {group_name}!';
  const message = renderMessage(template, pair, 'Equipe');
  assert.equal(message, 'Olá Ana, Beto no Equipe!');
  const url = whatsappUrl(pair, '55', message);
  assert.equal(url, `https://wa.me/5511987654321?text=${encodeURIComponent(message)}`);
  assert.throws(() => whatsappUrl({ ...pair, giver: { ...pair.giver, phone: '' } }, '55', message));
});
