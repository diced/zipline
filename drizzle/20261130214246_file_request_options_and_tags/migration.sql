ALTER TABLE "FileRequest" ADD COLUMN "allowUploadOptions" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "FileRequest" ADD COLUMN "tagIds" text[] DEFAULT '{}'::text[] NOT NULL;