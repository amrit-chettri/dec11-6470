CREATE TABLE `menu_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`category` text NOT NULL,
	`price_cents` integer NOT NULL,
	`is_available` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "menu_items_price_nonnegative" CHECK("menu_items"."price_cents" >= 0)
);
--> statement-breakpoint
CREATE INDEX `menu_items_category_idx` ON `menu_items` (`category`);--> statement-breakpoint
CREATE TABLE `order_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` integer NOT NULL,
	`menu_item_id` integer,
	`item_name_snapshot` text NOT NULL,
	`unit_price_cents` integer NOT NULL,
	`quantity` integer NOT NULL,
	`line_total_cents` integer NOT NULL,
	`special_instructions` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`menu_item_id`) REFERENCES `menu_items`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "order_items_quantity_positive" CHECK("order_items"."quantity" > 0),
	CONSTRAINT "order_items_unit_price_nonnegative" CHECK("order_items"."unit_price_cents" >= 0),
	CONSTRAINT "order_items_line_total_valid" CHECK("order_items"."line_total_cents" = "order_items"."unit_price_cents" * "order_items"."quantity")
);
--> statement-breakpoint
CREATE INDEX `order_items_order_idx` ON `order_items` (`order_id`);--> statement-breakpoint
CREATE TABLE `orders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_type` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`customer_name` text NOT NULL,
	`customer_phone` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`table_id` integer,
	`table_session_id` integer,
	`subtotal_cents` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`table_id`) REFERENCES `restaurant_tables`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`table_session_id`) REFERENCES `table_sessions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "orders_type_valid" CHECK("orders"."order_type" IN ('dine_in', 'takeaway')),
	CONSTRAINT "orders_status_valid" CHECK("orders"."status" IN ('pending', 'preparing', 'served', 'completed', 'cancelled')),
	CONSTRAINT "orders_dine_in_has_session" CHECK("orders"."order_type" <> 'dine_in' OR ("orders"."table_id" IS NOT NULL AND "orders"."table_session_id" IS NOT NULL)),
	CONSTRAINT "orders_subtotal_nonnegative" CHECK("orders"."subtotal_cents" >= 0)
);
--> statement-breakpoint
CREATE INDEX `orders_table_session_idx` ON `orders` (`table_session_id`);--> statement-breakpoint
CREATE INDEX `orders_table_idx` ON `orders` (`table_id`);--> statement-breakpoint
CREATE INDEX `orders_status_idx` ON `orders` (`status`);--> statement-breakpoint
CREATE INDEX `orders_created_idx` ON `orders` (`created_at`);--> statement-breakpoint
CREATE TABLE `restaurant_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`tagline` text DEFAULT '' NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`currency` text DEFAULT 'NPR' NOT NULL,
	`tax_rate_bps` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `restaurant_tables` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`table_number` integer NOT NULL,
	`status` text DEFAULT 'available' NOT NULL,
	`active_session_id` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`active_session_id`) REFERENCES `table_sessions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "restaurant_tables_status_valid" CHECK("restaurant_tables"."status" IN ('available', 'occupied', 'reserved')),
	CONSTRAINT "restaurant_tables_number_positive" CHECK("restaurant_tables"."table_number" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `restaurant_tables_table_number_unique` ON `restaurant_tables` (`table_number`);--> statement-breakpoint
CREATE INDEX `restaurant_tables_active_session_idx` ON `restaurant_tables` (`active_session_id`);--> statement-breakpoint
CREATE TABLE `table_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`table_id` integer NOT NULL,
	`session_number` integer NOT NULL,
	`session_status` text DEFAULT 'active' NOT NULL,
	`started_at` integer NOT NULL,
	`closed_at` integer,
	`discount_cents` integer DEFAULT 0 NOT NULL,
	`final_subtotal_cents` integer,
	`final_tax_cents` integer,
	`final_total_cents` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`table_id`) REFERENCES `restaurant_tables`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "table_sessions_status_valid" CHECK("table_sessions"."session_status" IN ('active', 'closed')),
	CONSTRAINT "table_sessions_discount_nonnegative" CHECK("table_sessions"."discount_cents" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `table_sessions_table_number_uq` ON `table_sessions` (`table_id`,`session_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `table_sessions_one_active_uq` ON `table_sessions` (`table_id`) WHERE "table_sessions"."session_status" = 'active';--> statement-breakpoint
CREATE INDEX `table_sessions_table_idx` ON `table_sessions` (`table_id`);--> statement-breakpoint
CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_userId_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_userId_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`role` text DEFAULT 'customer' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);