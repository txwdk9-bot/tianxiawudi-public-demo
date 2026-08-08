CREATE TABLE `billing_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`resource_id` text DEFAULT '' NOT NULL,
	`category` text NOT NULL,
	`provider` text DEFAULT '' NOT NULL,
	`product_name` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`traffic_mb` integer,
	`billing_cycle` text DEFAULT 'one_time' NOT NULL,
	`payment_method` text DEFAULT '' NOT NULL,
	`purchased_at` text NOT NULL,
	`starts_at` text,
	`expires_at` text,
	`auto_renew` integer DEFAULT false NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`archived_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `billing_entries_owner_purchased_at_idx` ON `billing_entries` (`owner_id`,`purchased_at`);--> statement-breakpoint
CREATE INDEX `billing_entries_owner_expires_at_idx` ON `billing_entries` (`owner_id`,`expires_at`);--> statement-breakpoint
CREATE INDEX `billing_entries_owner_resource_idx` ON `billing_entries` (`owner_id`,`resource_id`);--> statement-breakpoint
CREATE TABLE `traffic_protection_policies` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`resource_id` text NOT NULL,
	`mode` text DEFAULT 'guarded' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`session_limit_mb` integer,
	`daily_limit_mb` integer,
	`package_limit_mb` integer,
	`warning_thresholds` text DEFAULT '50,80,95' NOT NULL,
	`hard_stop` integer DEFAULT true NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `traffic_protection_owner_resource_idx` ON `traffic_protection_policies` (`owner_id`,`resource_id`);