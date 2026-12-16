'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { FiAlertTriangle, FiCheckCircle, FiChevronDown, FiClock, FiCoffee, FiRefreshCw, FiSearch, FiUser, FiUsers } from 'react-icons/fi';
import { LuHourglass } from 'react-icons/lu';
import type { AlertaTurno, PessoaTurno } from 'shared';
import { useAuth } from '@/contexts/AuthContext';
import { resolveRestauranteId } from '@/lib/impersonation-context';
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

function Equipe({ pessoas, agora }: { pessoas: PessoaTurno[]; agora: number }) {
  return <table className={s.tabela} aria-label="Pessoas do turno">
    <thead><tr>{['Nome', 'Jornada', 'Entrada', 'Situação', 'Detalhe'].map(t => <th key={t} scope="col">{t}</th>)}</tr></thead>
    <tbody>{pessoas.map(p => {
      const [, situacao, Icone] = indicadores[p.situacao];
      const noturno = p.inicio !== null && p.fim !== null && hora(p.fim) < hora(p.inicio);
      return <tr key={p.usuarioId} id={'turno-' + p.usuarioId} tabIndex={-1}>
        <td><div className={s.nome}><span aria-hidden="true">{iniciais(p.nome)}</span><strong>{p.nome}</strong></div></td>
        <td data-label="Jornada">{p.inicio === null ? 'Sem escala' : <>{hora(p.inicio)}–{hora(p.fim)}{noturno && <small> +1 dia</small>}</>}</td>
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
    {previsto && <progress aria-label={'Intervalo de ' + p.nome} max={previsto} value={Math.max(0, Math.min(agora - inicio, previsto))}
      className={excedeu ? s.excedido : ''} />}
    <small>Início às {hora(inicio)}{retorno !== null && ' · Retorno previsto às ' + hora(retorno)}
      {limite !== null && limite !== retorno && ' · Limite às ' + hora(limite)}</small>
    {excedeu && <small className={s.excesso}>{detalhe(p, agora, true)}</small>}
  </div>;
}

function Painel({ restauranteId }: { restauranteId: number }) {
  const { quadro, agora, referencia, erro, ocupado, atualizar } = useDashboardPonto(restauranteId);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<Filtro | null>(null);
  const pessoas = [...(quadro?.pessoas ?? [])].sort((a, b) => ordem(a) - ordem(b));
  const escalados = pessoas.filter(p => p.inicio !== null);
  const alertas = pessoas.filter(p => p.alerta);
  const pausas = pessoas.filter(p => p.pausa);
  const visiveis = pessoas.filter(p => (!filtro || (p.inicio !== null && (filtro === 'ESCALADOS' || p.situacao === filtro)))
    && limpar(p.nome).includes(limpar(busca)));
  const equipe = visiveis.filter(p => p.inicio !== null);
  const avulsos = visiveis.filter(p => p.inicio === null);
  const limparFiltros = () => { setBusca(''); setFiltro(null); };
  function localizar(id: number) {
    limparFiltros();
    requestAnimationFrame(() => {
      const linha = document.getElementById('turno-' + id);
      linha?.focus({ preventScroll: true });
      linha?.scrollIntoView({ block: 'center' });
    });
  }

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
      <div className={s.grade}>
        <section className={s.equipe} aria-label="Equipe do turno">
          <div className={s.busca}>
            <h3>Equipe do turno</h3>
            <label><FiSearch aria-hidden="true" /><input aria-label="Buscar nome" type="search" placeholder="Buscar nome"
              value={busca} onChange={e => setBusca(e.target.value)} /></label>
          </div>
          {(filtro || busca) && <div className={s.filtro}><span role="status">{visiveis.length} de {pessoas.length} · {filtro ? indicadores[filtro][0] : 'Busca'}</span>
            <button type="button" onClick={limparFiltros}>Limpar filtros</button></div>}
          {equipe.length > 0 && <Equipe pessoas={equipe} agora={referencia} />}
          {avulsos.length > 0 && <><h4>Sem escala de trabalho · fora dos totais</h4><Equipe pessoas={avulsos} agora={referencia} /></>}
          {!visiveis.length && <p>{pessoas.length ? 'Nenhuma pessoa corresponde aos filtros.' : 'Nenhuma escala ou batida para o turno.'}</p>}
        </section>
        <aside className={s.lateral} aria-label="Acompanhamento do turno">
          <details open>
            <summary><FiAlertTriangle aria-hidden="true" />Atenção <FiChevronDown aria-hidden="true" /></summary>
            {alertas.map(p => <button type="button" key={p.usuarioId} className={s.aviso} onClick={() => localizar(p.usuarioId)}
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
      <small className={s.nota}>Situação pelas batidas registradas · Horário de Brasília · Atualização a cada 15 s</small>
    </>}
  </>;
}

export default function DashboardPonto({ gestor }: { gestor: boolean }) {
  const { user } = useAuth();
  const selecionado = useSearchParams().get('restauranteId');
  const global = user?.role === 'SUPER_ADMIN';
  const id = global ? resolveRestauranteId(selecionado, typeof window === 'undefined' ? null : sessionStorage.getItem('restauranteId')) : user?.restauranteId;
  const [ativa, setAtiva] = useState('#visao-geral');
  useEffect(() => {
    const hash = () => setAtiva(location.hash || '#visao-geral');
    hash();
    window.addEventListener('hashchange', hash);
    return () => window.removeEventListener('hashchange', hash);
  }, []);
  const abas = [['#visao-geral', 'Dashboard'], ['#jornadas', 'Jornadas e atribuições'],
    ['/admin/calendario-equipe' + (global && id ? '?restauranteId=' + id : ''), 'Calendário'],
    ['#espelho', 'Espelho'], ['#banco', 'Banco de horas']];
  if (gestor) abas.push(['#folgas', 'Folgas']);
  return <section id="visao-geral" className={s.painel}>
    <nav aria-label="Áreas do ponto">
      {abas.map(([href, nome]) => <a key={href} href={href} aria-current={href === ativa ? 'location' : undefined}>{nome}</a>)}
    </nav>
    {id && user ? <Painel key={[user.id, user.impersonationSessionId, id].join('-')} restauranteId={id} />
      : <p>Selecione o restaurante para consultar a equipe.</p>}
  </section>;
}
