'use client';

import ProtectedRoute from '@/components/ProtectedRoute';
import Sidebar from '@/components/Sidebar';

export default function ContadorLayout({ children }: { children: React.ReactNode }) {
  return <ProtectedRoute><div className="d-flex min-vh-100"><Sidebar>{children}</Sidebar></div></ProtectedRoute>;
}
