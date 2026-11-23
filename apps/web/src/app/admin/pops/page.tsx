"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Alert, Button, Form, ListGroup, Spinner } from "react-bootstrap";
import api, { getApiErrorMessage } from "@/lib/api";

type Template = { id: number; nome: string };
type Category = { id: number; nome: string };
type User = { id: number; nome: string; role: string };
type Execution = { id: number; status: string; arquivada: boolean; _count: { itens: number; revisoes: number } };

type List = {
  id: number;
  nome: string;
  descricao?: string;
  recorrencia: string;
  publico: boolean;
  categoria?: Category;
  tarefas: { templateId: number; template: Template }[];
  colaboradores: { usuarioId: number; usuario: { nome: string } }[];
};

export default function POPsAdminPage() {
  const [lists, setLists] = useState<List[]>([]);
  const [deleted, setDeleted] = useState<List[]>([]);
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [ids, setIds] = useState<number[]>([]);
  const [category, setCategory] = useState("");
  const [assignee, setAssignee] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [editing, setEditing] = useState<number>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [l, d, e, t, c, u] = await Promise.all([
        api.get("/v1/admin/pop/listas"),
        api.get("/v1/admin/pop/listas/excluidas"),
        api.get("/v1/admin/pop/execucoes-listas"),
        api.get("/v1/admin/pop/templates"),
        api.get("/v1/admin/pop/categorias"),
        api.get("/v1/admin/usuarios"),
      ]);
      setLists(l.data);
      setDeleted(d.data);
      setExecutions(e.data);
      setTemplates(t.data);
      setCategories(c.data);
      setUsers(u.data.filter((x: User) => x.role === "COLLABORATOR"));
    } catch (e) {
      setError(getApiErrorMessage(e, "Erro ao carregar POPs"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (work: () => Promise<unknown>) => {
    try {
      setError("");
      await work();
      await load();
    } catch (e) {
      setError(getApiErrorMessage(e, "Erro ao salvar POP"));
    }
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    await run(() =>
      api.post("/v1/admin/pop/listas", {
        nome: name,
        descricao: description || undefined,
        templateIds: ids,
        categoriaId: category ? Number(category) : undefined,
        colaboradorIds: assignee ? [Number(assignee)] : [],
      }),
    );
    setName("");
    setDescription("");
    setIds([]);
    setCategory("");
    setAssignee("");
  };

  const update = async (e: FormEvent, list: List) => {
    e.preventDefault();
    await run(() =>
      api.put(`/v1/admin/pop/listas/${list.id}`, {
        nome: name,
        descricao: description.trim() || null,
        categoriaId: category ? Number(category) : null,
        publico: list.publico,
      }),
    );
    setEditing(undefined);
  };

  const beginEdit = (list: List) => {
    setEditing(list.id);
    setName(list.nome);
    setDescription(list.descricao || "");
    setCategory(String(list.categoria?.id || ""));
  };

  return (
    <main className="container py-4">
      <h1>Listas POP</h1>
      {error && <Alert variant="danger">{error}</Alert>}
      <Form onSubmit={create} className="mb-4">
        <Form.Control
          aria-label="Nome da lista POP"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder="Nome"
        />
        <Form.Control
          className="my-2"
          aria-label="Descrição da lista POP"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Descrição"
        />
        <Form.Select
          aria-label="Categoria POP"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">Sem categoria</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </Form.Select>
        <Form.Select
          className="my-2"
          aria-label="Colaborador POP"
          value={assignee}
          onChange={(e) => setAssignee(e.target.value)}
        >
          <option value="">Sem atribuição</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.nome}
            </option>
          ))}
        </Form.Select>
        <Form.Select
          multiple
          aria-label="Templates POP"
          value={ids.map(String)}
          onChange={(e) =>
            setIds(
              [...e.currentTarget.selectedOptions].map((o) => Number(o.value)),
            )
          }
        >
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </Form.Select>
        <Button className="mt-2" type="submit">
          Criar lista
        </Button>
      </Form>
      <Form
        className="mb-3"
        onSubmit={async (e) => {
          e.preventDefault();
          await run(() =>
            api.post("/v1/admin/pop/categorias", { nome: categoryName }),
          );
          setCategoryName("");
        }}
      >
        <Form.Control
          aria-label="Nova categoria POP"
          value={categoryName}
          onChange={(e) => setCategoryName(e.target.value)}
          required
          placeholder="Nova categoria"
        />
        <Button className="mt-2" type="submit">
          Criar categoria
        </Button>
      </Form>
      {loading ? (
        <Spinner animation="border" />
      ) : (
        <ListGroup>
          {lists.map((list) => (
            <ListGroup.Item key={list.id}>
              {editing === list.id ? (
                <Form onSubmit={(e) => update(e, list)}>
                  <Form.Control
                    aria-label="Editar nome POP"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                  <Form.Control
                    className="my-2"
                    aria-label="Editar descrição POP"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                  <Form.Select
                    aria-label="Editar categoria POP"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option value="">Sem categoria</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </Form.Select>
                  <Button className="mt-2" size="sm" type="submit">
                    Salvar
                  </Button>
                  <Button
                    className="mt-2 ms-2"
                    size="sm"
                    variant="secondary"
                    onClick={() => setEditing(undefined)}
                  >
                    Cancelar
                  </Button>
                </Form>
              ) : (
                <>
                  <strong>{list.nome}</strong>
                  {list.categoria?.nome && ` · ${list.categoria.nome}`}
                  <div>
                    {list.tarefas.map((t) => t.template.nome).join(" › ")}
                  </div>
                  {list.descricao && (
                    <small className="d-block">{list.descricao}</small>
                  )}
                  <small>
                    {list.colaboradores.map((c) => c.usuario.nome).join(", ") ||
                      "Sem colaboradores"}
                  </small>
                  <div>
                    <Button
                      size="sm"
                      className="mt-2 me-2"
                      onClick={() => beginEdit(list)}
                    >
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      className="mt-2 me-2"
                      onClick={() =>
                        run(() =>
                          api.put(`/v1/admin/pop/listas/${list.id}`, {
                            publico: !list.publico,
                          }),
                        )
                      }
                    >
                      {list.publico ? "Restringir" : "Publicar"}
                    </Button>
                    <Button
                      size="sm"
                      className="mt-2 me-2"
                      onClick={() =>
                        run(() =>
                          api.put(`/v1/admin/pop/listas/${list.id}/reordenar`, {
                            templateIds: [...list.tarefas]
                              .reverse()
                              .map((t) => t.templateId),
                          }),
                        )
                      }
                    >
                      Inverter ordem
                    </Button>
                    <Button
                      size="sm"
                      className="mt-2 me-2"
                      onClick={() =>
                        assignee &&
                        run(() =>
                          api.post(
                            `/v1/admin/pop/listas/${list.id}/colaboradores`,
                            { usuarioId: Number(assignee) },
                          ),
                        )
                      }
                    >
                      Atribuir selecionado
                    </Button>
                    <Button
                      size="sm"
                      variant="outline-secondary"
                      className="mt-2 me-2"
                      disabled={!list.colaboradores.length}
                      onClick={() =>
                        run(() =>
                          api.delete(
                            `/v1/admin/pop/listas/${list.id}/colaboradores/${list.colaboradores[0].usuarioId}`,
                          ),
                        )
                      }
                    >
                      Remover atribuição
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      className="mt-2"
                      onClick={() =>
                        run(() => api.delete(`/v1/admin/pop/listas/${list.id}`))
                      }
                    >
                      Arquivar
                    </Button>
                  </div>
                </>
              )}
            </ListGroup.Item>
          ))}
        </ListGroup>
      )}
      <section className="mt-4">
        <h2>Execuções POP</h2>
        {executions.map((execution) => (
          <div key={execution.id} className="mb-2">
            #{execution.id} · {execution.status} · {execution._count.itens} itens · {execution._count.revisoes} revisões
            <Button size="sm" className="ms-2" onClick={() => run(() => api.post(`/v1/admin/pop/execucoes-listas/${execution.id}/revisar`, { observacao: "Revisado administrativamente" }))}>Revisar</Button>
            {execution.arquivada || execution.status !== "EM_ANDAMENTO" ? <Button size="sm" className="ms-2" variant="outline-secondary" onClick={() => run(() => api.post(`/v1/admin/pop/execucoes-listas/${execution.id}/${execution.arquivada ? "desarquivar" : "arquivar"}`))}>{execution.arquivada ? "Desarquivar" : "Arquivar"}</Button> : null}
          </div>
        ))}
      </section>
      {deleted.length > 0 && (
        <section className="mt-4">
          <h2>Arquivadas</h2>
          {deleted.map((list) => (
            <Button
              key={list.id}
              className="me-2"
              variant="outline-secondary"
              onClick={() =>
                run(() => api.post(`/v1/admin/pop/listas/${list.id}/restore`))
              }
            >
              Restaurar {list.nome}
            </Button>
          ))}
        </section>
      )}
    </main>
  );
}
