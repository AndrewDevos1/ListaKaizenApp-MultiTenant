import { useCallback, useRef } from 'react';

function gerarUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// Status HTTP em que o servidor garantidamente NÃO aplicou a operação:
// uma nova tentativa (possivelmente com outro payload) pode usar uma chave nova.
const FALHAS_DEFINITIVAS = new Set([400, 401, 403, 404, 422]);

export function falhaDefinitiva(status: number | undefined) {
  return status !== undefined && FALHAS_DEFINITIVAS.has(status);
}

/**
 * Chave de idempotência estável: a mesma UUID é reutilizada em reenvios
 * (timeout, rede, 5xx) até a operação ter sucesso ou replay; só então é descartada.
 */
export function useIdempotencyKey() {
  const ref = useRef<string | null>(null);
  const obter = useCallback(() => {
    if (!ref.current) ref.current = gerarUuid();
    return ref.current;
  }, []);
  const descartar = useCallback(() => {
    ref.current = null;
  }, []);
  return { obter, descartar };
}
