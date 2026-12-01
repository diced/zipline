ALTER TABLE "Zipline" ADD COLUMN "httpWebhookOnFileRequest" text;--> statement-breakpoint
ALTER TABLE "Zipline" ADD COLUMN "discordOnFileRequestWebhookUrl" text;--> statement-breakpoint
ALTER TABLE "Zipline" ADD COLUMN "discordOnFileRequestUsername" text;--> statement-breakpoint
ALTER TABLE "Zipline" ADD COLUMN "discordOnFileRequestAvatarUrl" text;--> statement-breakpoint
ALTER TABLE "Zipline" ADD COLUMN "discordOnFileRequestContent" text;--> statement-breakpoint
ALTER TABLE "Zipline" ADD COLUMN "discordOnFileRequestEmbed" jsonb;