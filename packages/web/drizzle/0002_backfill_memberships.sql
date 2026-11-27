-- Existing administrators become owners of the original restaurant (id 1).
INSERT OR IGNORE INTO `restaurant_memberships` (`restaurant_id`, `user_id`, `role`, `created_at`)
SELECT 1, `id`, 'owner', unixepoch() FROM `user`
WHERE `role` = 'admin' AND EXISTS (SELECT 1 FROM `restaurants` WHERE `id` = 1);
