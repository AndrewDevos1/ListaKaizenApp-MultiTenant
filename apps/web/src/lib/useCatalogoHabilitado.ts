import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { catalogoHabilitado, type FlagsTenant } from './catalogoHabilitado';

function restauranteSelecionado(): string | null {
  const q = new URLSearchParams(window.location.search).get('restauranteId');
  const id = q ?? sessionStorage.getItem('restauranteId');
  return id && /^\d+$/.test(id) ? id : null;
}

/** 'loading' enquanto a flag do tenant selecionado (SUPER_ADMIN) não resolveu. */
export function useCatalogoHabilitado(): 'loading' | 'enabled' | 'disabled' {
  const { user, isSuperAdmin, loading } = useAuth();
  const [flags, setFlags] = useState<FlagsTenant>(null);
  const [resolvido, setResolvido] = useState(false);

  useEffect(() => {
    if (!isSuperAdmin) return;
    const id = restauranteSelecionado();
    if (!id) { setResolvido(true); return; }
    let vivo = true;
    api.get<FlagsTenant>(`/restaurantes/${id}`)
      .then(({ data }) => { if (vivo) setFlags(data); })
      .catch(() => undefined)
      .finally(() => { if (vivo) setResolvido(true); });
    return () => { vivo = false; };
  }, [isSuperAdmin]);

  if (loading) return 'loading';
  if (isSuperAdmin && !resolvido) return 'loading';
  return catalogoHabilitado(user, flags) ? 'enabled' : 'disabled';
}
