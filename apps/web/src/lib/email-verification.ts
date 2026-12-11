const baseURL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export function requestVerification(email: string): Promise<Response> {
  return fetch(`${baseURL}/v1/auth/email/request-verification`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }), cache: 'no-store',
    credentials: 'omit', referrerPolicy: 'no-referrer',
  });
}

export function verifyEmail(token: string): Promise<Response> {
  return fetch(`${baseURL}/v1/auth/email/verify`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }), cache: 'no-store',
    credentials: 'omit', referrerPolicy: 'no-referrer',
  });
}
