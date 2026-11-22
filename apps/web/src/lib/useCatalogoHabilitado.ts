import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { catalogoHabilitado, type FlagsTenant } from './catalogoHabilitado';

function restauranteSelecionado(search: string | null): string | null {
  const id = search ?? sessionStorage.getItem('restauranteId');
  return id && /^\d+$/.test(id) ? id : null;
}

/** 'loading' enquanto a flag do tenant selecionado (SUPER_ADMIN) não resolveu. */
export function useCatalogoHabilitado(): 'loading' | 'enabled' | 'disabled' {
  const { user, isSuperAdmin, loading } = useAuth();
  const searchParams = useSearchParams();
  const selectedId = restauranteSelecionado(searchParams.get('restauranteId'));
  const [flags, setFlags] = useState<FlagsTenant>(null);
  const [flagsId, setFlagsId] = useState<string | null>(null);

  useEffect(() => {
    if (!isSuperAdmin) return;
    setFlags(null);
    setFlagsId(null);
    if (!selectedId) return;
    let vivo = true;
    api.get<FlagsTenant>(`/restaurantes/${selectedId}`)
      .then(({ data }) => { if (vivo) setFlags(data); })
      .catch(() => undefined)
      .finally(() => { if (vivo) setFlagsId(selectedId); });
    return () => { vivo = false; };
  }, [isSuperAdmin, selectedId]);

  if (loading || (isSuperAdmin && flagsId !== selectedId)) return 'loading';
  return catalogoHabilitado(user, flags) ? 'enabled' : 'disabled';
}
