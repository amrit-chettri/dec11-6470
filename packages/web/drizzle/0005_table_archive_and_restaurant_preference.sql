ALTER TABLE `restaurant_tables` ADD `archived_at` integer;
--> statement-breakpoint
ALTER TABLE `user` ADD `last_restaurant_id` integer;
--> statement-breakpoint
UPDATE `session`
SET `active_restaurant_id` = (
  SELECT `restaurant_id` FROM `restaurant_memberships`
  WHERE `user_id` = `session`.`user_id`
  ORDER BY (`role` = 'owner') DESC, `id` DESC
  LIMIT 1
)
WHERE `active_restaurant_id` IS NULL;
