ALTER TYPE "public"."org_type" ADD VALUE 'business';--> statement-breakpoint
ALTER TYPE "public"."org_type" ADD VALUE 'consultant';--> statement-breakpoint
ALTER TYPE "public"."user_role" ADD VALUE 'env_manager';--> statement-breakpoint
ALTER TYPE "public"."user_role" ADD VALUE 'consultant';--> statement-breakpoint
CREATE TABLE "bio_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"habitat_id" uuid,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"done_on" date NOT NULL,
	"quantity" double precision DEFAULT 0 NOT NULL,
	"unit" text DEFAULT 'trees' NOT NULL,
	"planned_quantity" double precision,
	"cost_kes" numeric(14, 2),
	"note" text,
	"entered_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bio_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"activity_id" uuid NOT NULL,
	"checked_on" date NOT NULL,
	"alive" integer NOT NULL,
	"note" text,
	"entered_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bio_habitats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"area_ha" double precision,
	"condition" text DEFAULT 'fair' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bio_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"habitat_id" uuid,
	"observed_on" date NOT NULL,
	"taxon" text NOT NULL,
	"common_name" text NOT NULL,
	"scientific_name" text,
	"count" integer DEFAULT 1 NOT NULL,
	"iucn" text DEFAULT 'unknown' NOT NULL,
	"method" text DEFAULT 'walk' NOT NULL,
	"observer" text,
	"lat" double precision,
	"lon" double precision,
	"note" text,
	"entered_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consultant_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"consultant_org_id" uuid NOT NULL,
	"client_org_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"via" text DEFAULT 'code' NOT NULL,
	"created_by" uuid,
	"ended_at" timestamp with time zone,
	"ended_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ems_aspects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"activity" text NOT NULL,
	"aspect" text NOT NULL,
	"impact" text NOT NULL,
	"severity" integer NOT NULL,
	"likelihood" integer NOT NULL,
	"controls" text,
	"owner" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ems_audits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"held_on" date NOT NULL,
	"auditor" text,
	"scope" text,
	"summary" text,
	"status" text DEFAULT 'planned' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ems_findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"audit_id" uuid NOT NULL,
	"clause" text,
	"kind" text NOT NULL,
	"description" text NOT NULL,
	"owner" text,
	"due_on" date,
	"status" text DEFAULT 'open' NOT NULL,
	"closed_on" date,
	"close_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ems_objectives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"title" text NOT NULL,
	"aspect_id" uuid,
	"target_id" uuid,
	"owner" text,
	"due_on" date,
	"status" text DEFAULT 'planned' NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "env_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"meter_id" uuid,
	"metric" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"quantity" double precision NOT NULL,
	"reading" double precision,
	"cost_kes" numeric(14, 2),
	"source" text DEFAULT 'manual' NOT NULL,
	"note" text,
	"entered_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "env_meters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"metric" text NOT NULL,
	"mode" text DEFAULT 'period' NOT NULL,
	"api_key_hash" text,
	"last_reading" double precision,
	"last_reading_on" date,
	"last_seen_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "env_sites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'other' NOT NULL,
	"address" text,
	"lat" double precision,
	"lon" double precision,
	"headcount" integer,
	"floor_area_m2" double precision,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "env_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"site_id" uuid,
	"title" text NOT NULL,
	"metric" text NOT NULL,
	"good" text NOT NULL,
	"change_pct" double precision NOT NULL,
	"baseline_from" date NOT NULL,
	"baseline_to" date NOT NULL,
	"baseline" double precision NOT NULL,
	"due_on" date NOT NULL,
	"owner" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"entity" text NOT NULL,
	"entity_id" uuid,
	"filename" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"sha256" text NOT NULL,
	"note" text,
	"content" "bytea" NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "footprint_factors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"metric" text NOT NULL,
	"kg_co2e_per_unit" double precision NOT NULL,
	"source" text,
	"set_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"frequency" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_period_end" date,
	"last_run_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "share_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bio_activities" ADD CONSTRAINT "bio_activities_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bio_activities" ADD CONSTRAINT "bio_activities_site_id_env_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."env_sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bio_activities" ADD CONSTRAINT "bio_activities_habitat_id_bio_habitats_id_fk" FOREIGN KEY ("habitat_id") REFERENCES "public"."bio_habitats"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bio_activities" ADD CONSTRAINT "bio_activities_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bio_checks" ADD CONSTRAINT "bio_checks_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bio_checks" ADD CONSTRAINT "bio_checks_activity_id_bio_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."bio_activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bio_checks" ADD CONSTRAINT "bio_checks_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bio_habitats" ADD CONSTRAINT "bio_habitats_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bio_habitats" ADD CONSTRAINT "bio_habitats_site_id_env_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."env_sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bio_observations" ADD CONSTRAINT "bio_observations_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bio_observations" ADD CONSTRAINT "bio_observations_site_id_env_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."env_sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bio_observations" ADD CONSTRAINT "bio_observations_habitat_id_bio_habitats_id_fk" FOREIGN KEY ("habitat_id") REFERENCES "public"."bio_habitats"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bio_observations" ADD CONSTRAINT "bio_observations_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultant_links" ADD CONSTRAINT "consultant_links_consultant_org_id_organizations_id_fk" FOREIGN KEY ("consultant_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultant_links" ADD CONSTRAINT "consultant_links_client_org_id_organizations_id_fk" FOREIGN KEY ("client_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultant_links" ADD CONSTRAINT "consultant_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultant_links" ADD CONSTRAINT "consultant_links_ended_by_users_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_aspects" ADD CONSTRAINT "ems_aspects_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_aspects" ADD CONSTRAINT "ems_aspects_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_audits" ADD CONSTRAINT "ems_audits_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_audits" ADD CONSTRAINT "ems_audits_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_findings" ADD CONSTRAINT "ems_findings_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_findings" ADD CONSTRAINT "ems_findings_audit_id_ems_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."ems_audits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_objectives" ADD CONSTRAINT "ems_objectives_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_objectives" ADD CONSTRAINT "ems_objectives_aspect_id_ems_aspects_id_fk" FOREIGN KEY ("aspect_id") REFERENCES "public"."ems_aspects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_objectives" ADD CONSTRAINT "ems_objectives_target_id_env_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."env_targets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ems_objectives" ADD CONSTRAINT "ems_objectives_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "env_entries" ADD CONSTRAINT "env_entries_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "env_entries" ADD CONSTRAINT "env_entries_site_id_env_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."env_sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "env_entries" ADD CONSTRAINT "env_entries_meter_id_env_meters_id_fk" FOREIGN KEY ("meter_id") REFERENCES "public"."env_meters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "env_entries" ADD CONSTRAINT "env_entries_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "env_meters" ADD CONSTRAINT "env_meters_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "env_meters" ADD CONSTRAINT "env_meters_site_id_env_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."env_sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "env_sites" ADD CONSTRAINT "env_sites_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "env_targets" ADD CONSTRAINT "env_targets_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "env_targets" ADD CONSTRAINT "env_targets_site_id_env_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."env_sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "env_targets" ADD CONSTRAINT "env_targets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_files" ADD CONSTRAINT "evidence_files_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_files" ADD CONSTRAINT "evidence_files_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "footprint_factors" ADD CONSTRAINT "footprint_factors_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "footprint_factors" ADD CONSTRAINT "footprint_factors_set_by_users_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_schedules" ADD CONSTRAINT "report_schedules_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_schedules" ADD CONSTRAINT "report_schedules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_codes" ADD CONSTRAINT "share_codes_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_codes" ADD CONSTRAINT "share_codes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bio_act_org_idx" ON "bio_activities" USING btree ("org_id","done_on");--> statement-breakpoint
