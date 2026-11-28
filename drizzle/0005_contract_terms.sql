CREATE TYPE "public"."installment_kind" AS ENUM('RESERVATION', 'DOWN_PAYMENT', 'MONTHLY', 'BALANCE');--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "inquiry_id" text;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "reservation_in_down_payment" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "down_payment_months" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "installments" ADD COLUMN "kind" "installment_kind" DEFAULT 'MONTHLY' NOT NULL;--> statement-breakpoint
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;