-- Datas civis inclusivas. Nenhuma admissão é deduzida de escalas ou batidas antigas.
CREATE TABLE "vinculos_ponto" (
    "restaurante_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "admissao" DATE NOT NULL,
    "encerramento" DATE,
    "versao" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "vinculos_ponto_pkey" PRIMARY KEY ("restaurante_id", "usuario_id"),
    CONSTRAINT "vinculos_ponto_periodo_check" CHECK ("encerramento" IS NULL OR "encerramento" >= "admissao"),
    CONSTRAINT "vinculos_ponto_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "vinculos_ponto_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
