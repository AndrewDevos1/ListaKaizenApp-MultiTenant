'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Col, Container, Form, Row, Table } from 'react-bootstrap';
import { UserRole } from 'shared';
import { useAuth } from '@/contexts/AuthContext';
import api, { getApiErrorMessage, getApiErrorStatus } from '@/lib/api';
import QRCode from 'qrcode';
import { addEmployees, DEFAULT_TEMPLATE, normalizePhone, parsePaste, renderMessage, validate, whatsappUrl, type Employee, type Pair, type Participant } from './logic';

const saveDraftKey = (identity: string) => `amigo-secreto-draft:${identity}`;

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
  const [envio, setEnvio] = useState<{ status: string; mode: 'SIMULATED' | 'REAL'; account: string | null; counts: Record<string, number>; intervalSeconds: number } | null>(null);
  const [itemStatus, setItemStatus] = useState<Record<string, { status: string; deliveryStatus?: string }>>({});
  const [itemStatusReady, setItemStatusReady] = useState(false);
  const [realConfirmation, setRealConfirmation] = useState(false);
  const [envioLoading, setEnvioLoading] = useState(false);
  const [envioError, setEnvioError] = useState(false);
  const [envioPending, setEnvioPending] = useState(false);
  const [wa, setWa] = useState<{ status: string; qr: string | null; account: string | null; remoteLogout?: string; warning?: string; error?: string }>({ status: 'disconnected', qr: null, account: null });
  const waLabels: Record<string, string> = { connecting: 'Conectando', qr: 'Aguardando QR Code', connected: 'Conectado — conexão operacional', disconnected: 'Desconectado', closed: 'Desconectado', error: 'Erro de conexão' };
  const [waImage, setWaImage] = useState<string | null>(null);
  const [waError, setWaError] = useState('');
  const [waPending, setWaPending] = useState(false);
  const envioActionPending = useRef(false);
  const envioPolling = useRef(false);
  const waActionPending = useRef(false);
  const [intervalSeconds, setIntervalSeconds] = useState(60);
  const [ownerConsent, setOwnerConsent] = useState(false);
  const [recipientConsentIds, setRecipientConsentIds] = useState<string[]>([]);
  const [mode, setMode] = useState<'random' | 'manual' | 'secret'>('random');
  const [fixed, setFixed] = useState<{ giverId: string; receiverId: string }[]>([]);
  const [drawn, setDrawn] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [draftReady, setDraftReady] = useState('');
  const [saveRetry, setSaveRetry] = useState(0);
  const savingDraft = useRef(false);
  const entryIdRef = useRef<number | null>(null);
  const identity = `${user?.id ?? ''}:${user?.restauranteId ?? ''}:${user?.role ?? ''}:${user?.impersonating ?? false}`;
  const draftKey = saveDraftKey(identity);
  const requestScope = useRef(0);
  const drawRevision = useRef(0);
  const envioRevision = useRef(0);
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;

  useEffect(() => {
    requestScope.current++; waRevision.current++;
    drawRevision.current++;
    envioRevision.current++;
    setParticipants([]);
    setPairs([]);
    setItemStatus({}); setItemStatusReady(false);
    setHistory([]); setEntryId(null); setDrawn(false); setDirty(false); setStatus('DRAFT'); setMode('random'); setFixed([]); setEnvio(null); setEnvioLoading(false); setEnvioError(false); setOwnerConsent(false); setRecipientConsentIds([]); setRealConfirmation(false);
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
    setNotice(''); setWa({ status: 'disconnected', qr: null, account: null }); setWaImage(null); setWaError('');
    if (loading || user?.role !== UserRole.ADMIN || user?.impersonating || sessionChanged) {
      if (!loading) sessionStorage.removeItem(draftKey);
      return;
    }
    entryIdRef.current = null;
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (!key?.startsWith('amigo-secreto-draft:')) continue;
        const value = localStorage.getItem(key);
        if (value && !sessionStorage.getItem(key)) sessionStorage.setItem(key, value);
        localStorage.removeItem(key);
      }
      const saved = JSON.parse(sessionStorage.getItem(draftKey) || 'null');
      if (saved && saved.status === 'DRAFT' && Array.isArray(saved.participants) && Array.isArray(saved.fixed)) {
        setParticipants(saved.participants); setFixed(saved.fixed); setGroupName(saved.groupName || ''); setCountryCode(saved.countryCode || '55');
        setMode(saved.mode || 'random'); setTemplate(saved.template || DEFAULT_TEMPLATE); setEntryId(saved.entryId || null);
        setName(saved.name || ''); setPhone(saved.phone || ''); setPaste(saved.paste || ''); setPasteInvalid(!!saved.paste?.trim());
        entryIdRef.current = saved.entryId || null; setDirty(!!saved.dirty);
      }
    } catch { setErrors(['Rascunho local indisponível. Verifique o histórico salvo.']); }
    setDraftReady(identity);
    const request = new AbortController();
    api.get<Employee[]>('/v1/admin/usuarios/amigo-secreto/funcionarios', { signal: request.signal })
      .then(({ data }) => { if (!request.signal.aborted) setEmployees(data); })
      .catch(() => { if (!request.signal.aborted) setErrors(['Não foi possível carregar funcionários. Tente recarregar a página.']); });
    api.get<typeof history>('/v1/admin/amigo-secreto', { signal: request.signal })
      .then(({ data }) => { if (!request.signal.aborted) setHistory(data); })
      .catch(() => { if (!request.signal.aborted) setErrors(['Não foi possível carregar o histórico.']); });
    return () => request.abort();
  }, [identity, loading, user?.role, user?.impersonating, sessionChanged]);

  useEffect(() => {
    if (loading || user?.role !== UserRole.ADMIN || user?.impersonating || sessionChanged) return;
    let active = true;
    let polling = false;
    const poll = async () => {
      if (waActionPending.current || polling) return;
      polling = true;
      const revision = ++waRevision.current;
      try {
        const { data } = await api.get<{ status: string; qr: string | null; account: string | null }>('/v1/admin/amigo-secreto/whatsapp');
        if (!active || identity !== currentIdentity.current || revision !== waRevision.current) return;
        const image = data.qr ? await QRCode.toDataURL(data.qr, { margin: 3, width: 300 }) : null;
        if (!active || identity !== currentIdentity.current || revision !== waRevision.current) return;
        setWa(previous => ({ ...data, warning: previous.warning })); setWaError(''); setWaImage(image);
      } catch { if (active && identity === currentIdentity.current && revision === waRevision.current) { setWaImage(null); setWaError('Conexão indisponível.'); } }
      finally { polling = false; }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [identity, loading, user?.role, user?.impersonating, sessionChanged]);

  const waRevision = useRef(0);
  const waAction = async (action: 'connect' | 'disconnect') => {
    if (waActionPending.current) return;
    waActionPending.current = true;
    const revision = ++waRevision.current; setWa({ status: 'connecting', qr: null, account: null });
    setWaPending(true); setWaImage(null);
    try {
      const { data } = await api.post<typeof wa>(`/v1/admin/amigo-secreto/whatsapp/${action}`);
      if (identity === currentIdentity.current && revision === waRevision.current && !sessionChanged) { setWa(data); setWaError(''); }
    } catch { if (identity === currentIdentity.current && revision === waRevision.current) { setWa({ status: 'error', qr: null, account: null }); setWaError('Não foi possível alterar a conexão. Confira se o piloto local está habilitado.'); } }
    finally { waActionPending.current = false; setWaPending(false); }
  };

  // Sessão/tenant alterados em outra aba nunca conservam resultado aberto nesta aba.
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key !== 'user') return; // renovação de sessao/token não muda a identidade.
      let next: { id?: number; restauranteId?: number; role?: string; impersonating?: boolean } | null = null;
      try { next = event.newValue ? JSON.parse(event.newValue) : null; } catch { /* Identidade inválida: bloqueia. */ }
      if (`${next?.id ?? ''}:${next?.restauranteId ?? ''}:${next?.role ?? ''}:${next?.impersonating ?? false}` === identity) return;
      requestScope.current++; drawRevision.current++; envioRevision.current++; waRevision.current++;
      setWaImage(null); setWa({ status: 'disconnected', qr: null, account: null });
      setSessionChanged(true);
      setParticipants([]); setPairs([]); setHistory([]); setEntryId(null); setEmployees([]); setSelected([]); setErrors([]); setPasteInvalid(false); setEnvio(null); setItemStatus({}); setItemStatusReady(false); setEnvioLoading(false); setEnvioError(false); setOwnerConsent(false); setRecipientConsentIds([]); setRealConfirmation(false);
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [identity]);

  useEffect(() => {
    if (draftReady !== identity || status !== 'DRAFT' || sessionChanged) return;
    try { sessionStorage.setItem(draftKey, JSON.stringify({ entryId, status, groupName, countryCode, mode, participants, fixed, template, dirty, name, phone, paste })); }
    catch { setErrors(['Não foi possível preservar o rascunho neste navegador.']); }
  }, [draftReady, identity, draftKey, entryId, status, groupName, countryCode, mode, participants, fixed, template, dirty, name, phone, paste, sessionChanged]);

  useEffect(() => {
    if (draftReady !== identity || !dirty || status !== 'DRAFT' || sessionChanged || !groupName.trim() || pasteInvalid || validate(participants, countryCode).length) return;
    const timer = window.setTimeout(() => void save(), 800);
    return () => window.clearTimeout(timer);
  }, [draftReady, identity, dirty, status, sessionChanged, groupName, countryCode, mode, participants, fixed, pasteInvalid, saveRetry]);

  useEffect(() => {
    if (!entryId || status !== 'FINAL' || !envio || sessionChanged) return;
    const timer = window.setInterval(() => {
      if (envioActionPending.current || envioPolling.current) return;
      envioPolling.current = true;
      const scope = requestScope.current; const revision = ++envioRevision.current;
      void Promise.all([
        api.get<NonNullable<typeof envio>>(`/v1/admin/amigo-secreto/${entryId}/envio`),
        envio.mode === 'REAL' ? api.get<{ giverId: string; status: string; deliveryStatus?: string }[]>(`/v1/admin/amigo-secreto/${entryId}/envio/itens`) : Promise.resolve(null),
      ]).then(([batch, items]) => { if (scope === requestScope.current && revision === envioRevision.current && identity === currentIdentity.current) {
        setEnvio(batch.data); if (items) { setItemStatus(Object.fromEntries(items.data.map(item => [item.giverId, item]))); setItemStatusReady(true); } setEnvioError(false);
      } }).catch(() => { if (scope === requestScope.current && revision === envioRevision.current && identity === currentIdentity.current) setEnvioError(true); })
        .finally(() => { envioPolling.current = false; });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [entryId, status, envio?.status, sessionChanged, identity]);

  if (loading || user?.role !== UserRole.ADMIN || user?.impersonating) return null;
  if (sessionChanged) return <Container className="py-4"><Alert variant="warning">A sessão ou restaurante mudou. Recarregue a página para continuar.</Alert></Container>;
  const update = (next: Participant[]) => { drawRevision.current++; setParticipants(next); setPairs([]); setDrawn(false); setDirty(true); setFixed(fixed.filter(edge => next.some(p => p.id === edge.giverId) && next.some(p => p.id === edge.receiverId))); if (!pasteInvalid) setErrors([]); setNotice(''); };
  const save = async () => {
    if (savingDraft.current) return;
    savingDraft.current = true;
    const scope = requestScope.current; const revision = drawRevision.current;
    try {
      const data = { name: groupName, countryCode, mode, participants, fixed };
      const response = entryIdRef.current ? await api.put<{ id: number }>(`/v1/admin/amigo-secreto/${entryIdRef.current}`, data) : await api.post<{ id: number }>('/v1/admin/amigo-secreto', data);
      if (scope !== requestScope.current || identity !== currentIdentity.current) return;
      entryIdRef.current = response.data.id; setEntryId(response.data.id);
      if (revision !== drawRevision.current) return; // nova edição será salva após esta requisição.
      setDrawn(false); setDirty(false); setPairs([]);
      const list = await api.get<typeof history>('/v1/admin/amigo-secreto');
      if (scope !== requestScope.current || identity !== currentIdentity.current) return;
      setHistory(list.data); setNotice('Rascunho salvo.'); setErrors([]);
    } catch { if (scope === requestScope.current && identity === currentIdentity.current) setErrors(['Não foi possível salvar. Dados preservados neste navegador; tente novamente.']); }
    finally { savingDraft.current = false; if (revision !== drawRevision.current) setSaveRetry(value => value + 1); }
  };
  const loadItemStatus = async (id: number, scope: number, version: number) => {
    try {
      const { data } = await api.get<{ giverId: string; status: string; deliveryStatus?: string }[]>(`/v1/admin/amigo-secreto/${id}/envio/itens`);
      if (scope === requestScope.current && version === envioRevision.current && identity === currentIdentity.current) {
        setItemStatus(Object.fromEntries(data.map(item => [item.giverId, item]))); setItemStatusReady(true);
      }
    } catch { if (scope === requestScope.current && version === envioRevision.current && identity === currentIdentity.current) setEnvioError(true); }
  };
  const load = async (id: number) => {
    const scope = ++requestScope.current; drawRevision.current++; const envioVersion = ++envioRevision.current; setEnvio(null); setItemStatus({}); setItemStatusReady(false); setEnvioLoading(false); setEnvioError(false); setOwnerConsent(false); setRecipientConsentIds([]); setRealConfirmation(false);
    try {
      const { data } = await api.get<{ id: number; name: string; countryCode: string; mode: 'random' | 'manual' | 'secret'; status: 'DRAFT' | 'FINAL'; drawn: boolean; participants: Participant[]; fixed: typeof fixed }>(`/v1/admin/amigo-secreto/${id}`);
      if (scope !== requestScope.current || identity !== currentIdentity.current) return;
      if (data.status === 'FINAL') { sessionStorage.removeItem(draftKey); localStorage.removeItem(draftKey); }
      entryIdRef.current = data.id; setEntryId(data.id); setGroupName(data.name); setCountryCode(data.countryCode); setMode(data.mode); setStatus(data.status); setParticipants(data.participants); setFixed(data.fixed); setPairs([]); setDirty(false); setDrawn(data.drawn); setNotice(data.drawn ? 'Resultado oculto. Finalize e use Revelar resultado para acesso auditado.' : 'Rascunho aberto.');
      if (data.status === 'FINAL') {
        setEnvioLoading(true);
        void api.get<NonNullable<typeof envio>>(`/v1/admin/amigo-secreto/${id}/envio`).then(response => {
          if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current) { setEnvio(response.data); if (response.data.mode === 'REAL') void loadItemStatus(id, scope, envioVersion); }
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
  const envioAction = async (action: 'start' | 'pause' | 'resume' | 'cancel' | 'prepare' | 'confirm') => {
    if (!entryId || envioActionPending.current) return;
    if (action === 'cancel' && !window.confirm('Cancelar definitivamente os envios pendentes?')) return;
    const phrase = `ENVIAR ${user.restauranteId}/${entryId}/${wa.account}`;
    if (action === 'confirm' && (envio?.mode !== 'REAL' || envio.status !== 'PAUSED' || envio.account || wa.status !== 'connected' || !wa.account || envioError || !realConfirmation)) return;
    const scope = requestScope.current; const envioVersion = ++envioRevision.current;
    envioActionPending.current = true; setEnvioPending(true); setEnvioLoading(false);
    if (action === 'confirm') { setNotice('Solicitando ativação do lote real…'); setErrors([]); }
    try {
      const path = action === 'prepare' ? '/real' : action === 'confirm' ? '/real/confirm' : action === 'start' ? '' : `/${action}`;
      const input = action === 'start' || action === 'prepare' ? { ownerConsent, recipientConsentIds, intervalSeconds } : action === 'confirm' ? { account: wa.account, confirmation: phrase } : {};
      const { data } = await api.post<NonNullable<typeof envio>>(`/v1/admin/amigo-secreto/${entryId}/envio${path}`, input);
      if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current) { setEnvio(data); if (data.mode === 'REAL') void loadItemStatus(entryId, scope, envioVersion); setEnvioError(false); setRealConfirmation(false); setNotice(action === 'confirm' ? 'Envio real ativado. Contadores atualizam automaticamente.' : data.mode === 'REAL' ? 'Fila real preparada em PAUSED. Nenhuma mensagem enviada nesta etapa.' : 'Fila simulada atualizada. Nenhuma mensagem externa enviada.'); }
    } catch (error) { if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current) {
      setEnvioError(true);
      setNotice('');
      setErrors([getApiErrorStatus(error) === 401
        ? 'Sessão recusada pela API. Entre novamente na sua própria sessão antes de verificar este lote; não repita o envio agora.'
        : `A solicitação falhou; não repita o envio antes de verificar os contadores. ${getApiErrorMessage(error, 'Resposta da API indisponível.')}`]);
    } }
    finally { envioActionPending.current = false; setEnvioPending(false); }
  };

  const refreshEnvio = async () => {
    if (!entryId || envioActionPending.current || envioPolling.current) return;
    envioPolling.current = true;
    const scope = requestScope.current; const envioVersion = ++envioRevision.current;
    try { const { data } = await api.get<NonNullable<typeof envio>>(`/v1/admin/amigo-secreto/${entryId}/envio`); if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current) { setEnvio(data); if (data.mode === 'REAL') void loadItemStatus(entryId, scope, envioVersion); setEnvioError(false); } }
    catch (error) { if (scope === requestScope.current && envioVersion === envioRevision.current && identity === currentIdentity.current) { setEnvioError(getApiErrorStatus(error) !== 404); } }
    finally { envioPolling.current = false; }
  };
  const problems = validate(participants, countryCode);
  const itemIndicator = (person: Participant) => {
    if (!envio || envio.mode !== 'REAL') return null;
    const item = itemStatusReady && !envioError ? itemStatus[person.id] : undefined;
    const status = item?.status;
    const delivered = item?.deliveryStatus === 'DELIVERED' || item?.deliveryStatus === 'READ';
    const label = !item ? 'Status indisponível'
      : delivered ? 'Entrega confirmada pelo WhatsApp'
      : status === 'SENT' ? 'Enviado; entrega não confirmada'
      : status === 'AMBIGUOUS' ? 'Envio incerto; não reenviar'
      : status === 'FAILED' ? 'Falha no envio'
      : status === 'CANCELLED' ? 'Envio cancelado'
      : status === 'IN_FLIGHT' ? 'Enviando ou aguardando confirmação' : 'Aguardando envio';
    const color = !item ? '#6c757d' : delivered ? '#198754'
      : status === 'SENT' || status === 'AMBIGUOUS' ? '#b8860b'
      : status === 'FAILED' ? '#dc3545' : '#6c757d';
    return <span role="status" aria-label={`${person.name}: ${label}`} title={label} style={{ color }}>
      {status === 'IN_FLIGHT' && !delivered ? <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" /> : <span aria-hidden="true">● </span>}{label}
    </span>;
  };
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
    <p>Histórico salvo no restaurante. Abrir ou copiar revela o par; o envio automático só ocorre após preparar e confirmar um lote REAL com conta conectada.</p>
    <Card className="mb-3"><Card.Body><h2 className="h4">WhatsApp piloto local não oficial</h2>
      <p>Piloto local não oficial. Preparação real permanece pausada; envio exige confirmação específica posterior com conta conectada. Quem controla a conta vê mensagens enviadas. Não usar em produção.</p>
      {waError && <Alert variant="danger" role="alert">{waError}</Alert>}
      {wa.warning && <Alert variant="warning" role="alert">{wa.warning}</Alert>}
      {wa.error && <Alert variant="danger" role="alert">{wa.error}</Alert>}
      <p role="status">Conexão: {waLabels[wa.status] || 'Erro de conexão'}{wa.account ? ` — conta ${wa.account}` : ''}</p>
      {waImage && wa.status === 'qr' && <img src={waImage} alt="QR temporário para pareamento WhatsApp pelo titular" style={{ maxWidth: '100%', width: 300 }} />}
      <div className="d-flex gap-2 mt-2"><Button disabled={waPending || !['disconnected', 'closed', 'error'].includes(wa.status)} onClick={() => void waAction('connect')}>Gerar QR / reconectar</Button>
      <Button variant="outline-danger" disabled={waPending || wa.status === 'disconnected'} onClick={() => void waAction('disconnect')}>Desconectar</Button></div>
    </Card.Body></Card>
    <Card className="mb-3"><Card.Body><h2 className="h4">Histórico</h2><Button variant="outline-primary" onClick={() => { requestScope.current++; drawRevision.current++; envioRevision.current++; entryIdRef.current = null; setEntryId(null); setStatus('DRAFT'); setGroupName(''); setCountryCode('55'); setMode('random'); setTemplate(DEFAULT_TEMPLATE); setDirty(false); setParticipants([]); setPairs([]); setDrawn(false); setFixed([]); setGroupName(''); setEnvio(null); setItemStatus({}); setItemStatusReady(false); setEnvioLoading(false); setEnvioError(false); setOwnerConsent(false); setRecipientConsentIds([]); setRealConfirmation(false); setIntervalSeconds(60); }}>Novo sorteio</Button>{history.map(item => <Button key={item.id} variant="link" onClick={() => void load(item.id)}>{item.name} — {item.status} — {new Date(item.createdAt).toLocaleDateString('pt-BR')}</Button>)}</Card.Body></Card>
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
      <div className="table-responsive"><Table striped><thead><tr><th>Nome</th><th>Telefone</th>{envio?.mode === 'REAL' && <th>Status individual</th>}<th>Ações</th></tr></thead><tbody>{participants.map(p => <tr key={p.id}><td><Form.Control aria-label={`Nome de ${p.name || 'participante'}`} value={p.name} onChange={e => update(participants.map(item => item.id === p.id ? { ...item, name: e.target.value } : item))} /></td><td><Form.Control type="tel" aria-label={`Telefone de ${p.name || 'participante'}`} value={p.phone} isInvalid={!!p.phone && !normalizePhone(p.phone, countryCode)} onChange={e => update(participants.map(item => item.id === p.id ? { ...item, phone: e.target.value } : item))} /></td>{envio?.mode === 'REAL' && <td>{itemIndicator(p)}</td>}<td>{mode === 'manual' && <><Button variant="outline-secondary" disabled={participants[0].id === p.id} onClick={() => { const i = participants.findIndex(item => item.id === p.id); const next = [...participants]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; update(next); }}>Subir {p.name}</Button><Button variant="outline-secondary" disabled={participants.at(-1)?.id === p.id} onClick={() => { const i = participants.findIndex(item => item.id === p.id); const next = [...participants]; [next[i + 1], next[i]] = [next[i], next[i + 1]]; update(next); }}>Descer {p.name}</Button></>}<Button variant="outline-danger" onClick={() => update(participants.filter(item => item.id !== p.id))}>Remover</Button></td></tr>)}</tbody></Table></div>
      {participants.length > 0 && problems.length > 0 && <Alert variant="warning" role="alert"><ul className="mb-0">{problems.map((problem, index) => <li key={index}>{problem}</li>)}</ul></Alert>}
      <Form.Group controlId="as-mode" className="mb-2"><Form.Label>Modo</Form.Label><Form.Select value={mode} onChange={e => { drawRevision.current++; setMode(e.target.value as typeof mode); setDirty(true); setPairs([]); setDrawn(false); setFixed([]); }}><option value="random">Aleatório</option><option value="manual">Manual (ordem da lista)</option><option value="secret">Sigiloso com preferências</option></Form.Select></Form.Group>
      {mode === 'manual' && <p>Ordem: cada pessoa tira a próxima; a última tira a primeira. Reordenar revela a lista.</p>}
      {mode === 'secret' && <><p>Preferências fixas podem permitir deduzir outros pares.</p>{participants.map(p => <Form.Group key={p.id} className="mb-2"><Form.Label>{p.name} tira</Form.Label><Form.Select aria-label={`${p.name} tira`} value={fixed.find(e => e.giverId === p.id)?.receiverId || ''} onChange={e => { drawRevision.current++; setFixed([...fixed.filter(edge => edge.giverId !== p.id), ...(e.target.value ? [{ giverId: p.id, receiverId: e.target.value }] : [])]); setDirty(true); setDrawn(false); setPairs([]); }}><option value="">Sem preferência</option>{participants.filter(other => other.id !== p.id).map(other => <option value={other.id} key={other.id}>{other.name}</option>)}</Form.Select></Form.Group>)}</>}
      <div className="d-flex gap-2"><Button disabled={pasteInvalid || problems.length > 0 || !groupName.trim()} onClick={() => void save()}>Salvar rascunho</Button><Button disabled={!entryId || pasteInvalid || problems.length > 0} onClick={() => void sortear()}>Sortear</Button></div>
    </Card.Body></Card></fieldset>
    {drawn && !dirty && entryId && status === 'DRAFT' && <Button className="mb-3" variant="warning" onClick={async () => { if (!window.confirm('Finalizar este sorteio? O resultado não poderá ser alterado.')) return; const scope = requestScope.current; const revision = drawRevision.current; try { await api.post(`/v1/admin/amigo-secreto/${entryId}/finalize`); if (scope !== requestScope.current || revision !== drawRevision.current || identity !== currentIdentity.current) return; setStatus('FINAL'); sessionStorage.removeItem(draftKey); localStorage.removeItem(draftKey); setNotice('Finalizado. Para alterações, crie novo sorteio.'); const list = await api.get<typeof history>('/v1/admin/amigo-secreto'); if (scope === requestScope.current && identity === currentIdentity.current) setHistory(list.data); } catch { if (scope === requestScope.current && identity === currentIdentity.current) setErrors(['Não foi possível finalizar. Salve e sorteie novamente.']); } }}>Finalizar sorteio</Button>}
    {entryId && status === 'FINAL' && <Button className="mb-3" variant="outline-danger" onClick={async () => { if (!window.confirm('Revelar resultado? Esta ação será auditada e expõe todos os pares.')) return; const scope = requestScope.current; try { const { data } = await api.post<{ pairs: { giverId: string; receiverId: string }[] }>(`/v1/admin/amigo-secreto/${entryId}/reveal`); if (scope !== requestScope.current || identity !== currentIdentity.current) return; setPairs(data.pairs.map(edge => ({ giver: participants.find(p => p.id === edge.giverId)!, receiver: participants.find(p => p.id === edge.receiverId)! }))); } catch { if (scope === requestScope.current && identity === currentIdentity.current) setErrors(['Revelação não autorizada.']); } }}>Revelar resultado (auditado)</Button>}
    {entryId && status === 'FINAL' && <Card className="mb-3"><Card.Body><h2 className="h4">Fila WhatsApp {envio?.mode === 'REAL' ? 'REAL' : 'simulada'}</h2>
      <p>Piloto local: fila REAL só envia após confirmação específica. Mensagens reais podem ser vistas por quem controla a conta; sigilo não é absoluto. Prefira número dedicado.</p>
      {envioLoading && <p role="status">Consultando estado da fila…</p>}
      {envioError && <Alert variant="danger">Estado da fila indisponível. Não confirme outra fila antes de atualizar. <Button variant="outline-danger" disabled={envioPending || envioLoading} onClick={() => void refreshEnvio()}>Tentar novamente</Button></Alert>}
      {envio?.mode === 'SIMULATED' && <Alert variant="info">Este sorteio já possui fila simulada; ela não pode ser convertida em envio real. Crie outro sorteio para enviar pelo WhatsApp.</Alert>}
      {!envio && !envioLoading && !envioError ? <><p>Escolha abaixo: teste simulado não envia mensagens; WhatsApp real exige conta conectada, consentimento e confirmação do lote.</p><Form.Check id="as-owner-consent" label="Confirmo autorização do titular da conta para este lote" checked={ownerConsent} onChange={e => setOwnerConsent(e.target.checked)} />
        <p>Confirme autorização explícita de cada destinatário:</p>{participants.map(p => <Form.Check key={p.id} id={`as-consent-${p.id}`} label={p.name} checked={recipientConsentIds.includes(p.id)} onChange={e => setRecipientConsentIds(e.target.checked ? [...recipientConsentIds, p.id] : recipientConsentIds.filter(id => id !== p.id))} />)}
        <Form.Group controlId="as-interval"><Form.Label>Intervalo entre mensagens (segundos)</Form.Label><Form.Control type="number" min={10} max={3600} value={intervalSeconds} onChange={e => setIntervalSeconds(Number(e.target.value))} /><Form.Text>Teste real: mínimo 10 s; simulação: mínimo 60 s. Intervalo não evita bloqueio pelo WhatsApp.</Form.Text></Form.Group>
        <div className="d-flex flex-wrap gap-2 mt-2"><Button variant="outline-secondary" disabled={envioPending || !ownerConsent || recipientConsentIds.length !== participants.length || !Number.isInteger(intervalSeconds) || intervalSeconds < 60 || intervalSeconds > 3600} onClick={() => void envioAction('start')}>Testar fila simulada</Button><Button variant="success" disabled={envioPending || wa.status !== 'connected' || !wa.account || !ownerConsent || recipientConsentIds.length !== participants.length || !Number.isInteger(intervalSeconds) || intervalSeconds < 10 || intervalSeconds > 3600} onClick={() => void envioAction('prepare')}>Preparar envio pelo WhatsApp</Button></div></> : envio ? <><p role="status">Modo: {envio.mode}. Estado: {envio.status}. Intervalo: {envio.intervalSeconds}s. Pendentes: {envio.counts.PENDING || 0}; {envio.mode === 'REAL' ? 'aceitos pelo WhatsApp (entrega não verificada)' : 'enviados simulados'}: {envio.counts.SENT || 0}; falhas: {envio.counts.FAILED || 0}; ambíguos (sem reenvio): {envio.counts.AMBIGUOUS || 0}.</p>
        {envio.mode === 'REAL' && envio.status === 'PAUSED' && !envio.account && <><Form.Check id="as-real-confirmation" type="switch" label="Confirmo o envio real deste lote pelo WhatsApp" checked={realConfirmation} onChange={e => setRealConfirmation(e.target.checked)} /><Button variant="danger" disabled={envioPending || envioLoading || envioError || wa.status !== 'connected' || !wa.account || !realConfirmation} onClick={() => void envioAction('confirm')}>Enviar mensagens pelo WhatsApp</Button></>}
        <Button variant="outline-secondary" disabled={envioPending || envioLoading} onClick={() => void refreshEnvio()}>Atualizar contadores</Button>{envio.status === 'RUNNING' && <Button variant="warning" disabled={envioPending || envioError} onClick={() => void envioAction('pause')}>Pausar</Button>}{envio.status === 'PAUSED' && (envio.mode !== 'REAL' || !!envio.account) && <Button disabled={envioPending || envioError || (envio.mode === 'REAL' && (wa.status !== 'connected' || wa.account !== envio.account))} onClick={() => void envioAction('resume')}>Retomar</Button>}{envio.status !== 'CANCELLED' && <Button variant="danger" disabled={envioPending || envioError} onClick={() => void envioAction('cancel')}>Cancelar</Button>}</> : null}
    </Card.Body></Card>}
    {pairs.length > 0 && <Card><Card.Body><h2 className="h4">Resultados — {groupName || 'Amigo Secreto'}</h2>
      <Form.Group controlId="as-template" className="mb-3"><Form.Label>Modelo da mensagem (editável)</Form.Label><Form.Control as="textarea" rows={3} value={template} onChange={e => setTemplate(e.target.value)} /><Form.Text>Use {'{giver_name}'}, {'{receiver_name}'}, {'{group_name}'}, {'{receiver_phone}'}; telefone do sorteado só aparece se você incluir {'{receiver_phone}'}.</Form.Text></Form.Group>
      <Button variant="success" className="mb-3" onClick={() => { if (!window.confirm(`Abrir ${pairs.length} abas do WhatsApp? O navegador pode bloquear pop-ups. Nenhuma mensagem será enviada automaticamente.`)) return; pairs.forEach(openPair); }}>Abrir todos no WhatsApp</Button>
      <div className="table-responsive"><Table striped><thead><tr><th>Quem envia</th><th>Quem tirou</th><th>Ações</th></tr></thead><tbody>{pairs.map(pair => <tr key={pair.giver.id}><td>{pair.giver.name}</td><td>{pair.receiver.name}</td><td className="d-flex gap-2"><Button variant="success" onClick={() => openPair(pair)}>WhatsApp</Button><Button variant="secondary" onClick={() => void copyPair(pair)}>Copiar</Button></td></tr>)}</tbody></Table></div>
      <p>Confira cada mensagem antes de enviar manualmente. Para evitar bloqueio de abas, abra individualmente.</p>
    </Card.Body></Card>}
  </Container>;
}
