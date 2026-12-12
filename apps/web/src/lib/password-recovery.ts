const baseURL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

async function post(path: string, body: object): Promise<Response> {
  return fetch(`${baseURL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    credentials: 'omit',
  });
}

export function forgotPassword(email: string) {
  return post('/v1/auth/forgot-password', { email });
}

export function resetPassword(token: string, newPassword: string) {
  return post('/v1/auth/reset-password', { token, newPassword });
}
