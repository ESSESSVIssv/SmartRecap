CREATE TABLE "action_items" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"meeting_id" text NOT NULL,
	"meeting_title" text NOT NULL,
	"meeting_date" text NOT NULL,
	"description" text NOT NULL,
	"assignee" text DEFAULT 'Not specified' NOT NULL,
	"deadline" text DEFAULT 'Not specified' NOT NULL,
	"priority" text DEFAULT 'Medium' NOT NULL,
	"status" text DEFAULT 'Pending' NOT NULL,
	"evidence_quote" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "anonymous_users" (
	"id" text PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"display_name" text DEFAULT 'Personal Workspace' NOT NULL,
	"role_title" text DEFAULT '' NOT NULL,
	"organization" text DEFAULT '' NOT NULL,
	"ai_consent_acknowledged" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"last_seen_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "anonymous_users_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "meetings" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"date_time" text NOT NULL,
	"participants" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"category" text DEFAULT 'Other' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"transcript" text DEFAULT '' NOT NULL,
	"source_type" text DEFAULT 'paste' NOT NULL,
	"status" text DEFAULT 'Draft' NOT NULL,
	"ai_consent_granted" boolean DEFAULT false NOT NULL,
	"ai_consent_at" text DEFAULT '' NOT NULL,
	"ai_error" text DEFAULT '' NOT NULL,
	"executive_summary" text DEFAULT '' NOT NULL,
	"detailed_summary" text DEFAULT '' NOT NULL,
	"key_discussion_points" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decisions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"unresolved_questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"risks_and_blockers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"important_follow_ups" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"approved_at" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "action_items" ADD CONSTRAINT "action_items_user_id_anonymous_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."anonymous_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_items" ADD CONSTRAINT "action_items_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_user_id_anonymous_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."anonymous_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "action_items_user_id_idx" ON "action_items" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "action_items_meeting_id_idx" ON "action_items" USING btree ("meeting_id");--> statement-breakpoint
CREATE INDEX "meetings_user_id_idx" ON "meetings" USING btree ("user_id");