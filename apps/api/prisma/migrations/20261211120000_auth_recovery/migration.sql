ALTER TABLE "usuarios" ADD COLUMN "credential_version" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "email_verified_at" TIMESTAMP(3), ADD COLUMN "email_verification_required" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "credential_tokens" (
  "id" SERIAL NOT NULL PRIMARY KEY, "user_id" INTEGER NOT NULL, "digest" TEXT NOT NULL,
  "purpose" TEXT NOT NULL, "email" TEXT NOT NULL, "credential_version" INTEGER NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL, "consumed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "credential_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "credential_tokens_digest_key" ON "credential_tokens"("digest");
CREATE INDEX "credential_tokens_user_id_purpose_idx" ON "credential_tokens"("user_id", "purpose");
CREATE TABLE "auth_rate_limits" ("key" TEXT NOT NULL PRIMARY KEY, "count" INTEGER NOT NULL DEFAULT 0, "window_start" TIMESTAMP(3) NOT NULL);
