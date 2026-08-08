CREATE TABLE `proxy_check_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`vps_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`mode` text DEFAULT 'proxy' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`result_json` text DEFAULT '' NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`bytes_used` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`started_at` text,
	`completed_at` text
);
--> statement-breakpoint
CREATE INDEX `proxy_check_jobs_owner_created_at_idx` ON `proxy_check_jobs` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `proxy_check_jobs_vps_status_idx` ON `proxy_check_jobs` (`vps_id`,`status`);--> statement-breakpoint
CREATE TABLE `proxy_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`protocol` text DEFAULT 'http' NOT NULL,
	`host` text NOT NULL,
	`port` integer NOT NULL,
	`username_encrypted` text DEFAULT '' NOT NULL,
	`password_encrypted` text DEFAULT '' NOT NULL,
	`session_note` text DEFAULT '' NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `proxy_profiles_owner_provider_idx` ON `proxy_profiles` (`owner_id`,`provider_id`);