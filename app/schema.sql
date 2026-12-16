CREATE TABLE IF NOT EXISTS accounts(
 id serial PRIMARY KEY, login text UNIQUE NOT NULL, salt bytea NOT NULL, password_hash bytea NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
 digest text PRIMARY KEY, owner int NOT NULL REFERENCES accounts ON DELETE CASCADE,
 expires timestamptz DEFAULT now()+interval '7 days'
);
CREATE TABLE IF NOT EXISTS runs(
 id uuid PRIMARY KEY,owner int NOT NULL REFERENCES accounts ON DELETE CASCADE,
 state jsonb NOT NULL, status text NOT NULL, revision int NOT NULL DEFAULT 0,
 created timestamptz DEFAULT now(), favorite boolean DEFAULT false
);
CREATE INDEX IF NOT EXISTS user_runs ON runs(owner,created);
CREATE TABLE IF NOT EXISTS passages(
 run uuid REFERENCES runs ON DELETE CASCADE, source int, embedding vector,
 PRIMARY KEY(run,source)
);
