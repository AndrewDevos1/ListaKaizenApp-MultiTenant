'use client';

import { Button, Spinner } from 'react-bootstrap';
import { FaBell, FaBellSlash } from 'react-icons/fa';
import { useAuth } from '@/contexts/AuthContext';
import { usePushNotifications } from '@/hooks/usePushNotifications';

export default function PushNotificationButton() {
  const { user } = useAuth();
  const { state, subscriptionId, error, subscribe, unsubscribe, sendTest } = usePushNotifications();
  if (state === 'unsupported') return null;

  const subscribed = state === 'subscribed';
  const denied = state === 'denied';
  const loading = state === 'loading';
  const title = subscribed ? 'Desativar notificações push'
    : denied ? 'Notificações bloqueadas pelo navegador' : 'Ativar notificações push';
  const label = subscribed ? 'Notificações ativas' : denied ? 'Bloqueado' : 'Ativar notificações';
  const Icon = denied ? FaBellSlash : FaBell;

  return (
    <div>
      <Button
        variant="outline-secondary"
        size="sm"
        disabled={loading || denied}
        onClick={() => { void (subscribed ? unsubscribe() : subscribe()); }}
        title={title}
        aria-label={loading ? 'Atualizando notificações' : title}
      >
        {loading ? <Spinner animation="border" size="sm" /> : <>
          <Icon className="me-1 d-none d-sm-inline" />
          <span className="d-none d-sm-inline">{label}</span>
          <span className="d-sm-none"><Icon /></span>
        </>}
      </Button>
      {subscribed && subscriptionId && <Button variant="link" size="sm" onClick={() => { void sendTest(); }}>Testar notificação</Button>}
      {user?.role === 'SUPER_ADMIN' && subscribed && subscriptionId && <small className="d-block">ID do aparelho do operador: {subscriptionId}. Use somente em outra sessão de suporte autorizada.</small>}
      {error && <small className="d-block text-danger" role="status">{error}</small>}
    </div>
  );
}
