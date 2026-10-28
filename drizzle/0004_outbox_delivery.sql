ALTER TABLE "message_outbox" ADD COLUMN "cost" text;--> statement-breakpoint
ALTER TABLE "message_outbox" ADD COLUMN "provider_status" text;--> statement-breakpoint
ALTER TABLE "message_outbox" ADD COLUMN "delivered_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "outbox_provider_idx" ON "message_outbox" USING btree ("provider_id");