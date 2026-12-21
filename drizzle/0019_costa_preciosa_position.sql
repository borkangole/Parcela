-- Costa Preciosa was turned 1.25° and sat about 13 m too far south on the satellite map. Now
-- facing grid north as its technical description does, and moved to match the client's
-- vicinity map (see MAP_PLACEMENT in src/data/costa-preciosa.ts).
UPDATE "projects" SET "map_lat" = 10.783359, "map_lng" = 122.463433, "map_rotation" = 0 WHERE "slug" = 'costa-preciosa';
