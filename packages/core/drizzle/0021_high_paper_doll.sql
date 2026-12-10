CREATE TABLE "ai_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"title" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_messages" ADD COLUMN "conversation_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_conversations_trip_idx" ON "ai_conversations" USING btree ("trip_id","updated_at");--> statement-breakpoint
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_conversation_id_ai_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."ai_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_messages_conversation_idx" ON "ai_messages" USING btree ("conversation_id","created_at");--> statement-breakpoint
-- Istniejące wiadomości → rozmowy. Bieżąca (niezarchiwizowana) rozmowa wyjazdu to jedna rozmowa.
-- Zarchiwizowane nie mają zapisanej granicy „nowej rozmowy”, więc dzielimy je po przerwach
-- dłuższych niż 6 godzin. Tytuł: pierwsze pytanie w jednej linii (do 80 znaków).
CREATE TEMP TABLE conv_map ON COMMIT DROP AS
WITH ordered AS (
	SELECT id, trip_id, archived, created_at, role, text, user_id,
		CASE
			WHEN lag(created_at) OVER w IS NULL THEN 1
			WHEN archived <> lag(archived) OVER w THEN 1
			WHEN archived AND created_at - lag(created_at) OVER w > interval '6 hours' THEN 1
			ELSE 0
		END AS starts
	FROM ai_messages
	WINDOW w AS (PARTITION BY trip_id ORDER BY archived DESC, created_at, role DESC)
)
SELECT id AS message_id, trip_id, created_at, role, text, user_id,
	sum(starts) OVER (PARTITION BY trip_id ORDER BY archived DESC, created_at, role DESC ROWS UNBOUNDED PRECEDING) AS grp
FROM ordered;
--> statement-breakpoint
CREATE TEMP TABLE conv_new ON COMMIT DROP AS
SELECT gen_random_uuid() AS id, trip_id, grp,
	min(created_at) AS created_at,
	max(created_at) AS updated_at,
	(array_agg(left(trim(regexp_replace(text, '\s+', ' ', 'g')), 80) ORDER BY created_at) FILTER (WHERE role = 'user'))[1] AS title,
	(array_agg(user_id ORDER BY created_at) FILTER (WHERE role = 'user'))[1] AS created_by
FROM conv_map
GROUP BY trip_id, grp;
--> statement-breakpoint
INSERT INTO "ai_conversations" ("id", "trip_id", "title", "created_by", "created_at", "updated_at")
SELECT id, trip_id, coalesce(nullif(title, ''), 'rozmowa'), created_by, created_at, updated_at FROM conv_new;
--> statement-breakpoint
UPDATE "ai_messages" m SET "conversation_id" = n.id
FROM conv_map c JOIN conv_new n ON n.trip_id = c.trip_id AND n.grp = c.grp
WHERE m.id = c.message_id;
