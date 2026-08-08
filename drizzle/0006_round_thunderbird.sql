CREATE TABLE `network_diagnostic_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`vps_id` text NOT NULL,
	`target_id` text NOT NULL,
	`connection_mode` text DEFAULT 'direct' NOT NULL,
	`kind` text DEFAULT 'speed' NOT NULL,
	`test_mode` text DEFAULT 'quick' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`progress` integer DEFAULT 0 NOT NULL,
	`stage` text DEFAULT '等待 VPS 领取任务' NOT NULL,
	`result_json` text DEFAULT '' NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`bytes_used` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`started_at` text,
	`heartbeat_at` text,
	`completed_at` text
);
--> statement-breakpoint
CREATE INDEX `network_diagnostic_jobs_owner_created_at_idx` ON `network_diagnostic_jobs` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `network_diagnostic_jobs_vps_status_idx` ON `network_diagnostic_jobs` (`vps_id`,`status`);--> statement-breakpoint
CREATE INDEX `network_diagnostic_jobs_owner_target_idx` ON `network_diagnostic_jobs` (`owner_id`,`target_id`);