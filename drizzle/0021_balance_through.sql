CREATE TYPE "public"."balance_through" AS ENUM('PAG_IBIG', 'BANK', 'IN_HOUSE');--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "balance_through" "balance_through";--> statement-breakpoint
-- The 2nd meeting with AAAC (Dec 2026) changed the standard terms: a ₱10,000 reservation held
-- 30 days, 30% down over 24 months, a 1.5% late penalty, the balance through Pag-IBIG. Terms an
-- admin saved before then follow the new ones; anything else they saved stays as it was.
UPDATE "projects" SET "contract_defaults" = "contract_defaults" || '{"reservationFee": 10000, "reservationDays": 30, "downPaymentPercent": 30, "downPaymentMonths": 24, "penaltyRate": 1.5, "balanceThrough": "PAG_IBIG"}'::jsonb WHERE "contract_defaults" IS NOT NULL;
