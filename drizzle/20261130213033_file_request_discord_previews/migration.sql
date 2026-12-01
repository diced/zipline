ALTER TABLE "FileRequest" ADD COLUMN "discordPreviewMode" text DEFAULT 'default' NOT NULL;--> statement-breakpoint
ALTER TABLE "FileRequest" ADD COLUMN "discordComponentEmbed" jsonb;