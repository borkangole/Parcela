CREATE TABLE "contract_buyers" (
	"contract_id" text NOT NULL,
	"buyer_id" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contract_buyers_contract_id_buyer_id_pk" PRIMARY KEY("contract_id","buyer_id")
);
--> statement-breakpoint
ALTER TABLE "contract_buyers" ADD CONSTRAINT "contract_buyers_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_buyers" ADD CONSTRAINT "contract_buyers_buyer_id_buyers_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."buyers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contract_buyers_buyer_idx" ON "contract_buyers" USING btree ("buyer_id");