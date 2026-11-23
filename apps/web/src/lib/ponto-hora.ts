export function dataHoraSaoPaulo(data: string, hora: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !/^\d{2}:\d{2}$/.test(hora)) throw new Error('Data ou horário inválido.');
  const local = `${data}T${hora}:00`, utc = Date.parse(`${local}Z`);
  if (Number.isNaN(utc)) throw new Error('Data ou horário inválido.');
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const matches: number[] = [];
  for (let offset = -240; offset <= -120; offset++) {
    const p = Object.fromEntries(f.formatToParts(new Date(utc - offset * 60000)).filter((x) => x.type !== 'literal').map((x) => [x.type, x.value]));
    if (`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}` === local) matches.push(offset);
  }
  if (matches.length !== 1) throw new Error('Horário inexistente ou ambíguo em São Paulo.');
  const offset = matches[0];
  return `${local}${offset < 0 ? '-' : '+'}${String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')}:${String(Math.abs(offset) % 60).padStart(2, '0')}`;
}
