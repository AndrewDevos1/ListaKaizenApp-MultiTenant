'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Navbar as BSNavbar, Nav, Container, Button } from 'react-bootstrap';
import { useAuth } from '@/contexts/AuthContext';

export default function AppNavbar() {
  const { user, logout, isAdmin, endImpersonation } = useAuth();
  const [endingImpersonation, setEndingImpersonation] = useState(false);
  const pathname = usePathname();

  if (!user) return null;

  return (
    <BSNavbar bg="dark" variant="dark" expand="lg" sticky="top">
      <Container fluid>
        <BSNavbar.Brand as={Link} href="/">
          <img src="/brand/k-azul.svg" alt="" width="32" height="29" style={{ marginRight: 8 }} />Gestão Kaizen
        </BSNavbar.Brand>
        <BSNavbar.Toggle aria-controls="main-nav" />
        <BSNavbar.Collapse id="main-nav">
          <Nav className="me-auto">
            {isAdmin ? (
              <>
                <Nav.Link as={Link} href="/admin/listas" active={pathname === '/admin/listas'}>
                  Listas
                </Nav.Link>
                <Nav.Link as={Link} href="/admin/areas" active={pathname === '/admin/areas'}>
                  Áreas
                </Nav.Link>
              </>
            ) : (
              <>

                <Nav.Link as={Link} href="/collaborator/listas" active={pathname === '/collaborator/listas'}>
                  Minhas Listas
                </Nav.Link>
              </>
            )}
          </Nav>
          <Nav>
            {user.impersonating && <Nav.Item className="d-flex align-items-center text-warning me-3" role="status">Personificação ativa <Button size="sm" variant="warning" className="ms-2" disabled={endingImpersonation} onClick={() => { setEndingImpersonation(true); void endImpersonation().catch(() => setEndingImpersonation(false)); }}>Retornar</Button></Nav.Item>}
            <Nav.Item className="d-flex align-items-center text-light me-3">
              {user.nome}
            </Nav.Item>
            <Button variant="outline-light" size="sm" onClick={logout}>
              Sair
            </Button>
          </Nav>
        </BSNavbar.Collapse>
      </Container>
    </BSNavbar>
  );
}
