CREATE TABLE users (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text NOT NULL,
  email         text NOT NULL UNIQUE,          -- login identity, stored lowercased
  password_hash text NOT NULL,                 -- Argon2id
  token_version integer NOT NULL DEFAULT 0,    -- bump to revoke all of a user's JWTs
  disabled      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);
