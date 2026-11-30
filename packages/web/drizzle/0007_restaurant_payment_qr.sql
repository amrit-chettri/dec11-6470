CREATE TABLE restaurant_payment_qr (
  restaurant_id integer PRIMARY KEY NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  recipient_name text NOT NULL,
  qr_png text NOT NULL
);
--> statement-breakpoint
CREATE TABLE finalized_table_bills (
  session_id integer PRIMARY KEY NOT NULL REFERENCES table_sessions(id),
  restaurant_id integer NOT NULL REFERENCES restaurants(id),
  subtotal_cents integer NOT NULL,
  discount_cents integer NOT NULL,
  taxable_cents integer NOT NULL,
  tax_cents integer NOT NULL,
  total_cents integer NOT NULL,
  tax_rate_bps integer NOT NULL,
  currency text NOT NULL,
  recipient_name text,
  qr_png text
);
--> statement-breakpoint
CREATE INDEX finalized_table_bills_restaurant_idx ON finalized_table_bills (restaurant_id, session_id);
