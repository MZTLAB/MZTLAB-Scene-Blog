BEGIN;
ALTER TABLE media ADD COLUMN svg_display_digest TEXT;
INSERT INTO schema_meta(key, value) VALUES ('raster_url_key', lower(hex(randomblob(32))));
PRAGMA user_version = 4;
COMMIT;
