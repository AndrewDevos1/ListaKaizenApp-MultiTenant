import { FormEvent, useState } from 'react';
import { Button, Col, Form, Row } from 'react-bootstrap';
import api, { getApiErrorMessage } from '@/lib/api';
import type { VinculoPonto } from '@/lib/espelho-rh';

type Props = {
  usuarioId: number;
  vinculo: VinculoPonto | null;
  aoSalvar: () => void;
};

export default function VinculoPontoForm({ usuarioId, vinculo, aoSalvar }: Props) {
  const [admissao, setAdmissao] = useState(vinculo?.admissao ?? '');
  const [encerramento, setEncerramento] = useState(vinculo?.encerramento ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const invertido = !!encerramento && encerramento < admissao;
  const alterado = admissao !== vinculo?.admissao || encerramento !== (vinculo?.encerramento ?? '');

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    if (!admissao || invertido || !alterado || salvando) return;
    setSalvando(true);
    setErro('');
    try {
      await api.put('/v1/admin/espelho-ponto/vinculo/' + usuarioId, {
        admissao, encerramento: encerramento || null, versao: vinculo?.versao ?? 0,
      });
      aoSalvar();
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não foi possível salvar o vínculo.'));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Form onSubmit={salvar} className="mt-3 border rounded p-3" aria-label="Vínculo do colaborador">
      <strong>Vigência do vínculo</strong>
      <p className="small mb-2">
        A contagem começa na admissão e inclui o último dia. Se o vínculo continua, deixe o fim em branco.
        As batidas e o acesso ficam preservados.
      </p>
      <Row className="g-2 align-items-end">
        <Col md={4}>
          <Form.Group controlId="vinculo-admissao">
            <Form.Label>Admissão</Form.Label>
            <Form.Control type="date" required value={admissao} disabled={salvando}
              onChange={e => setAdmissao(e.target.value)} />
          </Form.Group>
        </Col>
        <Col md={4}>
          <Form.Group controlId="vinculo-encerramento">
            <Form.Label>Último dia (opcional)</Form.Label>
            <Form.Control type="date" min={admissao} value={encerramento} disabled={salvando}
              isInvalid={invertido} onChange={e => setEncerramento(e.target.value)} />
          </Form.Group>
        </Col>
        <Col md="auto">
          <Button type="submit" disabled={salvando || !admissao || invertido || !alterado}>
            {salvando ? 'Salvando…' : 'Salvar vínculo'}
          </Button>
        </Col>
      </Row>
      {invertido && <div role="alert" className="text-danger mt-2">O último dia deve ser igual ou posterior à admissão.</div>}
      {erro && <div role="alert" className="text-danger mt-2">{erro}</div>}
    </Form>
  );
}
