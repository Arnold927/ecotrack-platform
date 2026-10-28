CREATE TABLE "epr_policy" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"singleton" boolean DEFAULT true NOT NULL,
	"basis" text DEFAULT 'shortfall' NOT NULL,
	"credits_offset" boolean DEFAULT true NOT NULL,
	"exempt_below_tonnes" double precision DEFAULT 0 NOT NULL,
	"minimum_fee_kes" numeric(14, 2) DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
ALTER TABLE "epr_policy" ADD CONSTRAINT "epr_policy_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "epr_policy_singleton_uq" ON "epr_policy" USING btree ("singleton");