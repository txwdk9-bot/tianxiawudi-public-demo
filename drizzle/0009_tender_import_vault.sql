CREATE TABLE `connection_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`resource_id` text NOT NULL,
	`format` text NOT NULL,
	`payload_encrypted` text DEFAULT '' NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connection_imports_owner_resource_idx` ON `connection_imports` (`owner_id`,`resource_id`);
--> statement-breakpoint
CREATE INDEX `connection_imports_owner_updated_idx` ON `connection_imports` (`owner_id`,`updated_at`);
