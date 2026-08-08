CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`password_salt` text NOT NULL,
	`role` text DEFAULT 'user' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_idx` ON `users` (`username`);--> statement-breakpoint
DROP INDEX `traffic_samples_source_minute_idx`;--> statement-breakpoint
DROP INDEX `traffic_samples_recorded_at_idx`;--> statement-breakpoint
ALTER TABLE `traffic_samples` ADD `owner_id` text DEFAULT 'owner_txwd' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `traffic_samples_owner_source_minute_idx` ON `traffic_samples` (`owner_id`,`source`,`minute_key`);--> statement-breakpoint
CREATE INDEX `traffic_samples_owner_recorded_at_idx` ON `traffic_samples` (`owner_id`,`recorded_at`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_resource_archives` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`resource_id` text NOT NULL,
	`archived_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_resource_archives`("id", "owner_id", "resource_id", "archived_at")
SELECT 'owner_txwd:' || "resource_id", 'owner_txwd', "resource_id", "archived_at"
FROM `resource_archives`;--> statement-breakpoint
DROP TABLE `resource_archives`;--> statement-breakpoint
ALTER TABLE `__new_resource_archives` RENAME TO `resource_archives`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `resource_archives_owner_resource_idx` ON `resource_archives` (`owner_id`,`resource_id`);--> statement-breakpoint
CREATE TABLE `__new_resource_records` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`resource_id` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`account_encrypted` text DEFAULT '' NOT NULL,
	`password_encrypted` text DEFAULT '' NOT NULL,
	`subscription_account` text DEFAULT '' NOT NULL,
	`payment_method` text DEFAULT '' NOT NULL,
	`subscription_cycle` text DEFAULT '' NOT NULL,
	`is_long_term` integer DEFAULT false NOT NULL,
	`auto_renew` integer DEFAULT false NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_resource_records`(
	"id",
	"owner_id",
	"resource_id",
	"note",
	"account_encrypted",
	"password_encrypted",
	"subscription_account",
	"payment_method",
	"subscription_cycle",
	"is_long_term",
	"auto_renew",
	"updated_at"
)
SELECT
	'owner_txwd:' || "resource_id",
	'owner_txwd',
	"resource_id",
	"note",
	'',
	'',
	"subscription_account",
	"payment_method",
	"subscription_cycle",
	"is_long_term",
	"auto_renew",
	"updated_at"
FROM `resource_records`;--> statement-breakpoint
DROP TABLE `resource_records`;--> statement-breakpoint
ALTER TABLE `__new_resource_records` RENAME TO `resource_records`;--> statement-breakpoint
CREATE UNIQUE INDEX `resource_records_owner_resource_idx` ON `resource_records` (`owner_id`,`resource_id`);--> statement-breakpoint
CREATE INDEX `resource_records_owner_idx` ON `resource_records` (`owner_id`);--> statement-breakpoint
ALTER TABLE `resource_items` ADD `owner_id` text DEFAULT 'owner_txwd' NOT NULL;--> statement-breakpoint
CREATE INDEX `resource_items_owner_category_idx` ON `resource_items` (`owner_id`,`category`);--> statement-breakpoint
ALTER TABLE `traffic_cache` ADD `owner_id` text DEFAULT 'owner_txwd' NOT NULL;--> statement-breakpoint
ALTER TABLE `vps_agents` ADD `owner_id` text DEFAULT 'owner_txwd' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `vps_agents_owner_idx` ON `vps_agents` (`owner_id`);
