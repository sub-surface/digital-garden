-- Supabase (SQL Editor). Usernames are unique whatever their case: the Worker
-- checks first (src/worker/auth.ts), but two sign-ups at once can both pass the
-- check, and only the database can settle that. It answers 409 when this refuses.

-- 1. Names that already clash. Rename all but one of each before step 2.
SELECT lower(username) AS name, count(*), array_agg(id || ' ' || username) AS who
FROM profiles WHERE username IS NOT NULL
GROUP BY lower(username) HAVING count(*) > 1;

-- 2. Fails, changing nothing, if step 1 returned any rows.
CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_lower_key ON profiles (lower(username));
