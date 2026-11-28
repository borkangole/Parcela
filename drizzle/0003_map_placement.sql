ALTER TABLE "projects" ADD COLUMN "map_lat" numeric(10, 7);--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "map_lng" numeric(10, 7);--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "map_rotation" numeric(6, 2) DEFAULT '0' NOT NULL;