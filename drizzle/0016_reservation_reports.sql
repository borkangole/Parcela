CREATE TYPE "public"."reservation_report_status" AS ENUM('PENDING', 'CONFIRMED', 'REJECTED');--> statement-breakpoint
CREATE TABLE "reservation_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"agent_id" text NOT NULL,
	"lot_id" text NOT NULL,
	"inquiry_id" text,
	"buyer_name" text NOT NULL,
	"buyer_phone" text,
	"receipt_no" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" "payment_method" NOT NULL,
	"reference_no" text,
	"notes" text,
	"reported_by_id" text NOT NULL,
	"counts_on" date NOT NULL,
	"status" "reservation_report_status" DEFAULT 'PENDING' NOT NULL,
	"decided_by_id" text,
	"decided_at" timestamp with time zone,
	"reject_reason" text,
	"contract_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reservation_reports" ADD CONSTRAINT "reservation_reports_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_reports" ADD CONSTRAINT "reservation_reports_lot_id_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_reports" ADD CONSTRAINT "reservation_reports_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_reports" ADD CONSTRAINT "reservation_reports_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reservation_reports_status_idx" ON "reservation_reports" USING btree ("status");--> statement-breakpoint
CREATE INDEX "reservation_reports_agent_idx" ON "reservation_reports" USING btree ("agent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reservation_reports_one_pending_per_lot" ON "reservation_reports" USING btree ("lot_id") WHERE status = 'PENDING';