interface AuditLog {
  acao: string;
  usuarioId?: number | null;
  usuarioNome?: string | null;
  operatorId?: number | null;
  operatorNome?: string | null;
  impersonationSessionId?: number | null;
  entidadeId?: number | null;
  detalhes?: unknown;
}

export function auditActors(log: AuditLog) {
  if (log.acao === 'IMPERSONATION_STARTED' || log.acao === 'IMPERSONATION_ENDED') {
    const target = log.detalhes && typeof log.detalhes === 'object' && 'targetUserId' in log.detalhes ? log.detalhes.targetUserId : null;
    return {
      effective: typeof target === 'number' && Number.isSafeInteger(target) && target > 0 ? target : '-',
      operator: log.usuarioNome ?? log.usuarioId ?? '-',
      session: log.entidadeId ?? '-',
    };
  }
  return {
    effective: log.usuarioNome ?? log.usuarioId ?? '-',
    operator: log.operatorNome ?? log.operatorId ?? 'Ação própria',
    session: log.impersonationSessionId ?? '-',
  };
}
