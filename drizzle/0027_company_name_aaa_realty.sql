-- The company is now AAA Realty (it was AAAC Corporation). The app's words change in the code;
-- this renames it in the one place it was saved as data: the note on lots put on hold in bulk.
UPDATE "lots" SET "notes" = 'Not for sale: not on AAA Realty''s list of available lots', "updated_at" = now()
WHERE "notes" = 'Not for sale: not on AAAC''s list of available lots';
