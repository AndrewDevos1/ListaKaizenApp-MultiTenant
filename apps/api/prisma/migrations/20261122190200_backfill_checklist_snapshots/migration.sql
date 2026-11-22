UPDATE "checklists" AS checklist
SET "nome_snapshot" = lista."nome"
FROM "submissoes" AS submissao
JOIN "listas" AS lista ON lista."id" = submissao."lista_id"
WHERE checklist."submissao_id" = submissao."id"
  AND checklist."nome_snapshot" IS NULL;

UPDATE "checklist_itens" AS checklist_item
SET "nome_snapshot" = COALESCE(checklist_item."nome_snapshot", item."nome"),
    "unidade_snapshot" = COALESCE(checklist_item."unidade_snapshot", item."unidade_medida")
FROM "itens" AS item
WHERE checklist_item."item_id" = item."id"
  AND (checklist_item."nome_snapshot" IS NULL OR checklist_item."unidade_snapshot" IS NULL);
