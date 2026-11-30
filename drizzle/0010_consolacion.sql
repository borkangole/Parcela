-- The survey of Lot 3668-A ("San Miguel 3668") was replaced by the Consolacion master plan:
-- the same land, re-planned and renumbered. Keep the project row, give it the new plan's key.
-- The seed then swaps its lots for the new ones.
UPDATE "projects" SET "slug" = 'consolacion', "location" = 'Brgy. Consolacion, San Miguel, Iloilo' WHERE "slug" = 'san-miguel-3668';--> statement-breakpoint
UPDATE "projects" SET "name" = 'Consolacion' WHERE "slug" = 'consolacion' AND "name" = 'San Miguel 3668';
