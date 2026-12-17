'use client';

import { useEffect, useState } from 'react';
import type { Sessao } from 'shared';
import { useAuth } from '@/contexts/AuthContext';
import api, { currentSession, rememberSession } from '@/lib/api';

type Scope = 'restaurante' | 'global';
type Device = { id: string; dispositivo: string; ultimaAtividade: string };
const label = { restaurante: 'Política do restaurante', global: 'Padrão global' };
const units = [{ size: 1440, name: 'dias' }, { size: 60, name: 'horas' }, { size: 1, name: 'minutos' }];
function unitFor(minutes: number) {
  return units.find(unit => minutes % unit.size === 0)!;
}

function showDuration(minutes: number) {
  if (minutes === 0) return 'Nunca sair por inatividade';
  const { size, name } = unitFor(minutes);
  const n = minutes / size;
  return `Sair após ${n} ${n === 1 ? name.slice(0, -1) : name} de inatividade`;
}

function Policy({ scope, value, save }: { scope: Scope; value: number | null; save: (min: number | null) => Promise<void> }) {
  const [mode, setMode] = useState(value === null ? 'padrao' : value === 0 ? 'nunca' : 'tempo');
  const [size, setSize] = useState(unitFor(value || 60).size);
  const [amount, setAmount] = useState(String((value || 60) / size));
  const [busy, setBusy] = useState(false);
  const minutes = mode === 'padrao' ? null : mode === 'nunca' ? 0 : Number(amount) * size;
  const valid = mode !== 'tempo' || (amount.trim() !== '' && Number.isInteger(Number(amount)) && minutes! >= 15 && minutes! <= 172800);
  return <form className="border-top pt-3 mt-3" onSubmit={async e => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    try { await save(minutes); } finally { setBusy(false); }
  }}>
    <label className="form-label fw-semibold" htmlFor={scope}>{label[scope]}</label>
    <div className="d-flex flex-wrap gap-2">
      <select className="form-select w-auto mw-100" id={scope} value={mode} onChange={e => setMode(e.target.value)}>
        {scope !== 'global' && <option value="padrao">Usar padrão global</option>}
        <option value="nunca">Nunca sair</option>
        <option value="tempo">Sair após</option>
      </select>
      {mode === 'tempo' && <>
        <input className="form-control" style={{ maxWidth: 112 }} aria-label={`Duração · ${label[scope]}`}
          type="number" min={Math.ceil(15 / size)} max={172800 / size} step="1" required value={amount}
          onChange={e => setAmount(e.target.value)} />
        <select className="form-select w-auto" aria-label={`Unidade · ${label[scope]}`} value={size} onChange={e => setSize(Number(e.target.value))}>
          {units.map(u => <option key={u.size} value={u.size}>{Number(amount) === 1 ? u.name.slice(0, -1) : u.name}</option>)}
        </select>
      </>}
      <button className="btn btn-primary" disabled={busy || !valid || value === minutes}>Salvar</button>
    </div>
    {mode === 'tempo' && <small className={valid ? 'text-body-secondary' : 'text-danger'}>De 15 minutos a 120 dias sem atividade. Aviso 1 minuto antes de sair. A credencial pode exigir nova autenticação após 90 dias sem renovação.</small>}
  </form>;
}

export default function SessionSettings() {
  const { user } = useAuth();
  const [info, setInfo] = useState<Sessao | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [message, setMessage] = useState('');
  const id = typeof window === 'undefined' ? null : currentSession()?.id;
  useEffect(() => {
    if (!id || !user || user.impersonating) return;
    const update = () => {
      const next = currentSession();
      if (next?.id === id) setInfo(next);
    };
    update();
    const load = () => api.get<Device[]>('/v1/auth/sessao/dispositivos')
      .then(r => { if (currentSession()?.id === id) setDevices(r.data); })
      .catch(() => setMessage('Não foi possível consultar os dispositivos.'));
    void load();
    window.addEventListener('kaizen-sessao', update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener('kaizen-sessao', update);
      window.removeEventListener('storage', update);
    };
  }, [id, user, info?.aviso?.ate]);
  if (!user || user.impersonating) return null;
  if (!info || !id || info.id !== id) return <p className="m-3">Entre novamente para consultar sua sessão.</p>;
  const scopes: Scope[] = [];
  if (user.role === 'SUPER_ADMIN') scopes.push('global');
  if (user.role === 'ADMIN' && user.restauranteId) scopes.push('restaurante');
  async function save(escopo: Scope, minutos: number | null) {
    try {
      const { data } = await api.put<Sessao>('/v1/auth/sessao', { escopo, minutos });
      rememberSession(data);
      setMessage('Preferência salva.');
    } catch { setMessage('Não foi possível salvar. Confira a conexão e tente novamente.'); }
  }
  async function revoke(target: string) {
    try {
      await api.delete(`/v1/auth/sessao/dispositivos/${target}`);
      setDevices(list => list.filter(item => item.id !== target));
      setMessage('Acesso encerrado.');
    } catch { setMessage('Não foi possível encerrar o acesso. Atualize a lista de dispositivos.'); }
  }
  return <section className="card p-3 m-3" aria-labelledby="titulo-sessao">
    <h2 id="titulo-sessao" className="h5">Sessão</h2>
    <p className="mb-1">Regra ativa · <strong>{showDuration(info.minutos)}</strong> ({info.origem})</p>
    <small>Nunca desativa apenas a saída por inatividade. Sem renovação válida, a credencial exige novo login em até 90 dias. Em outro aparelho, um novo login encerra o anterior em 1 minuto.</small>
    {scopes.map(scope => <Policy key={`${scope}-${info[scope]}`} scope={scope} value={info[scope]} save={v => save(scope, v)} />)}
    {message && <p className="mt-2" role="status">{message}</p>}
    <h3 className="h6 mt-4">Aparelhos conectados</h3>
    {devices.map(d => <div key={d.id} className="border-top py-2 d-flex flex-wrap gap-2 justify-content-between align-items-center">
      <div>{d.dispositivo}{d.id === id ? ' · Este aparelho' : ''}
        <small className="d-block">Última atividade em {new Date(d.ultimaAtividade).toLocaleString('pt-BR')}</small>
      </div>
      {d.id !== id && <button className="btn btn-sm btn-outline-danger" onClick={() => void revoke(d.id)}>Encerrar acesso</button>}
    </div>)}
  </section>;
}
