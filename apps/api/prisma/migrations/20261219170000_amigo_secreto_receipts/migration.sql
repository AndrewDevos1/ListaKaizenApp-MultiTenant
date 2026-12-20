ALTER TABLE "amigo_secreto_envio_item"
  ADD COLUMN "message_id" TEXT,
  ADD COLUMN "recipient_jid" TEXT,
  ADD COLUMN "delivery_status" TEXT NOT NULL DEFAULT 'NOT_ACCEPTED';
-- Existing REAL SENT rows have no provider key: accepted by prior code, never verified delivered.
UPDATE "amigo_secreto_envio_item" AS i SET "delivery_status" = 'ACCEPTED_UNVERIFIED'
FROM "amigo_secreto_envio" AS e WHERE e.id = i.envio_id AND e.mode = 'REAL' AND i.status = 'SENT';
ALTER TABLE "amigo_secreto_envio_item" ADD CONSTRAINT "amigo_secreto_envio_item_delivery_status_check"
  CHECK ("delivery_status" IN ('NOT_ACCEPTED', 'ACCEPTED_UNVERIFIED', 'DELIVERED', 'READ'));
CREATE UNIQUE INDEX "amigo_secreto_envio_item_receipt_idx" ON "amigo_secreto_envio_item"("restaurante_id", "recipient_jid", "message_id");
