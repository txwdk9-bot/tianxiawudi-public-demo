CREATE TABLE `resource_records` (
	`resource_id` text PRIMARY KEY NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`subscription_account` text DEFAULT '' NOT NULL,
	`payment_method` text DEFAULT '' NOT NULL,
	`subscription_cycle` text DEFAULT '' NOT NULL,
	`is_long_term` integer DEFAULT false NOT NULL,
	`auto_renew` integer DEFAULT false NOT NULL,
	`updated_at` text NOT NULL
);
