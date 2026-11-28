CREATE TYPE "public"."inquiry_source" AS ENUM('WALK_IN', 'REFERRAL', 'FACEBOOK', 'PHONE_CALL', 'OTHER');--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "source" "inquiry_source";--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "follow_up_on" date;--> statement-breakpoint
CREATE INDEX "inquiries_follow_up_idx" ON "inquiries" USING btree ("follow_up_on");