CREATE TYPE "public"."notice_delivery" AS ENUM('HAND', 'REGISTERED_MAIL', 'COURIER', 'MESSAGE');--> statement-breakpoint
CREATE TYPE "public"."notice_reason" AS ENUM('RESERVATION_LAPSED', 'PAYMENTS_MISSED');--> statement-breakpoint
CREATE TABLE "forfeiture_notices" (
	"id" text PRIMARY KEY NOT NULL,
	"contract_id" text NOT NULL,
	"number" integer NOT NULL,
	"reason" "notice_reason" NOT NULL,
	"since" date NOT NULL,
	"amount_due" numeric(14, 2) NOT NULL,
	"missed_payments" integer,
	"issued_on" date NOT NULL,
	"next_on" date NOT NULL,
	"delivery" "notice_delivery" NOT NULL,
	"issued_by_id" text NOT NULL,
	"withdrawn_at" timestamp with time zone,
	"withdrawn_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "forfeited" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "forfeiture_notices" ADD CONSTRAINT "forfeiture_notices_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "forfeiture_notices_contract_idx" ON "forfeiture_notices" USING btree ("contract_id");--> statement-breakpoint
CREATE UNIQUE INDEX "forfeiture_notices_once" ON "forfeiture_notices" USING btree ("contract_id","since","number") WHERE withdrawn_at is null;