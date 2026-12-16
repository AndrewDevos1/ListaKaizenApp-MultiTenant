-- CreateEnum
CREATE TYPE "SituacaoFolga" AS ENUM ('PENDENTE', 'APROVADA', 'RECUSADA', 'RETIRADA', 'REVISAO', 'EFETIVADA', 'CANCELADA');

-- AlterEnum
ALTER TYPE "TipoNotificacao" ADD VALUE 'FOLGA_COMPENSATORIA';

-- AlterTable
ALTER TABLE "restaurantes" ADD COLUMN     "folga_compensatoria_ativa" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "classificacoes_ausencia" ADD COLUMN     "pedido_folga_id" INTEGER;

-- CreateTable
CREATE TABLE "pedidos_folga" (
    "id" SERIAL NOT NULL,
    "restaurante_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "data" DATE NOT NULL,
    "entrada" VARCHAR(5) NOT NULL,
    "saida" VARCHAR(5) NOT NULL,
    "intervalo_minutos" INTEGER NOT NULL,
    "carga_minutos" INTEGER NOT NULL,
    "assinatura" VARCHAR(64) NOT NULL,
    "situacao" "SituacaoFolga" NOT NULL DEFAULT 'PENDENTE',
    "gestor_id" INTEGER,
    "motivo" TEXT,
    "debito_id" INTEGER,
    "estorno_id" INTEGER,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pedidos_folga_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pedidos_folga_debito_id_key" ON "pedidos_folga"("debito_id");

-- CreateIndex
CREATE UNIQUE INDEX "pedidos_folga_estorno_id_key" ON "pedidos_folga"("estorno_id");

-- CreateIndex
CREATE INDEX "pedidos_folga_restaurante_id_usuario_id_data_idx" ON "pedidos_folga"("restaurante_id", "usuario_id", "data");

-- CreateIndex
CREATE INDEX "pedidos_folga_situacao_data_idx" ON "pedidos_folga"("situacao", "data");

-- CreateIndex
CREATE UNIQUE INDEX "classificacoes_ausencia_pedido_folga_id_key" ON "classificacoes_ausencia"("pedido_folga_id");

-- AddForeignKey
ALTER TABLE "pedidos_folga" ADD CONSTRAINT "pedidos_folga_restaurante_id_fkey" FOREIGN KEY ("restaurante_id") REFERENCES "restaurantes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos_folga" ADD CONSTRAINT "pedidos_folga_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos_folga" ADD CONSTRAINT "pedidos_folga_gestor_id_fkey" FOREIGN KEY ("gestor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos_folga" ADD CONSTRAINT "pedidos_folga_debito_id_fkey" FOREIGN KEY ("debito_id") REFERENCES "lancamentos_banco_horas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos_folga" ADD CONSTRAINT "pedidos_folga_estorno_id_fkey" FOREIGN KEY ("estorno_id") REFERENCES "lancamentos_banco_horas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "classificacoes_ausencia" ADD CONSTRAINT "classificacoes_ausencia_pedido_folga_id_fkey" FOREIGN KEY ("pedido_folga_id") REFERENCES "pedidos_folga"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Só pode haver uma troca ativa por colaborador e data operacional.
CREATE UNIQUE INDEX "pedidos_folga_dia_ativo" ON "pedidos_folga" ("restaurante_id", "usuario_id", "data")
WHERE "situacao" IN ('PENDENTE', 'APROVADA', 'REVISAO', 'EFETIVADA');

ALTER TABLE "pedidos_folga" ADD CONSTRAINT "pedidos_folga_carga_positiva"
CHECK ("carga_minutos" > 0 AND "intervalo_minutos" >= 0);
