ALTER TABLE "projects" ADD COLUMN "slug" text;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_slug_unique" UNIQUE("slug");--> statement-breakpoint
-- The project that already exists is Costa Preciosa.
UPDATE "projects" SET "slug" = 'costa-preciosa' WHERE "slug" IS NULL AND "name" = 'Costa Preciosa';
