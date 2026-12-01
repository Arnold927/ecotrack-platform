ALTER TABLE "users" ADD COLUMN "env_alert_emails" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "env_alert_log" ADD COLUMN "emailed_at" timestamp with time zone;