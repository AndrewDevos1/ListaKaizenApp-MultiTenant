'use client';

import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';

export function useTenantHref() {
  const { user } = useAuth();
  const id = useSearchParams().get('restauranteId');
  return (href: string) => {
    if (user?.role !== 'SUPER_ADMIN' || !id || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || !href.startsWith('/') || href.startsWith('//')) return href;
    const target = new URL(href, 'https://local.invalid');
    target.searchParams.set('restauranteId', id);
    return `${target.pathname}${target.search}${target.hash}`;
  };
}
