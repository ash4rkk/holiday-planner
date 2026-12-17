ALTER TABLE "ai_messages" ADD COLUMN "source" text DEFAULT 'api' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "source" text DEFAULT 'api' NOT NULL;