ALTER TABLE "users" ADD COLUMN "env_alert_sms" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "env_alert_log" ADD COLUMN "sms_at" timestamp with time zone;