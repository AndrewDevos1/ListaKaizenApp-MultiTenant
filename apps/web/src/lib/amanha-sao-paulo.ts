export function amanhaSaoPaulo(agora = new Date()) {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(agora);
  const parte = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === tipo)?.value;
  return new Date(Date.UTC(Number(parte('year')), Number(parte('month')) - 1, Number(parte('day')) + 1)).toISOString().slice(0, 10);
}
