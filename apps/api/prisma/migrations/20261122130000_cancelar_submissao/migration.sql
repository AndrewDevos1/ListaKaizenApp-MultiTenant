ALTER TYPE "StatusSubmissao" ADD VALUE 'CANCELADO';
ALTER TABLE "submissoes" ADD COLUMN "cancelada_em" TIMESTAMP(3), ADD COLUMN "cancelada_por_id" INTEGER, ADD COLUMN "motivo_cancelamento" TEXT;
ALTER TABLE "submissoes" ADD CONSTRAINT "submissoes_cancelada_por_id_fkey" FOREIGN KEY ("cancelada_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
