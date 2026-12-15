export function estadoAlertaIntervalo(dueAt: number, agora: number): { fase: 'indisponivel' | 'normal' | 'minuto' | 'vencido'; segundos: number } {
  if (!Number.isFinite(dueAt) || !Number.isFinite(agora)) return { fase: 'indisponivel', segundos: 0 };
  const segundos = Math.max(0, Math.ceil((dueAt - agora) / 1000));
  return { fase: segundos === 0 ? 'vencido' : segundos <= 60 ? 'minuto' : 'normal', segundos };
}
