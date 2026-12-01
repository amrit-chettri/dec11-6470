CREATE TABLE restaurant_payment_qr_versions (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  restaurant_id integer NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  recipient_name text NOT NULL,
  qr_png text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX restaurant_payment_qr_version_tenant_uq ON restaurant_payment_qr_versions(restaurant_id, id);
--> statement-breakpoint
INSERT INTO restaurant_payment_qr_versions (restaurant_id, recipient_name, qr_png)
SELECT restaurant_id, recipient_name, qr_png FROM restaurant_payment_qr
UNION
SELECT restaurant_id, recipient_name, qr_png FROM finalized_table_bills
WHERE recipient_name IS NOT NULL OR qr_png IS NOT NULL;
--> statement-breakpoint
CREATE TABLE restaurant_payment_qr_next (
  restaurant_id integer PRIMARY KEY NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  qr_version_id integer NOT NULL,
  FOREIGN KEY (restaurant_id, qr_version_id) REFERENCES restaurant_payment_qr_versions(restaurant_id, id)
);
--> statement-breakpoint
INSERT INTO restaurant_payment_qr_next(restaurant_id, qr_version_id)
SELECT q.restaurant_id, v.id FROM restaurant_payment_qr q
LEFT JOIN restaurant_payment_qr_versions v ON v.restaurant_id = q.restaurant_id AND v.recipient_name = q.recipient_name AND v.qr_png = q.qr_png;
--> statement-breakpoint
DROP TABLE restaurant_payment_qr;
--> statement-breakpoint
ALTER TABLE restaurant_payment_qr_next RENAME TO restaurant_payment_qr;
--> statement-breakpoint
CREATE TABLE finalized_table_bills_next (
  session_id integer PRIMARY KEY NOT NULL REFERENCES table_sessions(id),
  restaurant_id integer NOT NULL REFERENCES restaurants(id),
  subtotal_cents integer NOT NULL,
  discount_cents integer NOT NULL,
  taxable_cents integer NOT NULL,
  tax_cents integer NOT NULL,
  total_cents integer NOT NULL,
  tax_rate_bps integer NOT NULL,
  currency text NOT NULL,
  qr_version_id integer,
  FOREIGN KEY (restaurant_id, qr_version_id) REFERENCES restaurant_payment_qr_versions(restaurant_id, id)
);
--> statement-breakpoint
INSERT INTO finalized_table_bills_next
SELECT b.session_id, b.restaurant_id, b.subtotal_cents, b.discount_cents, b.taxable_cents,
       b.tax_cents, b.total_cents, b.tax_rate_bps, b.currency, v.id
FROM finalized_table_bills b LEFT JOIN restaurant_payment_qr_versions v
ON v.restaurant_id = b.restaurant_id AND v.recipient_name = b.recipient_name AND v.qr_png = b.qr_png;
--> statement-breakpoint
DROP TABLE finalized_table_bills;
--> statement-breakpoint
ALTER TABLE finalized_table_bills_next RENAME TO finalized_table_bills;
--> statement-breakpoint
CREATE INDEX finalized_table_bills_restaurant_idx ON finalized_table_bills(restaurant_id, session_id);
