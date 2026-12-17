'use client';

import { useEffect, useRef, useState } from 'react';
import { FiAlertTriangle, FiCheckCircle, FiChevronDown, FiClock, FiCoffee, FiRefreshCw, FiSearch, FiUser, FiUsers } from 'react-icons/fi';
import { LuHourglass } from 'react-icons/lu';
import type { AlertaTurno, PessoaTurno } from 'shared';
import { useDashboardPonto } from './useDashboardPonto';
import s from './DashboardPonto.module.css';

const indicadores = {
  ESCALADOS: ['Escalados', '', FiUsers],
  TRABALHANDO: ['Trabalhando', 'Trabalhando', FiUser],
  INTERVALO: ['Em intervalo', 'Em intervalo', FiCoffee],
  ATRASADO: ['Atrasados', 'Atrasado', FiClock],
  AGUARDANDO: ['Aguardando', 'Aguardando', LuHourglass],
  ENCERRADO: ['Encerrados', 'Encerrado', FiCheckCircle],
  PENDENTE: ['Pendências', 'A conferir', FiAlertTriangle],
} as const;
type Filtro = Exclude<keyof typeof indicadores, 'PENDENTE'>;
const filtros: Filtro[] = ['ESCALADOS', 'TRABALHANDO', 'INTERVALO', 'ATRASADO', 'AGUARDANDO', 'ENCERRADO'];
const prioridade: Record<AlertaTurno, number> = {
  INCONSISTENCIA: 0, SAIDA_A_CONFERIR: 1, ATRASO: 2, EXCESSO: 3, SEM_ESCALA: 4,
  PAUSA_NAO_INICIADA: 5, APOS_TURNO: 6, RETORNO_PROXIMO: 7,
};
const ordem = (p: PessoaTurno) => p.alerta ? prioridade[p.alerta] : p.pausa ? 8 : p.situacao === 'AGUARDANDO' ? 10 : p.situacao === 'ENCERRADO' ? 11 : 9;
const limpar = (txt: string) => txt.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const iniciais = (nome: string) => nome.trim().split(/\s+/).filter((_, i, partes) => !i || i === partes.length - 1).map(n => n[0]).join('').toUpperCase();
const fuso = 'America/Sao_Paulo';
const horaLocal = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const segundo = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, timeStyle: 'medium', hourCycle: 'h23' });
const dataLocal = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, day: 'numeric', month: 'short', year: 'numeric' });
const diaLocal = new Intl.DateTimeFormat('sv-SE', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' });
const hora = (n: number | null) => n === null ? '—' : horaLocal.format(n);
const min = (v: number) => Math.max(0, Math.floor(v / 60_000));
const duracao = (v: number) => min(v) < 60 ? min(v) + ' min' : Math.floor(min(v) / 60) + 'h' + String(min(v) % 60).padStart(2, '0');
const alem = (v: number) => min(v) ? duracao(v) : 'menos de 1 min';

function detalhe(p: PessoaTurno, agora: number, alerta = false) {
  switch (p.alerta) {
    case 'ATRASO': return (alerta ? 'Sem entrada há ' : '') + alem(agora - p.inicio!);
    case 'EXCESSO': return alerta ? 'Intervalo excedido em ' + alem(agora - p.pausa!.limite!)
      : alem(agora - p.pausa!.limite!) + ' além';
    case 'INCONSISTENCIA': return 'Conferir escala e batidas';
    case 'SAIDA_A_CONFERIR': return 'Possível saída sem registro';
    case 'APOS_TURNO': return 'Além do horário previsto';
    case 'PAUSA_NAO_INICIADA': return 'Intervalo previsto sem pausa';
    case 'RETORNO_PROXIMO': return 'Retorno próximo às ' + hora(p.pausa!.retorno);
    case 'SEM_ESCALA': if (alerta) return 'Batida sem escala de trabalho';
  }
  if (p.situacao === 'ENCERRADO') return 'Saída ' + hora(p.desde);
  if (p.pausa?.retorno) return 'Volta ' + hora(p.pausa.retorno);
  if (p.desde !== null) return duracao(agora - p.desde);
  return p.inicio && p.inicio > agora ? 'Em ' + Math.ceil((p.inicio - agora) / 60_000) + ' min' : 'Na tolerância';
}

function Equipe({ pessoas, agora, abrir }: { pessoas: PessoaTurno[]; agora: number; abrir: (id: number, origem: HTMLElement) => void }) {
  const hoje = diaLocal.format(agora);
  return <table className={s.tabela} aria-label="Pessoas do turno">
    <thead><tr>{['Nome', 'Jornada', 'Entrada', 'Situação', 'Detalhe'].map(t => <th key={t} scope="col">{t}</th>)}</tr></thead>
    <tbody>{pessoas.map(p => {
      const [, situacao, Icone] = indicadores[p.situacao];
      const noturno = p.inicio !== null && p.fim !== null && hora(p.fim) < hora(p.inicio);
      return <tr key={p.usuarioId} id={'turno-' + p.usuarioId} tabIndex={-1}>
        <td><button type="button" className={s.nome} onClick={e => abrir(p.usuarioId, e.currentTarget)} aria-label={'Abrir detalhe de ' + p.nome}><span aria-hidden="true">{iniciais(p.nome)}</span><strong>{p.nome}</strong></button></td>
        <td data-label="Jornada">
          {p.data !== hoje && <small>Dia {p.data.slice(5).split('-').reverse().join('/')}</small>}
          {p.inicio === null ? 'Sem escala' : <>{hora(p.inicio)}–{hora(p.fim)}{noturno && <small> +1 dia</small>}</>}
        </td>
        <td data-label="Entrada">{hora(p.entrada)}{p.entradaTardia && <small>Com atraso</small>}</td>
        <td><span className={s.estado} data-cor={p.situacao}><Icone aria-hidden="true" />{situacao}</span></td>
        <td className={p.alerta === 'EXCESSO' ? s.excesso : ''}>{detalhe(p, agora)}</td>
      </tr>;
    })}</tbody>
  </table>;
}

function Pausa({ pessoa: p, agora }: { pessoa: PessoaTurno; agora: number }) {
  const { inicio, retorno, limite } = p.pausa!;
  const excedeu = p.alerta === 'EXCESSO';
  const previsto = retorno && retorno > inicio ? retorno - inicio : null;
  return <div className={s.pausa}>
    <div><strong>{p.nome}</strong><span className={excedeu ? s.excesso : ''}>
      {min(agora - inicio)}{previsto ? ' / ' + min(previsto) : ''} min
    </span></div>
    {p.inicio === null && <small>Sem escala · fora dos totais</small>}
    {previsto && <progress aria-label={'Intervalo de ' + p.nome} max={previsto} value={Math.max(0, Math.min(agora - inicio, previsto))}
      className={excedeu ? s.excedido : ''} />}
    <small>Início às {hora(inicio)}{retorno !== null && ' · Retorno previsto às ' + hora(retorno)}
      {limite !== null && limite !== retorno && ' · Limite às ' + hora(limite)}</small>
    {excedeu && <small className={s.excesso}>{detalhe(p, agora, true)}</small>}
  </div>;
}

function Painel({ restauranteId, onAtalho, podeCorrigir }: { restauranteId: number; onAtalho: (usuarioId: number, data: string) => void; podeCorrigir: (usuarioId: number) => boolean }) {
  const { quadro, agora, referencia, erro, ocupado, atualizar } = useDashboardPonto(restauranteId);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<Filtro | null>(null);
  const [area, setArea] = useState('TODAS');
  const [selecionado, setSelecionado] = useState<number | null>(null);
  const origem = useRef<HTMLElement | null>(null);
  const dialogo = useRef<HTMLDialogElement | null>(null);
  useEffect(() => { setSelecionado(null); setArea('TODAS'); }, [restauranteId]);
  useEffect(() => {
    if (selecionado === null) return;
    dialogo.current?.showModal();
    return () => { dialogo.current?.close(); origem.current?.focus(); };
  }, [selecionado]);
  const abrir = (id: number, elemento: HTMLElement) => { origem.current = elemento; setSelecionado(id); };
  const fechar = () => setSelecionado(null);
  const pessoas = [...(quadro?.pessoas ?? [])].sort((a, b) => ordem(a) - ordem(b));
  const escalados = pessoas.filter(p => p.inicio !== null);
  const alertas = pessoas.filter(p => p.alerta);
  const pausas = pessoas.filter(p => p.pausa);
  const grupo = (p: PessoaTurno) => !p.areas?.length ? 'SEM_SETOR' : p.areas.length > 1 ? 'MULTIPLAS' : String(p.areas[0].id);
  const grupos = [
    ...(quadro?.areas ?? []).map(a => ({ id: String(a.id), nome: a.nome })),
    { id: 'SEM_SETOR', nome: 'Sem setor' }, { id: 'MULTIPLAS', nome: 'Múltiplas áreas' },
  ];
  const areaAtual = area === 'TODAS' || grupos.some(g => g.id === area) ? area : 'TODAS';
  const visiveis = pessoas.filter(p => (!filtro || (p.inicio !== null && (filtro === 'ESCALADOS' || p.situacao === filtro)))
    && (areaAtual === 'TODAS' || grupo(p) === areaAtual) && limpar(p.nome).includes(limpar(busca)));
  const equipe = visiveis.filter(p => p.inicio !== null);
  const avulsos = visiveis.filter(p => p.inicio === null);
  const limparFiltros = () => { setBusca(''); setFiltro(null); setArea('TODAS'); };

  return <>
    <div className={s.cabecalho}>
      <h2>Dashboard do Ponto</h2>
      <div className={s.sync}>
        {quadro && <>
          <strong title="Hora do restaurante (Brasília)" aria-live="off">{dataLocal.format(agora)} · {segundo.format(agora)}</strong>
          <span data-falha={!!erro}>{erro ? 'Último sucesso' : 'Atualizado'} às {segundo.format(quadro.agora)}</span>
        </>}
        <button type="button" onClick={atualizar} aria-disabled={ocupado} aria-label="Atualizar painel" title="Atualizar painel">
          <FiRefreshCw aria-hidden="true" />Atualizar
        </button>
      </div>
    </div>
    {erro && <p className={s.erro} role="alert">{erro} {quadro ? 'Dados desatualizados. Os tempos estão pausados até a próxima sincronização.' : 'Tente atualizar novamente.'}</p>}
    {!quadro && !erro && <p role="status">Carregando equipe…</p>}
    {quadro && <>
      <div className={s.indicadores}>
        {filtros.map(f => {
          const [titulo, , Icone] = indicadores[f];
          const n = f === 'ESCALADOS' ? escalados.length : escalados.filter(p => p.situacao === f).length;
          return <button key={f} type="button" data-cor={f} aria-pressed={filtro === f}
            onClick={() => setFiltro(filtro === f ? null : f)}>
            <Icone aria-hidden="true" /><span>{titulo}<strong>{n}</strong></span>
          </button>;
        })}
      </div>
      <section className={s.setores} aria-label="Cobertura por área atribuída">
        <h3>Áreas atribuídas</h3><div>{grupos.map(g => {
          const membros = escalados.filter(p => grupo(p) === g.id);
          return <button type="button" key={g.id} aria-pressed={areaAtual === g.id} onClick={() => setArea(areaAtual === g.id ? 'TODAS' : g.id)}>
            <strong>{g.nome}</strong><span>Escalados {membros.length} · Trabalhando {membros.filter(p => p.situacao === 'TRABALHANDO').length} · Intervalo {membros.filter(p => p.situacao === 'INTERVALO').length} · Atrasados {membros.filter(p => p.situacao === 'ATRASADO').length}</span>
          </button>;
        })}</div><small>Grupos exclusivos; pessoas com várias áreas ficam apenas em Múltiplas áreas. Total global: {escalados.length} pessoas distintas.</small>
      </section>
      <div className={s.grade}>
        <section className={s.equipe} aria-label="Equipe do turno">
          <div className={s.busca}>
            <h3>Equipe do turno</h3>
            <label><FiSearch aria-hidden="true" /><input aria-label="Buscar nome" type="search" placeholder="Buscar nome"
              value={busca} onChange={e => setBusca(e.target.value)} /></label>
            <label className={s.seletor}>Área atribuída <select aria-label="Filtrar por área" value={areaAtual} onChange={e => setArea(e.target.value)}>
              <option value="TODAS">Todas</option>{grupos.map(g => <option key={g.id} value={g.id}>{g.nome}</option>)}
            </select></label>
          </div>
          {(filtro || busca || areaAtual !== 'TODAS') && <div className={s.filtro}><span role="status">{visiveis.length} de {pessoas.length} · {filtro ? indicadores[filtro][0] : areaAtual !== 'TODAS' ? grupos.find(g => g.id === areaAtual)?.nome : 'Busca'}</span>
            <button type="button" onClick={limparFiltros}>Limpar filtros</button></div>}
          {equipe.length > 0 && <Equipe pessoas={equipe} agora={referencia} abrir={abrir} />}
          {avulsos.length > 0 && <><h4>Sem escala de trabalho · fora dos totais</h4><Equipe pessoas={avulsos} agora={referencia} abrir={abrir} /></>}
          {!visiveis.length && <p>{pessoas.length ? 'Nenhuma pessoa corresponde aos filtros.' : 'Nenhuma escala ou batida para o turno.'}</p>}
        </section>
        <aside className={s.lateral} aria-label="Acompanhamento do turno">
          <details open>
            <summary><FiAlertTriangle aria-hidden="true" />Atenção <FiChevronDown aria-hidden="true" /></summary>
            {alertas.map(p => <button type="button" key={p.usuarioId} className={s.aviso} onClick={e => abrir(p.usuarioId, e.currentTarget)}
              data-urgente={prioridade[p.alerta!] <= 3}><strong>{p.nome}</strong>{detalhe(p, referencia, true)}</button>)}
            {!alertas.length && <p>Sem alertas no momento.</p>}
          </details>
          <details open>
            <summary><FiCoffee aria-hidden="true" />Intervalos agora <FiChevronDown aria-hidden="true" /></summary>
            {pausas.map(p => <Pausa key={p.usuarioId} pessoa={p} agora={referencia} />)}
            {!pausas.length && <p>Ninguém em intervalo.</p>}
          </details>
        </aside>
      </div>
      {selecionado !== null && <dialog ref={dialogo} className={s.detalhe} onClose={fechar} aria-label="Detalhe do turno">
        {(() => { const p = pessoas.find(item => item.usuarioId === selecionado);
          if (!p) return <><p>Esta pessoa não está mais no turno. Atualize o painel.</p><button type="button" onClick={fechar}>Fechar detalhe</button></>;
          return <>
            <header><h3>{p.nome}</h3><button type="button" onClick={fechar} aria-label="Fechar detalhe">Fechar ×</button></header>
            <p><strong>{indicadores[p.situacao][1] || 'Escalado'}</strong> · Data operacional {p.data} · {p.areas?.length ? p.areas.map(a => a.nome).join(', ') : 'Sem setor'}</p>
            <p>Previsto: {hora(p.inicio)}–{hora(p.fim)} · Tolerância {p.toleranciaMinutos} min</p>
            <p>Trabalho líquido até a última atualização (parcial em turno aberto): {p.trabalhadoMs == null ? 'A conferir / sem registro' : duracao(p.trabalhadoMs)} · Pausa realizada: {p.pausaRealMs == null ? 'Não registrada' : duracao(p.pausaRealMs)}</p>
            <p>Pausa prevista: {p.pausaPrevistaMinutos == null ? 'Não informada' : p.pausaPrevistaMinutos + ' min'} · Retorno previsto: {hora(p.pausa?.retorno ?? null)}</p>
            <h4>Batidas registradas</h4><ol>{p.batidas?.length ? p.batidas.map((b, i) => <li key={i}>{b.tipo} · {dataLocal.format(b.instante)} {hora(b.instante)}</li>) : <li>Sem batidas registradas para esta data.</li>}</ol>
            {p.alerta && <p role="status">Atenção: {detalhe(p, referencia, true)}</p>}
            <nav aria-label="Atalhos autorizados do ponto">{podeCorrigir(p.usuarioId) && <a href="#espelho" onClick={() => { onAtalho(p.usuarioId, p.data); fechar(); }}>Espelho e correção</a>}<a href="#jornadas" onClick={fechar}>Jornadas</a><a href="#banco" onClick={fechar}>Banco de horas</a></nav>
          </>;
        })()}
      </dialog>}
      <small className={s.nota}>Situação pelas batidas registradas · Horário de Brasília · Atualização a cada 15 s</small>
    </>}
  </>;
}

export default function DashboardPonto({ gestor, restauranteId, onAtalho, podeCorrigir }: { gestor: boolean; restauranteId: number; onAtalho: (usuarioId: number, data: string) => void; podeCorrigir: (usuarioId: number) => boolean }) {
  const [ativa, setAtiva] = useState('#visao-geral');
  useEffect(() => {
    const hash = () => setAtiva(location.hash || '#visao-geral');
    hash();
    window.addEventListener('hashchange', hash);
    return () => window.removeEventListener('hashchange', hash);
  }, []);
  const abas = [['#visao-geral', 'Dashboard'], ['#jornadas', 'Jornadas e atribuições'],
    ['/admin/calendario-equipe' + (!gestor ? '?restauranteId=' + restauranteId : ''), 'Calendário'],
    ['#espelho', 'Espelho'], ['#banco', 'Banco de horas']];
  if (gestor) abas.push(['#folgas', 'Folgas']);
  return <section id="visao-geral" className={s.painel}>
    <nav aria-label="Áreas do ponto">
      {abas.map(([href, nome]) => <a key={href} href={href} aria-current={href === ativa ? 'location' : undefined}>{nome}</a>)}
    </nav>
    <Painel restauranteId={restauranteId} onAtalho={onAtalho} podeCorrigir={podeCorrigir} />
  </section>;
}
