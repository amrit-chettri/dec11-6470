-- The unused menu image field was withdrawn. Keep prior migration history intact.
ALTER TABLE `menu_items` DROP COLUMN `image_url`;
--> statement-breakpoint
ALTER TABLE `order_items` ADD COLUMN `restaurant_id` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
UPDATE `order_items` SET `restaurant_id` = (
  SELECT `restaurant_id` FROM `orders` WHERE `orders`.`id` = `order_items`.`order_id`
);
--> statement-breakpoint
CREATE INDEX `order_items_restaurant_order_idx` ON `order_items` (`restaurant_id`, `order_id`);
--> statement-breakpoint
CREATE TRIGGER `order_items_tenant_insert` BEFORE INSERT ON `order_items`
WHEN NOT EXISTS (
  SELECT 1 FROM `orders` WHERE `id` = NEW.`order_id` AND `restaurant_id` = NEW.`restaurant_id`
)
BEGIN
  SELECT RAISE(ABORT, 'Order item restaurant must match its order');
END;
--> statement-breakpoint
CREATE TRIGGER `order_items_tenant_update` BEFORE UPDATE OF `restaurant_id`, `order_id` ON `order_items`
WHEN NOT EXISTS (
  SELECT 1 FROM `orders` WHERE `id` = NEW.`order_id` AND `restaurant_id` = NEW.`restaurant_id`
)
BEGIN
  SELECT RAISE(ABORT, 'Order item restaurant must match its order');
END;
