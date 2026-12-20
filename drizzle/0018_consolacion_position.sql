-- Consolacion sat about 27 m too far east-southeast on the satellite map. Moved to match the
-- client's vicinity map, by the roads (see MAP_PLACEMENT in src/data/consolacion.ts). Done here
-- and not only in the seed, so the live map is corrected by the next deploy.
UPDATE "projects" SET "map_lat" = 10.804424, "map_lng" = 122.473905, "map_rotation" = 0 WHERE "slug" = 'consolacion';
