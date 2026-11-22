'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';

export default function EntregaEpiNotificationRedirect() {
  const params = useParams<{ id: string }>();
  const router = useRouter();

  useEffect(() => {
    if (/^\d+$/.test(params.id)) router.replace(`/collaborator/entregas-epi?entrega=${params.id}`);
    else router.replace('/collaborator/entregas-epi');
  }, [params.id, router]);

  return <main className="p-3">Abrindo entrega…</main>;
}
