CREATE TABLE "auth_email_outbox" (
  "id" SERIAL PRIMARY KEY,
  "token_id" INTEGER NOT NULL UNIQUE REFERENCES "credential_tokens"("id") ON DELETE CASCADE,
  "user_id" INTEGER NOT NULL REFERENCES "usuarios"("id") ON DELETE CASCADE,
  "ciphertext" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "path" TEXT NOT NULL,
  "origin" TEXT NOT NULL,
  "delivered_at" TIMESTAMP(3),
  "next_attempt_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "auth_email_outbox_pending_idx" ON "auth_email_outbox"("id") WHERE "delivered_at" IS NULL;
CREATE INDEX "auth_email_outbox_user_idx" ON "auth_email_outbox"("user_id", "id");
