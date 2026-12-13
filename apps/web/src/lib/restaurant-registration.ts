const baseURL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export function registerRestaurant(details: { nome: string; email: string; senha: string; restauranteNome: string; telefone: string; username?: string; acceptedTerms: true; termsVersion: '2026-12-13-draft-1'; privacyVersion: '2026-12-13-draft-1' }): Promise<Response> {
  if (process.env.NEXT_PUBLIC_LEGAL_APPROVED !== 'true') return Promise.reject(new Error('Cadastro aguardando aprovação jurídica'));
  return fetch(`${baseURL}/v1/auth/register-restaurant`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(details), cache: 'no-store',
    credentials: 'omit', referrerPolicy: 'no-referrer',
  });
}
