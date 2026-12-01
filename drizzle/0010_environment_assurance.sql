ALTER TYPE "public"."org_type" ADD VALUE 'verifier';--> statement-breakpoint
ALTER TYPE "public"."user_role" ADD VALUE 'verifier';--> statement-breakpoint
CREATE TABLE "ems_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"finding_id" uuid,
	"source" text DEFAULT 'finding' NOT NULL,
	"description" text NOT NULL,
	"root_cause" text,
	"owner" text,
	"due_on" date NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"done_on" date,
	"effectiveness" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ems_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"title" text NOT NULL,
	"kind" text NOT NULL,
	"version" text DEFAULT '1.0' NOT NULL,
	"owner" text,
	"approved_on" date,
	"review_due_on" date,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ems_obligations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"authority" text,
	"reference" text,
	"requirement" text,
	"applies_to" text,
	"owner" text,
	"issued_on" date,
	"expires_on" date,
	"review_every_months" integer,
	"last_reviewed_on" date,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ems_readiness" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"held_on" date NOT NULL,
	"next_due_on" date,
	"participants" text,
	"headcount" integer,
	"trainer" text,
	"outcome" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ems_risks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"likelihood" integer NOT NULL,
	"impact" integer NOT NULL,
	"action" text,
	"owner" text,
	"status" text DEFAULT 'open' NOT NULL,
	"review_on" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "env_alert_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"alert_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "org_branding" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"logo" "bytea",
	"mime" text,
	"footer_text" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_signoffs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"report_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"decision" text NOT NULL,
	"user_id" uuid,
	"signer_name" text NOT NULL,
	"signer_org" text,
	"note" text,
	"hash_at_sign" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "waste_handovers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"handed_on" date NOT NULL,
	"metric" text NOT NULL,
	"declared_kg" double precision NOT NULL,
	"receiver_org_id" uuid,
	"receiver_name" text NOT NULL,
	"reference" text,
	"status" text DEFAULT 'declared' NOT NULL,
	"confirmed_kg" double precision,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone,
	"manifest_id" uuid,
	"batch_id" uuid,
	"note" text,
	"entered_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bio_habitats" ADD COLUMN "lat" double precision;--> statement-breakpoint
ALTER TABLE "bio_habitats" ADD COLUMN "lon" double precision;--> statement-breakpoint
ALTER TABLE "consultant_links" ADD COLUMN "access" text DEFAULT 'write' NOT NULL;--> statement-breakpoint
ALTER TABLE "env_entries" ADD COLUMN "quality" text DEFAULT 'measured' NOT NULL;--> statement-breakpoint
ALTER TABLE "env_entries" ADD COLUMN "flag" text;--> statement-breakpoint
ALTER TABLE "env_entries" ADD COLUMN "handover_id" uuid;--> statement-breakpoint
ALTER TABLE "share_codes" ADD COLUMN "access" text DEFAULT 'write' NOT NULL;--> statement-breakpoint
ALTER TABLE "ems_actions" ADD CONSTRAINT "ems_actions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_actions" ADD CONSTRAINT "ems_actions_finding_id_ems_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."ems_findings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_actions" ADD CONSTRAINT "ems_actions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_documents" ADD CONSTRAINT "ems_documents_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_documents" ADD CONSTRAINT "ems_documents_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_obligations" ADD CONSTRAINT "ems_obligations_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_obligations" ADD CONSTRAINT "ems_obligations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_readiness" ADD CONSTRAINT "ems_readiness_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_readiness" ADD CONSTRAINT "ems_readiness_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_risks" ADD CONSTRAINT "ems_risks_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_risks" ADD CONSTRAINT "ems_risks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "env_alert_log" ADD CONSTRAINT "env_alert_log_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_branding" ADD CONSTRAINT "org_branding_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_branding" ADD CONSTRAINT "org_branding_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_signoffs" ADD CONSTRAINT "report_signoffs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_signoffs" ADD CONSTRAINT "report_signoffs_report_id_saved_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."saved_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_signoffs" ADD CONSTRAINT "report_signoffs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_handovers" ADD CONSTRAINT "waste_handovers_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_handovers" ADD CONSTRAINT "waste_handovers_site_id_env_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."env_sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_handovers" ADD CONSTRAINT "waste_handovers_receiver_org_id_organizations_id_fk" FOREIGN KEY ("receiver_org_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_handovers" ADD CONSTRAINT "waste_handovers_confirmed_by_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_handovers" ADD CONSTRAINT "waste_handovers_manifest_id_manifests_id_fk" FOREIGN KEY ("manifest_id") REFERENCES "public"."manifests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_handovers" ADD CONSTRAINT "waste_handovers_batch_id_processing_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."processing_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_handovers" ADD CONSTRAINT "waste_handovers_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ems_action_org_idx" ON "ems_actions" USING btree ("org_id","status");--> statement-breakpoint
CREATE INDEX "ems_action_finding_idx" ON "ems_actions" USING btree ("finding_id");--> statement-breakpoint
CREATE INDEX "ems_document_org_idx" ON "ems_documents" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "ems_obligation_org_idx" ON "ems_obligations" USING btree ("org_id","expires_on");--> statement-breakpoint
CREATE INDEX "ems_readiness_org_idx" ON "ems_readiness" USING btree ("org_id","held_on");--> statement-breakpoint
CREATE INDEX "ems_risk_org_idx" ON "ems_risks" USING btree ("org_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "env_alert_uq" ON "env_alert_log" USING btree ("org_id","alert_key");--> statement-breakpoint
CREATE INDEX "report_signoff_report_idx" ON "report_signoffs" USING btree ("report_id","created_at");--> statement-breakpoint
CREATE INDEX "report_signoff_org_idx" ON "report_signoffs" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "waste_handover_org_idx" ON "waste_handovers" USING btree ("org_id","handed_on");--> statement-breakpoint
CREATE INDEX "waste_handover_receiver_idx" ON "waste_handovers" USING btree ("receiver_org_id","status");--> statement-breakpoint
ALTER TABLE "env_entries" ADD CONSTRAINT "env_entries_handover_id_waste_handovers_id_fk" FOREIGN KEY ("handover_id") REFERENCES "public"."waste_handovers"("id") ON DELETE cascade ON UPDATE no action;