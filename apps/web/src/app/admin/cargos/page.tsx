'use client';
import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '@/lib/api';

type Grant = { acao: 'PONTO_ESPELHO_EQUIPE_LER'; escopo: 'SETOR'; alvoId: number };
type Cargo = { id: number; nome: string; ativo: boolean; concessoes: Grant[] };
type Area = { id: number; nome: string };
type Pessoa = { id: number; nome: string; cargoId: number | null };
export default function CargosPage() {
  const [cargos, setCargos] = useState<Cargo[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [pessoas, setPessoas] = useState<Pessoa[]>([]);
  const [edicao, setEdicao] = useState<number | null>(null);
  const [nome, setNome] = useState('');
  const [setor, setSetor] = useState('');
  const [usuarioId, setUsuarioId] = useState('');
  const [cargoId, setCargoId] = useState('');
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');
  const carregar = async () => {
    const [c, a, p] = await Promise.all([api.get<Cargo[]>('/v1/admin/cargos'), api.get<Area[]>('/v1/areas'), api.get<Pessoa[]>('/v1/admin/cargos/colaboradores')]);
    setCargos(c.data); setAreas(a.data); setPessoas(p.data);
  };
  const colaboradores = pessoas;
  useEffect(() => { carregar().catch(e => setErro(getApiErrorMessage(e, 'Não foi possível carregar cargos'))); }, []);
  const executar = async (fn: () => Promise<unknown>) => {
    setErro(''); setSucesso('');
    try { await fn(); await carregar(); setSucesso('Alteração salva.'); return true; }
    catch (e) { setErro(getApiErrorMessage(e, 'Não foi possível salvar')); return false; }
  };
  return <main className="container py-4">
    <h1>Cargos da equipe</h1>
    <p>Cargo sem concessão é apenas visual. A tela configura a leitura do espelho por setor. Outras concessões disponíveis na API permanecem preservadas ao renomear; documentos, contabilidade e convites não são delegáveis por esta tela.</p>
    {erro && <p role="alert" className="text-danger">{erro}</p>}{sucesso && <p role="status">{sucesso}</p>}
    <form onSubmit={e => { e.preventDefault(); executar(() => api.post('/v1/admin/cargos', { nome, concessoes: setor ? [{ acao: 'PONTO_ESPELHO_EQUIPE_LER', escopo: 'SETOR', alvoId: Number(setor) }] : [] })); }}>
      <label htmlFor="cargo-nome">Nome do cargo</label><input id="cargo-nome" className="form-control" value={nome} maxLength={80} required onChange={e => setNome(e.target.value)} />
      <label htmlFor="cargo-setor">Setor permitido (vazio: sem acesso)</label><select id="cargo-setor" value={setor} onChange={e => setSetor(e.target.value)}><option value="">Sem acesso</option>{areas.map(a => <option key={a.id} value={a.id}>{a.nome}</option>)}</select>
      <button className="btn btn-primary mt-2">Criar cargo</button>
    </form>
    <ul className="mt-4">{cargos.map(c => <li key={c.id}>{c.nome} {c.ativo ? 'ativo' : 'desativado'} — {c.concessoes.length} concessão(ões) <button type="button" disabled={!c.ativo} onClick={() => { const novo = window.prompt('Nome do cargo', c.nome); if (novo?.trim()) executar(() => api.put(`/v1/admin/cargos/${c.id}`, { nome: novo.trim(), concessoes: c.concessoes.map(g => ({ acao: g.acao, escopo: g.escopo, alvoId: g.alvoId })) })); }}>Renomear</button> <button type="button" disabled={!c.ativo || c.concessoes.length > 1 || c.concessoes.some(g => g.escopo !== 'SETOR' || g.acao !== 'PONTO_ESPELHO_EQUIPE_LER')} title={c.concessoes.length > 1 || c.concessoes.some(g => g.escopo !== 'SETOR' || g.acao !== 'PONTO_ESPELHO_EQUIPE_LER') ? 'Edição indisponível para estas concessões; use Renomear sem alterar concessões' : undefined} onClick={() => { setEdicao(c.id); setNome(c.nome); setSetor(String(c.concessoes[0]?.alvoId ?? '')); }}>Editar concessões</button> <button type="button" disabled={!c.ativo} onClick={() => executar(() => api.delete(`/v1/admin/cargos/${c.id}`))}>Desativar</button></li>)}</ul>
    {edicao !== null && <form onSubmit={e => { e.preventDefault(); const c = cargos.find(item => item.id === edicao); if (c) void executar(() => api.put(`/v1/admin/cargos/${c.id}`, { nome, concessoes: setor ? [{ acao: 'PONTO_ESPELHO_EQUIPE_LER', escopo: 'SETOR', alvoId: Number(setor) }] : [] })).then(ok => { if (ok) setEdicao(null); }); }}>
      <h2>Editar concessões</h2><label htmlFor="cargo-edicao-nome">Nome</label><input id="cargo-edicao-nome" value={nome} onChange={e => setNome(e.target.value)} required maxLength={80} />
      <label htmlFor="cargo-edicao-setor">Setor permitido</label><select id="cargo-edicao-setor" value={setor} onChange={e => setSetor(e.target.value)}><option value="">Revogar concessões</option>{areas.map(a => <option key={a.id} value={a.id}>{a.nome}</option>)}</select>
      <button>Salvar concessões</button><button type="button" onClick={() => setEdicao(null)}>Cancelar</button>
    </form>}
    <form onSubmit={e => { e.preventDefault(); executar(() => api.put(`/v1/admin/cargos/usuario/${usuarioId}`, { cargoId: cargoId ? Number(cargoId) : null })); }}>
      <label htmlFor="cargo-usuario">Colaborador</label><select id="cargo-usuario" required value={usuarioId} onChange={e => { setUsuarioId(e.target.value); setCargoId(String(colaboradores.find(p => String(p.id) === e.target.value)?.cargoId ?? '')); }}><option value="">Selecione</option>{colaboradores.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}</select>
      <label htmlFor="cargo-atribuir">Cargo</label><select id="cargo-atribuir" value={cargoId} onChange={e => setCargoId(e.target.value)}><option value="">Sem cargo (revogar)</option>{cargos.filter(c => c.ativo).map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>
      <button className="btn btn-primary">Atribuir ou revogar</button>
    </form>
  </main>;
}
