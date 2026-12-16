import SessionMonitor from '@/components/SessionMonitor';
import 'bootstrap/dist/css/bootstrap.min.css';
import './globals.css';
import type { Metadata } from 'next';
import { AuthProvider } from '@/contexts/AuthContext';
import { ToastProvider } from '@/contexts/ToastContext';
import ToastContainer from '@/components/ToastContainer';
import SwRegister from '@/components/SwRegister';

export const metadata: Metadata = {
  title: 'Gestão Kaizen | Organização para restaurantes',
  description: 'Listas de compras, solicitações e rotinas da equipe em um só lugar. Organize o dia a dia do seu restaurante com a Gestão Kaizen.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <ToastProvider>
          <AuthProvider><SessionMonitor />{children}</AuthProvider>
          <ToastContainer />
          <SwRegister />
        </ToastProvider>
      </body>
    </html>
  );
}
