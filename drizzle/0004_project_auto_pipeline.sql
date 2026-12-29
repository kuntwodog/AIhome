ALTER TABLE projects ADD COLUMN auto_enabled integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN auto_round integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN auto_stage text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN auto_note text DEFAULT '' NOT NULL;
