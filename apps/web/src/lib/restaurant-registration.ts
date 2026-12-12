const baseURL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export function registerRestaurant(details: { nome: string; email: string; senha: string; restauranteNome: string; cnpj?: string }): Promise<Response> {
  return fetch(`${baseURL}/v1/auth/register-restaurant`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(details), cache: 'no-store',
    credentials: 'omit', referrerPolicy: 'no-referrer',
  });
}
