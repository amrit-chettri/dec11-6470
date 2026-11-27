CREATE TABLE restaurant_access (
  restaurant_id INTEGER PRIMARY KEY REFERENCES restaurants(id) ON DELETE CASCADE,
  grandfathered INTEGER NOT NULL DEFAULT 0 CHECK (grandfathered IN (0,1)),
  paid_until INTEGER,
  terminated_at INTEGER
);
--> statement-breakpoint
INSERT INTO restaurant_access (restaurant_id, grandfathered) SELECT id, 1 FROM restaurants;
--> statement-breakpoint
CREATE INDEX restaurant_access_paid_idx ON restaurant_access(paid_until, restaurant_id);
--> statement-breakpoint
CREATE TRIGGER restaurant_initialize_access AFTER INSERT ON restaurants
BEGIN
  INSERT INTO restaurant_access (restaurant_id) VALUES (NEW.id);
END;
--> statement-breakpoint
CREATE TABLE billing_plan (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  amount_cents INTEGER NOT NULL CHECK (amount_cents BETWEEN 100 AND 100000000),
  qr_png TEXT,
  recipient_name TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK ((qr_png IS NULL) = (recipient_name IS NULL))
);
--> statement-breakpoint
INSERT INTO billing_plan (id, amount_cents) VALUES (1, 1000000);
--> statement-breakpoint
CREATE TABLE payment_requests (
  id TEXT PRIMARY KEY NOT NULL,
  restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
  submitted_by TEXT NOT NULL REFERENCES user(id),
  submitted_reference TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents BETWEEN 100 AND 100000000),
  plan_version INTEGER NOT NULL CHECK (plan_version > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  verified_reference TEXT UNIQUE,
  review_note TEXT,
  created_at INTEGER NOT NULL,
  CHECK ((status = 'approved') = (verified_reference IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX payment_requests_one_pending_uq ON payment_requests(restaurant_id) WHERE status = 'pending';
--> statement-breakpoint
CREATE INDEX payment_requests_restaurant_idx ON payment_requests(restaurant_id, created_at, id);
--> statement-breakpoint
CREATE INDEX payment_requests_queue_idx ON payment_requests(status, created_at, id);
--> statement-breakpoint
CREATE TABLE platform_reviewers (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES user(id),
  totp_ciphertext TEXT NOT NULL,
  last_counter INTEGER NOT NULL DEFAULT -1,
  window_start INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  disabled_at INTEGER
);
--> statement-breakpoint
CREATE TABLE reviewer_grants (
  session_id TEXT PRIMARY KEY NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES platform_reviewers(user_id),
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE billing_audit (
  id TEXT PRIMARY KEY NOT NULL,
  actor_id TEXT NOT NULL REFERENCES user(id),
  action TEXT NOT NULL,
  restaurant_id INTEGER REFERENCES restaurants(id),
  request_id TEXT REFERENCES payment_requests(id),
  detail TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX billing_audit_restaurant_idx ON billing_audit(restaurant_id, created_at);
