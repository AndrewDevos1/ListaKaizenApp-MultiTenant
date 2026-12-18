'use client';
import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '@/lib/api';

type Grant = { acao: 'PONTO_ESPELHO_EQUIPE_LER'; escopo: 'SETOR'; alvoId: number };
type Cargo = { id: number; nome: string; ativo: boolean; concessoes: Grant[] };
export default function CargosPage() {
  const [cargos, setCargos] = useState<Cargo[]>([]);
  const [nome, setNome] = useState('');
  const [setor, setSetor] = useState('');
  const [usuarioId, setUsuarioId] = useState('');
  const [cargoId, setCargoId] = useState('');
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');
  const carregar = async () => { const { data } = await api.get<Cargo[]>('/v1/admin/cargos'); setCargos(data); };
  useEffect(() => { carregar().catch(e => setErro(getApiErrorMessage(e, 'Não foi possível carregar cargos'))); }, []);
  const executar = async (fn: () => Promise<unknown>) => {
    setErro(''); setSucesso('');
    try { await fn(); await carregar(); setSucesso('Alteração salva.'); }
    catch (e) { setErro(getApiErrorMessage(e, 'Não foi possível salvar')); }
  };
  return <main className="container py-4">
    <h1>Cargos da equipe</h1>
    <p>Cargo sem concessão é apenas visual. Nesta etapa, somente leitura do espelho de ponto da equipe está disponível. Documentos, contabilidade, jornadas e convites não são delegáveis.</p>
    {erro && <p role="alert" className="text-danger">{erro}</p>}{sucesso && <p role="status">{sucesso}</p>}
    <form onSubmit={e => { e.preventDefault(); executar(() => api.post('/v1/admin/cargos', { nome, concessoes: setor ? [{ acao: 'PONTO_ESPELHO_EQUIPE_LER', escopo: 'SETOR', alvoId: Number(setor) }] : [] })); }}>
      <label htmlFor="cargo-nome">Nome do cargo</label><input id="cargo-nome" className="form-control" value={nome} maxLength={80} required onChange={e => setNome(e.target.value)} />
      <label htmlFor="cargo-setor">ID do setor permitido (vazio: sem acesso)</label><input id="cargo-setor" className="form-control" type="number" min="1" value={setor} onChange={e => setSetor(e.target.value)} />
      <button className="btn btn-primary mt-2">Criar cargo</button>
    </form>
    <ul className="mt-4">{cargos.map(c => <li key={c.id}>{c.nome} {c.ativo ? 'ativo' : 'desativado'} — {c.concessoes.length} concessão(ões) <button type="button" disabled={!c.ativo} onClick={() => { const novo = window.prompt('Nome do cargo', c.nome); if (novo?.trim()) executar(() => api.put(`/v1/admin/cargos/${c.id}`, { nome: novo.trim(), concessoes: c.concessoes.map(g => ({ acao: g.acao, escopo: g.escopo, alvoId: g.alvoId })) })); }}>Renomear</button> <button type="button" disabled={!c.ativo} onClick={() => executar(() => api.delete(`/v1/admin/cargos/${c.id}`))}>Desativar</button></li>)}</ul>
    <form onSubmit={e => { e.preventDefault(); executar(() => api.put(`/v1/admin/cargos/usuario/${usuarioId}`, { cargoId: cargoId ? Number(cargoId) : null })); }}>
      <label htmlFor="cargo-usuario">ID do colaborador</label><input id="cargo-usuario" type="number" min="1" required value={usuarioId} onChange={e => setUsuarioId(e.target.value)} />
      <label htmlFor="cargo-atribuir">Cargo</label><select id="cargo-atribuir" value={cargoId} onChange={e => setCargoId(e.target.value)}><option value="">Sem cargo (revogar)</option>{cargos.filter(c => c.ativo).map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>
      <button className="btn btn-primary">Atribuir ou revogar</button>
    </form>
  </main>;
}
