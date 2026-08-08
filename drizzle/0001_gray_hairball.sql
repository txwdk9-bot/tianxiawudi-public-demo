CREATE TABLE `resource_items` (
	`id` text PRIMARY KEY NOT NULL,
	`category` text NOT NULL,
	`name` text NOT NULL,
	`provider` text DEFAULT '' NOT NULL,
	`type_label` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`primary_label` text DEFAULT '' NOT NULL,
	`primary_value` text DEFAULT '' NOT NULL,
	`secondary_label` text DEFAULT '' NOT NULL,
	`secondary_value` text DEFAULT '' NOT NULL,
	`price_label` text DEFAULT '' NOT NULL,
	`purchase_url` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `traffic_cache` (
	`id` text PRIMARY KEY NOT NULL,
	`payload` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `traffic_samples` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`used_mb` integer,
	`remaining_mb` integer,
	`minute_key` text NOT NULL,
	`recorded_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `traffic_samples_source_minute_idx` ON `traffic_samples` (`source`,`minute_key`);--> statement-breakpoint
CREATE TABLE `vps_agents` (
	`vps_id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`last_seen_at` text
);
--> statement-breakpoint
CREATE TABLE `vps_telemetry` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`vps_id` text NOT NULL,
	`rx_bytes` integer NOT NULL,
	`tx_bytes` integer NOT NULL,
	`cpu_permille` integer NOT NULL,
	`memory_permille` integer NOT NULL,
	`disk_permille` integer NOT NULL,
	`uptime_seconds` integer NOT NULL,
	`recorded_at` text NOT NULL
);
