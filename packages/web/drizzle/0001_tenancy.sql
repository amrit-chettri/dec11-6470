CREATE TABLE `restaurants` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `restaurants` (`id`, `name`, `created_at`) SELECT 1, COALESCE((SELECT `name` FROM `restaurant_settings` WHERE `id` = 1), 'Himalayan Kitchen'), unixepoch();
--> statement-breakpoint
CREATE TABLE `restaurant_memberships` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`restaurant_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`role` text DEFAULT 'owner' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`restaurant_id`) REFERENCES `restaurants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `restaurant_memberships_uq` ON `restaurant_memberships` (`restaurant_id`, `user_id`);
--> statement-breakpoint
CREATE INDEX `restaurant_memberships_user_idx` ON `restaurant_memberships` (`user_id`);
--> statement-breakpoint
CREATE TABLE `security_answers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`question_id` text NOT NULL,
	`answer_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `security_answers_uq` ON `security_answers` (`user_id`, `question_id`);
--> statement-breakpoint
CREATE TABLE `__new_restaurant_settings` (
	`restaurant_id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`tagline` text DEFAULT '' NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`currency` text DEFAULT 'NPR' NOT NULL,
	`tax_rate_bps` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`restaurant_id`) REFERENCES `restaurants`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_restaurant_settings` (`restaurant_id`, `name`, `tagline`, `address`, `phone`, `currency`, `tax_rate_bps`, `updated_at`) SELECT 1, `name`, `tagline`, `address`, `phone`, `currency`, `tax_rate_bps`, `updated_at` FROM `restaurant_settings` WHERE `id` = 1;
--> statement-breakpoint
DROP TABLE `restaurant_settings`;
--> statement-breakpoint
ALTER TABLE `__new_restaurant_settings` RENAME TO `restaurant_settings`;
--> statement-breakpoint
ALTER TABLE `menu_items` ADD COLUMN `restaurant_id` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
CREATE INDEX `menu_items_restaurant_idx` ON `menu_items` (`restaurant_id`);
--> statement-breakpoint
ALTER TABLE `restaurant_tables` ADD COLUMN `restaurant_id` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
DROP INDEX `restaurant_tables_table_number_unique`;
--> statement-breakpoint
CREATE UNIQUE INDEX `restaurant_tables_number_uq` ON `restaurant_tables` (`restaurant_id`, `table_number`);
--> statement-breakpoint
ALTER TABLE `table_sessions` ADD COLUMN `restaurant_id` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `restaurant_id` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
CREATE INDEX `orders_restaurant_idx` ON `orders` (`restaurant_id`);
--> statement-breakpoint
ALTER TABLE `session` ADD COLUMN `active_restaurant_id` integer;
--> statement-breakpoint
ALTER TABLE `user` ADD COLUMN `phone_number` text;
--> statement-breakpoint
ALTER TABLE `user` ADD COLUMN `phone_number_verified` integer;
--> statement-breakpoint
CREATE UNIQUE INDEX `user_phone_number_unique` ON `user` (`phone_number`);
