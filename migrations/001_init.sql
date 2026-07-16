CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- integer '=' inside a GiST exclusion constraint

CREATE TABLE desks (
  number integer PRIMARY KEY
);

CREATE TABLE customers (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       text NOT NULL,
  email      text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reservations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  desk_number integer,
  start       date NOT NULL,
  "end"       date,
  CONSTRAINT reservations_desk_fk FOREIGN KEY (desk_number)
    REFERENCES desks (number) ON DELETE CASCADE,
  CONSTRAINT reservations_end_after_start CHECK ("end" IS NULL OR "end" >= start),
  CONSTRAINT reservations_no_overlap EXCLUDE USING gist (
    desk_number WITH =,
    daterange(start, COALESCE("end", 'infinity'::date), '[]') WITH &&
  ) WHERE (desk_number IS NOT NULL)
);
CREATE INDEX reservations_desk_number_idx ON reservations (desk_number);

CREATE TABLE reservation_customers (
  reservation_id uuid   NOT NULL,
  customer_id    bigint NOT NULL,
  PRIMARY KEY (reservation_id, customer_id),
  CONSTRAINT reservation_customers_reservation_fk FOREIGN KEY (reservation_id)
    REFERENCES reservations (id) ON DELETE CASCADE,
  CONSTRAINT reservation_customers_customer_fk FOREIGN KEY (customer_id)
    REFERENCES customers (id) ON DELETE RESTRICT
);
CREATE INDEX reservation_customers_customer_id_idx ON reservation_customers (customer_id);
