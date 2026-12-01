ALTER TABLE "FileRequest" ADD COLUMN "allowUploaderInfo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "File" ADD COLUMN "uploaderName" text;--> statement-breakpoint
ALTER TABLE "File" ADD COLUMN "uploaderNote" text;--> statement-breakpoint
INSERT INTO "FileRequest" ("id", "createdAt", "updatedAt", "name", "route", "enabled", "folderId", "userId")
SELECT 'fr_' || "id", NOW(), NOW(), "name", '/request', true, "id", "userId"
FROM "Folder"
WHERE "allowUploads" = true
ON CONFLICT DO NOTHING;--> statement-breakpoint
ALTER TABLE "Folder" DROP COLUMN "allowUploads";
