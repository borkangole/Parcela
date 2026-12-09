CREATE TYPE "public"."agent_role" AS ENUM('SELLING', 'LEAD');--> statement-breakpoint
CREATE TYPE "public"."commission_role" AS ENUM('SELLING', 'LEAD');--> statement-breakpoint
CREATE TABLE "agent_projects" (
	"agent_id" text NOT NULL,
	"project_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_projects_agent_id_project_id_pk" PRIMARY KEY("agent_id","project_id")
);
--> statement-breakpoint
DROP INDEX "commissions_contract_unique";--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "role" "agent_role" DEFAULT 'SELLING' NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "lead_agent_id" text;--> statement-breakpoint
ALTER TABLE "commission_rules" ADD COLUMN "lead_rate" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "role" "commission_role" DEFAULT 'SELLING' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_projects" ADD CONSTRAINT "agent_projects_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_projects" ADD CONSTRAINT "agent_projects_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_projects_project_idx" ON "agent_projects" USING btree ("project_id");--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_lead_agent_id_agents_id_fk" FOREIGN KEY ("lead_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "commissions_contract_role_unique" ON "commissions" USING btree ("contract_id","role");--> statement-breakpoint
-- Existing agents keep working everywhere: assign each one to every subdivision.
INSERT INTO "agent_projects" ("agent_id", "project_id") SELECT a."id", p."id" FROM "agents" a CROSS JOIN "projects" p ON CONFLICT DO NOTHING;--> statement-breakpoint
-- The lead agent's override starts at 3%, as agreed with AAAC.
UPDATE "commission_rules" SET "lead_rate" = '3.00' WHERE "is_default" = true AND "lead_rate" IS NULL;