CREATE INDEX "bio_check_act_idx" ON "bio_checks" USING btree ("activity_id","checked_on");--> statement-breakpoint
CREATE INDEX "bio_habitat_org_idx" ON "bio_habitats" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "bio_obs_org_idx" ON "bio_observations" USING btree ("org_id","observed_on");--> statement-breakpoint
CREATE INDEX "consultant_link_consultant_idx" ON "consultant_links" USING btree ("consultant_org_id","status");--> statement-breakpoint
CREATE INDEX "consultant_link_client_idx" ON "consultant_links" USING btree ("client_org_id","status");--> statement-breakpoint
CREATE INDEX "ems_aspect_org_idx" ON "ems_aspects" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "ems_audit_org_idx" ON "ems_audits" USING btree ("org_id","held_on");--> statement-breakpoint
CREATE INDEX "ems_finding_org_idx" ON "ems_findings" USING btree ("org_id","status");--> statement-breakpoint
CREATE INDEX "ems_finding_audit_idx" ON "ems_findings" USING btree ("audit_id");--> statement-breakpoint
CREATE INDEX "ems_objective_org_idx" ON "ems_objectives" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "env_entry_org_idx" ON "env_entries" USING btree ("org_id","period_start");--> statement-breakpoint
CREATE INDEX "env_entry_meter_idx" ON "env_entries" USING btree ("meter_id","period_end");--> statement-breakpoint
CREATE INDEX "env_entry_site_metric_idx" ON "env_entries" USING btree ("site_id","metric");--> statement-breakpoint
CREATE UNIQUE INDEX "env_meter_code_uq" ON "env_meters" USING btree ("org_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "env_meter_key_uq" ON "env_meters" USING btree ("api_key_hash");--> statement-breakpoint
CREATE INDEX "env_meter_site_idx" ON "env_meters" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "env_site_org_idx" ON "env_sites" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "env_target_org_idx" ON "env_targets" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "evidence_org_idx" ON "evidence_files" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "evidence_entity_idx" ON "evidence_files" USING btree ("entity","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "footprint_factor_uq" ON "footprint_factors" USING btree ("org_id","metric");--> statement-breakpoint
CREATE UNIQUE INDEX "report_schedule_uq" ON "report_schedules" USING btree ("org_id","kind","frequency");--> statement-breakpoint
CREATE UNIQUE INDEX "share_code_hash_uq" ON "share_codes" USING btree ("code_hash");