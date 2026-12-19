'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Col, Container, Form, Row, Table } from 'react-bootstrap';
import { UserRole } from 'shared';
import { useAuth } from '@/contexts/AuthContext';
import api, { getApiErrorStatus } from '@/lib/api';
import { addEmployees, DEFAULT_TEMPLATE, normalizePhone, parsePaste, renderMessage, validate, whatsappUrl, type Employee, type Pair, type Participant } from './logic';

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
  const [history, setHistory] = useState<{ id: number; name: string; status: string; mode: string; createdAt: string }[]>([]);
  const [entryId, setEntryId] = useState<number | null>(null);
  const [status, setStatus] = useState<'DRAFT' | 'FINAL'>('DRAFT');
  const [envio, setEnvio] = useState<{ status: string; counts: Record<string, number>; intervalSeconds: number } | null>(null);
  const [envioLoading, setEnvioLoading] = useState(false);
  const [envioError, setEnvioError] = useState(false);
  const [envioPending, setEnvioPending] = useState(false);
  const envioActionPending = useRef(false);
  const [intervalSeconds, setIntervalSeconds] = useState(60);
  const [ownerConsent, setOwnerConsent] = useState(false);
  const [recipientConsentIds, setRecipientConsentIds] = useState<string[]>([]);
  const [mode, setMode] = useState<'random' | 'manual' | 'secret'>('random');
  const [fixed, setFixed] = useState<{ giverId: string; receiverId: string }[]>([]);
  const [drawn, setDrawn] = useState(false);
  const [dirty, setDirty] = useState(false);
  const identity = `${user?.id ?? ''}:${user?.restauranteId ?? ''}:${user?.role ?? ''}:${user?.impersonating ?? false}`;
  const requestScope = useRef(0);
  const drawRevision = useRef(0);
  const envioRevision = useRef(0);
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;

  useEffect(() => {
    requestScope.current++;
    drawRevision.current++;
    envioRevision.current++;
    setParticipants([]);
    setPairs([]);
    setHistory([]); setEntryId(null); setDrawn(false); setDirty(false); setStatus('DRAFT'); setMode('random'); setFixed([]); setEnvio(null); setEnvioLoading(false); setEnvioError(false); setOwnerConsent(false); setRecipientConsentIds([]);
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
    api.get<typeof history>('/v1/admin/amigo-secreto', { signal: request.signal })
      .then(({ data }) => { if (!request.signal.aborted) setHistory(data); })
      .catch(() => { if (!request.signal.aborted) setErrors(['Não foi possível carregar o histórico.']); });
    return () => request.abort();
  }, [identity, loading, user?.role, user?.impersonating, sessionChanged]);

  // Sessão/tenant alterados em outra aba nunca conservam resultado aberto nesta aba.
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key !== 'user') return; // renovação de sessao/token não muda a identidade.
      let next: { id?: number; restauranteId?: number; role?: string; impersonating?: boolean } | null = null;
      try { next = event.newValue ? JSON.parse(event.newValue) : null; } catch { /* Identidade inválida: bloqueia. */ }
      if (`${next?.id ?? ''}:${next?.restauranteId ?? ''}:${next?.role ?? ''}:${next?.impersonating ?? false}` === identity) return;
      requestScope.current++; drawRevision.current++; envioRevision.current++;
      setSessionChanged(true);
      setParticipants([]); setPairs([]); setHistory([]); setEntryId(null); setEmployees([]); setSelected([]); setErrors([]); setPasteInvalid(false); setEnvio(null); setEnvioLoading(false); setEnvioError(false); setOwnerConsent(false); setRecipientConsentIds([]);
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [identity]);

  if (loading || user?.role !== UserRole.ADMIN || user?.impersonating) return null;
  if (sessionChanged) return <Container className="py-4"><Alert variant="warning">A sessão ou restaurante mudou. Recarregue a página para continuar.</Alert></Container>;
  const update = (next: Participant[]) => { drawRevision.current++; setParticipants(next); setPairs([]); setDrawn(false); setDirty(true); setFixed(fixed.filter(edge => next.some(p => p.id === edge.giverId) && next.some(p => p.id === edge.receiverId))); if (!pasteInvalid) setErrors([]); setNotice(''); };
  const save = async () => {
    const scope = requestScope.current; const revision = drawRevision.current;
    try {
      const data = { name: groupName, countryCode, mode, participants, fixed };
      const response = entryId ? await api.put<{ id: number }>(`/v1/admin/amigo-secreto/${entryId}`, data) : await api.post<{ id: number }>('/v1/admin/amigo-secreto', data);
      if (scope !== requestScope.current || identity !== currentIdentity.current) return;
      if (revision !== drawRevision.current) { setErrors(['Rascunho salvo, mas houve edição durante o envio. Recarregue antes de continuar.']); return; }
      setEntryId(response.data.id); setDrawn(false); setDirty(false); setPairs([]);
      const list = await api.get<typeof history>('/v1/admin/amigo-secreto');
      if (scope !== requestScope.current || identity !== currentIdentity.current) return;
      setHistory(list.data); setNotice('Rascunho salvo.'); setErrors([]);
    } catch { if (scope === requestScope.current && identity === currentIdentity.current) setErrors(['Não foi possível salvar. Confira participantes, telefones e preferências.']); }
  };
  const load = async (id: number) => {
    const scope = ++requestScope.current; drawRevision.current++; const envioVersion = ++envioRevision.current; setEnvio(null); setEnvioLoading(false); setEnvioError(false); setOwnerConsent(false); setRecipientConsentIds([]);
    try {
      const { data } = await api.get<{ id: number; name: string; countryCode: string; mode: 'random' | 'manual' | 'secret'; status: 'DRAFT' | 'FINAL'; drawn: boolean; participants: Participant[]; fixed: typeof fixed }>(`/v1/admin/amigo-secreto/${id}`);
      if (scope !== requestScope.current || identity !== currentIdentity.current) return;
      setEntryId(data.id); setGroupName(data.name); setCountryCode(data.countryCode); setMode(data.mode); setStatus(data.status); setParticipants(data.participants); setFixed(data.fixed); setPairs([]); setDirty(false); setDrawn(data.drawn); setNotice(data.drawn ? 'Resultado oculto. Finalize e use Revelar resultado para acesso auditado.' : 'Rascunho aberto.');
      if (data.status === 'FINAL') {
        setEnvioLoading(true);
        void api.get<NonNullable<typeof envio>>(`/v1/admin/amigo-secreto/${id}/envio`).then(response => {
          if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current) setEnvio(response.data);
        }).catch(error => {
          if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current && getApiErrorStatus(error) !== 404) setEnvioError(true);
        }).finally(() => { if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current) setEnvioLoading(false); });
      }
      if (data.drawn && data.mode !== 'secret') {
        const revision = drawRevision.current;
        const result = await api.get<{ pairs: { giverId: string; receiverId: string }[] }>(`/v1/admin/amigo-secreto/${id}/pairs`);
        if (scope !== requestScope.current || revision !== drawRevision.current || identity !== currentIdentity.current) return;
        setPairs(result.data.pairs.map(edge => ({ giver: data.participants.find(p => p.id === edge.giverId)!, receiver: data.participants.find(p => p.id === edge.receiverId)! })));
      }
    } catch { if (scope === requestScope.current && identity === currentIdentity.current) setErrors(['Não foi possível abrir o sorteio.']); }
  };
  const sortear = async () => {
    if (!entryId || dirty) { setErrors(['Salve o rascunho antes de sortear.']); return; }
    const revision = drawRevision.current; const scope = requestScope.current;
    try {
      const { data } = await api.post<{ pairs?: { giverId: string; receiverId: string }[] }>(`/v1/admin/amigo-secreto/${entryId}/draw`);
      if (scope !== requestScope.current || revision !== drawRevision.current || identity !== currentIdentity.current) return;
      setDrawn(true); setPairs((data.pairs || []).map(edge => ({ giver: participants.find(p => p.id === edge.giverId)!, receiver: participants.find(p => p.id === edge.receiverId)! })));
      setErrors([]); setNotice(mode === 'secret' ? 'Sorteio sigiloso calculado no servidor. Preferências podem permitir deduzir outros pares.' : 'Sorteio calculado. Confirme antes de finalizar.');
    } catch { if (scope === requestScope.current && revision === drawRevision.current && identity === currentIdentity.current) setErrors(['Não foi possível sortear. Preferências conflitantes ou rascunho alterado.']); }
  };
  const changeCountryCode = (next: string) => { drawRevision.current++; setCountryCode(next); setDirty(true); setDrawn(false); setPairs([]); setErrors([]); };
  const envioAction = async (action: 'start' | 'pause' | 'resume' | 'cancel') => {
    if (!entryId || envioActionPending.current) return;
    if (action === 'cancel' && !window.confirm('Cancelar definitivamente os envios pendentes?')) return;
    const scope = requestScope.current; const envioVersion = ++envioRevision.current;
    envioActionPending.current = true; setEnvioPending(true); setEnvioLoading(false);
    try {
      const { data } = await api.post<NonNullable<typeof envio>>(`/v1/admin/amigo-secreto/${entryId}/envio${action === 'start' ? '' : `/${action}`}`, action === 'start' ? { ownerConsent, recipientConsentIds, intervalSeconds } : {});
      if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current) { setEnvio(data); setEnvioError(false); setNotice('Fila simulada atualizada. Nenhuma mensagem externa enviada.'); }
    } catch { if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current) { setEnvioError(true); setErrors(['Estado da fila incerto. Atualize antes de outra ação.']); } }
    finally { envioActionPending.current = false; setEnvioPending(false); }
  };
  const refreshEnvio = async () => {
    if (!entryId || envioActionPending.current) return;
    const scope = requestScope.current; const envioVersion = ++envioRevision.current;
    setEnvioLoading(true);
    try { const { data } = await api.get<NonNullable<typeof envio>>(`/v1/admin/amigo-secreto/${entryId}/envio`); if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current) { setEnvio(data); setEnvioError(false); } }
    catch (error) { if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current) { setEnvioError(getApiErrorStatus(error) !== 404); if (getApiErrorStatus(error) !== 404) setErrors(['Não foi possível atualizar contadores.']); } }
    finally { if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current) setEnvioLoading(false); }
  };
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
    <p>Histórico salvo no restaurante. Abrir ou copiar mensagem revela o par; WhatsApp não envia automaticamente.</p>
    <Card className="mb-3"><Card.Body><h2 className="h4">Histórico</h2><Button variant="outline-primary" onClick={() => { requestScope.current++; drawRevision.current++; envioRevision.current++; setEntryId(null); setStatus('DRAFT'); setParticipants([]); setPairs([]); setDrawn(false); setFixed([]); setGroupName(''); setEnvio(null); setEnvioLoading(false); setEnvioError(false); setOwnerConsent(false); setRecipientConsentIds([]); setIntervalSeconds(60); }}>Novo sorteio</Button>{history.map(item => <Button key={item.id} variant="link" onClick={() => void load(item.id)}>{item.name} — {item.status} — {new Date(item.createdAt).toLocaleDateString('pt-BR')}</Button>)}</Card.Body></Card>
    {errors.map((error, index) => <Alert variant="danger" key={index}>{error}</Alert>)}
    {notice && <Alert variant="info" role="status">{notice}</Alert>}
    <fieldset disabled={status === 'FINAL'}><Card className="mb-3"><Card.Body>
      <Row className="g-3">
        <Col md={8}><Form.Group controlId="as-group"><Form.Label>Nome do grupo</Form.Label><Form.Control value={groupName} onChange={e => { drawRevision.current++; setGroupName(e.target.value); setDirty(true); setDrawn(false); setPairs([]); }} placeholder="Amigo Secreto" /></Form.Group></Col>
        <Col md={4}><Form.Group controlId="as-cc"><Form.Label>Código do país</Form.Label><Form.Control inputMode="numeric" value={countryCode} onChange={e => changeCountryCode(e.target.value)} aria-describedby="as-cc-help" /><Form.Text id="as-cc-help">Padrão: 55 (aceita +55). Telefone brasileiro: DDD + número, com ou sem 55.</Form.Text></Form.Group></Col>
        <Col md={12}><Form.Group controlId="as-paste"><Form.Label>Cole a lista (nome e telefone por linha; primeira linha pode ser o título)</Form.Label><Form.Control as="textarea" rows={4} value={paste} onChange={e => { setPaste(e.target.value); setPasteInvalid(!!e.target.value.trim()); setPairs([]); setErrors([]); }} placeholder={'Amigo Secreto - Equipe\nAna\t(11) 98765-4321'} onKeyDown={e => { if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); document.getElementById('as-parse')?.click(); } }} /></Form.Group>
          <Button id="as-parse" className="mt-2" onClick={() => { const parsed = parsePaste(paste, countryCode); if (parsed.errors.length) { setErrors(parsed.errors); setPasteInvalid(true); return; } if (parsed.groupName && !groupName.trim()) { setGroupName(parsed.groupName); setPairs([]); } update([...participants, ...parsed.participants]); setPasteInvalid(false); setPaste(''); }}>Adicionar lista</Button></Col>
        <Col md={5}><Form.Group controlId="as-name"><Form.Label>Nome manual</Form.Label><Form.Control value={name} onChange={e => setName(e.target.value)} /></Form.Group></Col>
        <Col md={5}><Form.Group controlId="as-phone"><Form.Label>Telefone manual</Form.Label><Form.Control type="tel" value={phone} onChange={e => setPhone(e.target.value)} /></Form.Group></Col>
        <Col md={2} className="d-flex align-items-end"><Button onClick={() => { update([...participants, { id: crypto.randomUUID(), name, phone }]); setName(''); setPhone(''); }}>Adicionar</Button></Col>
        <Col md={10}><Form.Group controlId="as-employees"><Form.Label>Funcionários ativos (Ctrl para selecionar vários)</Form.Label><Form.Select multiple value={selected.map(String)} onChange={e => setSelected(Array.from(e.target.selectedOptions, option => Number(option.value)))} style={{ minHeight: 100 }}>{employees.map(employee => <option key={employee.id} value={employee.id}>{employee.nome}</option>)}</Form.Select></Form.Group></Col>
        <Col md={2} className="d-flex align-items-end"><Button disabled={!selected.length} onClick={() => { update(addEmployees(participants, employees.filter(e => selected.includes(e.id)))); setSelected([]); }}>Adicionar selecionados</Button></Col>
      </Row>
    </Card.Body></Card>
    <Card className="mb-3"><Card.Body><h2 className="h4">Participantes ({participants.length})</h2>
      <div className="table-responsive"><Table striped><thead><tr><th>Nome</th><th>Telefone</th><th>Ações</th></tr></thead><tbody>{participants.map(p => <tr key={p.id}><td><Form.Control aria-label={`Nome de ${p.name || 'participante'}`} value={p.name} onChange={e => update(participants.map(item => item.id === p.id ? { ...item, name: e.target.value } : item))} /></td><td><Form.Control type="tel" aria-label={`Telefone de ${p.name || 'participante'}`} value={p.phone} isInvalid={!!p.phone && !normalizePhone(p.phone, countryCode)} onChange={e => update(participants.map(item => item.id === p.id ? { ...item, phone: e.target.value } : item))} /></td><td>{mode === 'manual' && <><Button variant="outline-secondary" disabled={participants[0].id === p.id} onClick={() => { const i = participants.findIndex(item => item.id === p.id); const next = [...participants]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; update(next); }}>Subir {p.name}</Button><Button variant="outline-secondary" disabled={participants.at(-1)?.id === p.id} onClick={() => { const i = participants.findIndex(item => item.id === p.id); const next = [...participants]; [next[i + 1], next[i]] = [next[i], next[i + 1]]; update(next); }}>Descer {p.name}</Button></>}<Button variant="outline-danger" onClick={() => update(participants.filter(item => item.id !== p.id))}>Remover</Button></td></tr>)}</tbody></Table></div>
      {participants.length > 0 && problems.length > 0 && <Alert variant="warning" role="alert"><ul className="mb-0">{problems.map((problem, index) => <li key={index}>{problem}</li>)}</ul></Alert>}
      <Form.Group controlId="as-mode" className="mb-2"><Form.Label>Modo</Form.Label><Form.Select value={mode} onChange={e => { drawRevision.current++; setMode(e.target.value as typeof mode); setDirty(true); setPairs([]); setDrawn(false); setFixed([]); }}><option value="random">Aleatório</option><option value="manual">Manual (ordem da lista)</option><option value="secret">Sigiloso com preferências</option></Form.Select></Form.Group>
      {mode === 'manual' && <p>Ordem: cada pessoa tira a próxima; a última tira a primeira. Reordenar revela a lista.</p>}
      {mode === 'secret' && <><p>Preferências fixas podem permitir deduzir outros pares.</p>{participants.map(p => <Form.Group key={p.id} className="mb-2"><Form.Label>{p.name} tira</Form.Label><Form.Select aria-label={`${p.name} tira`} value={fixed.find(e => e.giverId === p.id)?.receiverId || ''} onChange={e => { drawRevision.current++; setFixed([...fixed.filter(edge => edge.giverId !== p.id), ...(e.target.value ? [{ giverId: p.id, receiverId: e.target.value }] : [])]); setDirty(true); setDrawn(false); setPairs([]); }}><option value="">Sem preferência</option>{participants.filter(other => other.id !== p.id).map(other => <option value={other.id} key={other.id}>{other.name}</option>)}</Form.Select></Form.Group>)}</>}
      <div className="d-flex gap-2"><Button disabled={pasteInvalid || problems.length > 0 || !groupName.trim()} onClick={() => void save()}>Salvar rascunho</Button><Button disabled={!entryId || pasteInvalid || problems.length > 0} onClick={() => void sortear()}>Sortear</Button></div>
    </Card.Body></Card></fieldset>
    {drawn && !dirty && entryId && status === 'DRAFT' && <Button className="mb-3" variant="warning" onClick={async () => { if (!window.confirm('Finalizar este sorteio? O resultado não poderá ser alterado.')) return; const scope = requestScope.current; const revision = drawRevision.current; try { await api.post(`/v1/admin/amigo-secreto/${entryId}/finalize`); if (scope !== requestScope.current || revision !== drawRevision.current || identity !== currentIdentity.current) return; setStatus('FINAL'); setNotice('Finalizado. Para alterações, crie novo sorteio.'); const list = await api.get<typeof history>('/v1/admin/amigo-secreto'); if (scope === requestScope.current && identity === currentIdentity.current) setHistory(list.data); } catch { if (scope === requestScope.current && identity === currentIdentity.current) setErrors(['Não foi possível finalizar. Salve e sorteie novamente.']); } }}>Finalizar sorteio</Button>}
    {entryId && status === 'FINAL' && <Button className="mb-3" variant="outline-danger" onClick={async () => { if (!window.confirm('Revelar resultado? Esta ação será auditada e expõe todos os pares.')) return; const scope = requestScope.current; try { const { data } = await api.post<{ pairs: { giverId: string; receiverId: string }[] }>(`/v1/admin/amigo-secreto/${entryId}/reveal`); if (scope !== requestScope.current || identity !== currentIdentity.current) return; setPairs(data.pairs.map(edge => ({ giver: participants.find(p => p.id === edge.giverId)!, receiver: participants.find(p => p.id === edge.receiverId)! }))); } catch { if (scope === requestScope.current && identity === currentIdentity.current) setErrors(['Revelação não autorizada.']); } }}>Revelar resultado (auditado)</Button>}
    {entryId && status === 'FINAL' && <Card className="mb-3"><Card.Body><h2 className="h4">Fila WhatsApp simulada</h2>
      <p>PoC local: nenhuma conta conectada, nenhum disparo externo. Mensagens reais podem ser vistas por quem controla a conta; sigilo não é absoluto. Prefira número dedicado.</p>
      {envioLoading && <p role="status">Consultando estado da fila…</p>}
      {envioError && <Alert variant="danger">Estado da fila indisponível. Não confirme outra fila antes de atualizar. <Button variant="outline-danger" disabled={envioPending || envioLoading} onClick={() => void refreshEnvio()}>Tentar novamente</Button></Alert>}
      {!envio && !envioLoading && !envioError ? <><Form.Check id="as-owner-consent" label="Confirmo autorização do titular da conta para esta simulação" checked={ownerConsent} onChange={e => setOwnerConsent(e.target.checked)} />
        <p>Confirme autorização explícita de cada destinatário:</p>{participants.map(p => <Form.Check key={p.id} id={`as-consent-${p.id}`} label={p.name} checked={recipientConsentIds.includes(p.id)} onChange={e => setRecipientConsentIds(e.target.checked ? [...recipientConsentIds, p.id] : recipientConsentIds.filter(id => id !== p.id))} />)}
        <Form.Group controlId="as-interval"><Form.Label>Intervalo mínimo (segundos)</Form.Label><Form.Control type="number" min={60} max={3600} value={intervalSeconds} onChange={e => setIntervalSeconds(Number(e.target.value))} /></Form.Group>
        <Button disabled={envioPending || !ownerConsent || recipientConsentIds.length !== participants.length || intervalSeconds < 60 || intervalSeconds > 3600} onClick={() => void envioAction('start')}>Confirmar fila simulada</Button></> : envio ? <><p role="status">Estado: {envio.status}. Intervalo: {envio.intervalSeconds}s. Pendentes: {envio.counts.PENDING || 0}; enviados simulados: {envio.counts.SENT || 0}; falhas: {envio.counts.FAILED || 0}; ambíguos (sem reenvio): {envio.counts.AMBIGUOUS || 0}.</p>
        <Button variant="outline-secondary" disabled={envioPending || envioLoading} onClick={() => void refreshEnvio()}>Atualizar contadores</Button>{envio.status === 'RUNNING' && <Button variant="warning" disabled={envioPending || envioError} onClick={() => void envioAction('pause')}>Pausar</Button>}{envio.status === 'PAUSED' && <Button disabled={envioPending || envioError} onClick={() => void envioAction('resume')}>Retomar</Button>}{envio.status !== 'CANCELLED' && <Button variant="danger" disabled={envioPending || envioError} onClick={() => void envioAction('cancel')}>Cancelar</Button>}</> : null}
    </Card.Body></Card>}
    {pairs.length > 0 && <Card><Card.Body><h2 className="h4">Resultados — {groupName || 'Amigo Secreto'}</h2>
      <Form.Group controlId="as-template" className="mb-3"><Form.Label>Modelo da mensagem (editável)</Form.Label><Form.Control as="textarea" rows={3} value={template} onChange={e => setTemplate(e.target.value)} /><Form.Text>Use {'{giver_name}'}, {'{receiver_name}'}, {'{group_name}'}, {'{receiver_phone}'}; telefone do sorteado só aparece se você incluir {'{receiver_phone}'}.</Form.Text></Form.Group>
      <Button variant="success" className="mb-3" onClick={() => { if (!window.confirm(`Abrir ${pairs.length} abas do WhatsApp? O navegador pode bloquear pop-ups. Nenhuma mensagem será enviada automaticamente.`)) return; pairs.forEach(openPair); }}>Abrir todos no WhatsApp</Button>
      <div className="table-responsive"><Table striped><thead><tr><th>Quem envia</th><th>Quem tirou</th><th>Ações</th></tr></thead><tbody>{pairs.map(pair => <tr key={pair.giver.id}><td>{pair.giver.name}</td><td>{pair.receiver.name}</td><td className="d-flex gap-2"><Button variant="success" onClick={() => openPair(pair)}>WhatsApp</Button><Button variant="secondary" onClick={() => void copyPair(pair)}>Copiar</Button></td></tr>)}</tbody></Table></div>
      <p>Confira cada mensagem antes de enviar manualmente. Para evitar bloqueio de abas, abra individualmente.</p>
    </Card.Body></Card>}
  </Container>;
}
