'use client';
import SessionSettings from '@/components/SessionSettings';
import { useAuth } from '@/contexts/AuthContext';
export default function ConfiguracoesContador() {
  const { user } = useAuth();
  return user?.role === 'CONTADOR' ? <SessionSettings /> : null;
}
