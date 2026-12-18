'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Container, Form, Row, Table } from 'react-bootstrap';
import { UserRole } from 'shared';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/lib/api';
import { addEmployees, DEFAULT_TEMPLATE, draw, normalizePhone, parsePaste, renderMessage, validate, whatsappUrl, type Employee, type Pair, type Participant } from './logic';

export default function AmigoSecretoPage() {
  const { user, loading } = useAuth();
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [paste, setPaste] = useState('');
  const [pasteInvalid, setPasteInvalid] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [groupName, setGroupName] = useState('');
  const [countryCode, setCountryCode] = useState('55');
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [sessionChanged, setSessionChanged] = useState(false);
  const identity = `${user?.id ?? ''}:${user?.restauranteId ?? ''}:${user?.role ?? ''}:${user?.impersonating ?? false}`;

  useEffect(() => {
    setParticipants([]);
    setPairs([]);
    setEmployees([]);
    setSelected([]);
    setPaste('');
    setPasteInvalid(false);
    setName('');
    setPhone('');
    setGroupName('');
    setCountryCode('55');
    setTemplate(DEFAULT_TEMPLATE);
    setErrors([]);
    setNotice('');
    if (loading || user?.role !== UserRole.ADMIN || user?.impersonating || sessionChanged) return;
    const request = new AbortController();
    api.get<Employee[]>('/v1/admin/usuarios/amigo-secreto/funcionarios', { signal: request.signal })
      .then(({ data }) => { if (!request.signal.aborted) setEmployees(data); })
      .catch(() => { if (!request.signal.aborted) setErrors(['Não foi possível carregar funcionários. Tente recarregar a página.']); });
    return () => request.abort();
  }, [identity, loading, user?.role, user?.impersonating, sessionChanged]);

  // Sessão/tenant alterados em outra aba nunca conservam resultado aberto nesta aba.
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key !== 'user') return; // renovação de sessao/token não muda a identidade.
      let next: { id?: number; restauranteId?: number; role?: string; impersonating?: boolean } | null = null;
      try { next = event.newValue ? JSON.parse(event.newValue) : null; } catch { /* Identidade inválida: bloqueia. */ }
      if (`${next?.id ?? ''}:${next?.restauranteId ?? ''}:${next?.role ?? ''}:${next?.impersonating ?? false}` === identity) return;
      setSessionChanged(true);
      setParticipants([]); setPairs([]); setEmployees([]); setSelected([]); setErrors([]); setPasteInvalid(false);
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [identity]);

  if (loading || user?.role !== UserRole.ADMIN || user?.impersonating) return null;
  if (sessionChanged) return <Container className="py-4"><Alert variant="warning">A sessão ou restaurante mudou. Recarregue a página para continuar.</Alert></Container>;
  const update = (next: Participant[]) => { setParticipants(next); setPairs([]); if (!pasteInvalid) setErrors([]); setNotice(''); };
  const changeCountryCode = (next: string) => { setCountryCode(next); setPairs([]); setErrors([]); };
  const problems = validate(participants, countryCode);
  const openPair = (pair: Pair) => {
    const message = renderMessage(template, pair, groupName);
    window.open(whatsappUrl(pair, countryCode, message), '_blank', 'noopener,noreferrer');
  };
  const copyPair = async (pair: Pair) => {
    const message = renderMessage(template, pair, groupName);
    try { await navigator.clipboard.writeText(message); setNotice('Mensagem copiada. Envie manualmente.'); }
    catch { setNotice('Não foi possível copiar. Verifique a permissão da área de transferência.'); }
  };
  return <Container fluid className="py-4" style={{ maxWidth: 1100 }}>
    <h1>Amigo Secreto</h1>
    <p>Organize o sorteio neste navegador. Nada é salvo; abrir o WhatsApp não envia a mensagem automaticamente.</p>
    {errors.map((error, index) => <Alert variant="danger" key={index}>{error}</Alert>)}
    {notice && <Alert variant="info" role="status">{notice}</Alert>}
    <Card className="mb-3"><Card.Body>
      <Row className="g-3">
        <Col md={8}><Form.Group controlId="as-group"><Form.Label>Nome do grupo</Form.Label><Form.Control value={groupName} onChange={e => { setGroupName(e.target.value); setPairs([]); }} placeholder="Amigo Secreto" /></Form.Group></Col>
        <Col md={4}><Form.Group controlId="as-cc"><Form.Label>Código do país</Form.Label><Form.Control inputMode="numeric" value={countryCode} onChange={e => changeCountryCode(e.target.value)} aria-describedby="as-cc-help" /><Form.Text id="as-cc-help">Padrão: 55 (aceita +55). Telefone brasileiro: DDD + número, com ou sem 55.</Form.Text></Form.Group></Col>
        <Col md={12}><Form.Group controlId="as-paste"><Form.Label>Cole a lista (nome e telefone por linha; primeira linha pode ser o título)</Form.Label><Form.Control as="textarea" rows={4} value={paste} onChange={e => { setPaste(e.target.value); setPasteInvalid(!!e.target.value.trim()); setPairs([]); setErrors([]); }} placeholder={'Amigo Secreto - Equipe\nAna\t(11) 98765-4321'} onKeyDown={e => { if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); document.getElementById('as-parse')?.click(); } }} /></Form.Group>
          <Button id="as-parse" className="mt-2" onClick={() => { const parsed = parsePaste(paste, countryCode); if (parsed.errors.length) { setErrors(parsed.errors); setPasteInvalid(true); return; } if (parsed.groupName) { setGroupName(parsed.groupName); setPairs([]); } update([...participants, ...parsed.participants]); setPasteInvalid(false); setPaste(''); }}>Adicionar lista</Button></Col>
        <Col md={5}><Form.Group controlId="as-name"><Form.Label>Nome manual</Form.Label><Form.Control value={name} onChange={e => setName(e.target.value)} /></Form.Group></Col>
        <Col md={5}><Form.Group controlId="as-phone"><Form.Label>Telefone manual</Form.Label><Form.Control type="tel" value={phone} onChange={e => setPhone(e.target.value)} /></Form.Group></Col>
        <Col md={2} className="d-flex align-items-end"><Button onClick={() => { update([...participants, { id: crypto.randomUUID(), name, phone }]); setName(''); setPhone(''); }}>Adicionar</Button></Col>
        <Col md={10}><Form.Group controlId="as-employees"><Form.Label>Funcionários ativos (Ctrl para selecionar vários)</Form.Label><Form.Select multiple value={selected.map(String)} onChange={e => setSelected(Array.from(e.target.selectedOptions, option => Number(option.value)))} style={{ minHeight: 100 }}>{employees.map(employee => <option key={employee.id} value={employee.id}>{employee.nome}</option>)}</Form.Select></Form.Group></Col>
        <Col md={2} className="d-flex align-items-end"><Button disabled={!selected.length} onClick={() => { update(addEmployees(participants, employees.filter(e => selected.includes(e.id)))); setSelected([]); }}>Adicionar selecionados</Button></Col>
      </Row>
    </Card.Body></Card>
    <Card className="mb-3"><Card.Body><h2 className="h4">Participantes ({participants.length})</h2>
      <div className="table-responsive"><Table striped><thead><tr><th>Nome</th><th>Telefone</th><th>Ações</th></tr></thead><tbody>{participants.map(p => <tr key={p.id}><td><Form.Control aria-label={`Nome de ${p.name || 'participante'}`} value={p.name} onChange={e => update(participants.map(item => item.id === p.id ? { ...item, name: e.target.value } : item))} /></td><td><Form.Control type="tel" aria-label={`Telefone de ${p.name || 'participante'}`} value={p.phone} isInvalid={!!p.phone && !normalizePhone(p.phone, countryCode)} onChange={e => update(participants.map(item => item.id === p.id ? { ...item, phone: e.target.value } : item))} /></td><td><Button variant="outline-danger" onClick={() => update(participants.filter(item => item.id !== p.id))}>Remover</Button></td></tr>)}</tbody></Table></div>
      {participants.length > 0 && problems.length > 0 && <Alert variant="warning" role="alert"><ul className="mb-0">{problems.map((problem, index) => <li key={index}>{problem}</li>)}</ul></Alert>}
      <Button disabled={pasteInvalid || problems.length > 0} onClick={() => { try { setPairs(draw(participants, countryCode)); setErrors([]); } catch (error) { setErrors([error instanceof Error ? error.message : 'Erro no sorteio.']); } }}>Sortear</Button>
    </Card.Body></Card>
    {pairs.length > 0 && <Card><Card.Body><h2 className="h4">Resultados — {groupName || 'Amigo Secreto'}</h2>
      <Form.Group controlId="as-template" className="mb-3"><Form.Label>Modelo da mensagem (editável)</Form.Label><Form.Control as="textarea" rows={3} value={template} onChange={e => setTemplate(e.target.value)} /><Form.Text>Use {'{giver_name}'}, {'{receiver_name}'}, {'{group_name}'}, {'{receiver_phone}'}; telefone do sorteado só aparece se você incluir {'{receiver_phone}'}.</Form.Text></Form.Group>
      <Button variant="success" className="mb-3" onClick={() => { if (!window.confirm(`Abrir ${pairs.length} abas do WhatsApp? O navegador pode bloquear pop-ups. Nenhuma mensagem será enviada automaticamente.`)) return; pairs.forEach(openPair); }}>Abrir todos no WhatsApp</Button>
      <div className="table-responsive"><Table striped><thead><tr><th>Quem envia</th><th>Quem tirou</th><th>Ações</th></tr></thead><tbody>{pairs.map(pair => <tr key={pair.giver.id}><td>{pair.giver.name}</td><td>{pair.receiver.name}</td><td className="d-flex gap-2"><Button variant="success" onClick={() => openPair(pair)}>WhatsApp</Button><Button variant="secondary" onClick={() => void copyPair(pair)}>Copiar</Button></td></tr>)}</tbody></Table></div>
      <p>Confira cada mensagem antes de enviar manualmente. Para evitar bloqueio de abas, abra individualmente.</p>
    </Card.Body></Card>}
  </Container>;
}
