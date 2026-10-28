CREATE TABLE "rating_rules" (
	"version" integer PRIMARY KEY NOT NULL,
	"eco" jsonb NOT NULL,
	"esg" jsonb NOT NULL,
	"pillars" jsonb NOT NULL,
	"note" text,
	"changed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rating_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"taken_on" date NOT NULL,
	"days" integer NOT NULL,
	"source" text DEFAULT 'recorded' NOT NULL,
	"method_version" integer NOT NULL,
	"eco_score" double precision,
	"eco_coverage" double precision NOT NULL,
	"esg_score" double precision,
	"esg_coverage" double precision NOT NULL,
	"e_score" double precision,
	"s_score" double precision,
	"g_score" double precision,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rating_rules" ADD CONSTRAINT "rating_rules_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rating_snapshots" ADD CONSTRAINT "rating_snapshots_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rating_snap_uq" ON "rating_snapshots" USING btree ("org_id","taken_on","days");--> statement-breakpoint
CREATE INDEX "rating_snap_org_idx" ON "rating_snapshots" USING btree ("org_id","taken_on");