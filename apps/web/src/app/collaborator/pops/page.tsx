"use client";
import { useCallback, useEffect, useState } from "react";
import { Alert, ListGroup, Spinner } from "react-bootstrap";
import api, { getApiErrorMessage } from "@/lib/api";
type List = {
  id: number;
  nome: string;
  descricao?: string;
  recorrencia: string;
  tarefas: { template: { nome: string } }[];
};
export default function POPsCollaboratorPage() {
  const [lists, setLists] = useState<List[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try {
      setLoading(true);
      setLists((await api.get("/v1/collaborator/pop/listas")).data);
    } catch (e) {
      setError(getApiErrorMessage(e, "Erro ao carregar POPs"));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <main className="container py-4">
      <h1>Meus POPs</h1>
      {error && <Alert variant="danger">{error}</Alert>}
      {loading ? (
        <Spinner animation="border" />
      ) : (
        <ListGroup>
          {lists.map((l) => (
            <ListGroup.Item key={l.id}>
              <strong>{l.nome}</strong> · {l.recorrencia}
              <div>{l.tarefas.map((t) => t.template.nome).join(" › ")}</div>
              {l.descricao && <small>{l.descricao}</small>}
            </ListGroup.Item>
          ))}
        </ListGroup>
      )}
    </main>
  );
}
