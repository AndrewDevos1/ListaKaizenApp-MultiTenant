'use client';

import Sidebar from '@/components/Sidebar';
import ProtectedRoute from '@/components/ProtectedRoute';
import IntervaloLembreteBanner from '@/components/IntervaloLembreteBanner';
import { IntervaloLembreteProvider } from '@/contexts/IntervaloLembreteContext';

export default function CollaboratorLayout({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedRoute>
      <IntervaloLembreteProvider>
        <Sidebar><IntervaloLembreteBanner />{children}</Sidebar>
      </IntervaloLembreteProvider>
    </ProtectedRoute>
  );
}
