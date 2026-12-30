-- The only SQL that knows about Supabase. Rewrite these two functions if sign-in moves elsewhere.
BEGIN;

-- Turns a sign-in id into our own user id, creating the account on first sign-in.
-- Email and provider come from Supabase's own records, not from the caller, so only a
-- verified @sfu.ca Google account gets in. A deleted account's old token finds nothing here.
CREATE FUNCTION student.login(p_sub uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE uid uuid; au record;
BEGIN
  SELECT lower(u.email) AS email, u.raw_user_meta_data->>'full_name' AS name INTO au
  FROM auth.users u
  WHERE u.id = p_sub AND lower(u.email) LIKE '%@sfu.ca' AND u.email_confirmed_at IS NOT NULL
    AND EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = u.id AND i.provider = 'google'
                AND lower(i.identity_data->>'email') = lower(u.email));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not an allowed account' USING ERRCODE = 'WP001';
  END IF;

  SELECT id INTO uid FROM student.app_user WHERE auth_sub = p_sub;
  IF uid IS NULL THEN
    INSERT INTO student.app_user (auth_sub, email, name)
    VALUES (p_sub, au.email, left(coalesce(au.name, ''), 200))
    ON CONFLICT (auth_sub) DO UPDATE SET auth_sub = excluded.auth_sub
    RETURNING id INTO uid;
    INSERT INTO student.student (user_id) VALUES (uid) ON CONFLICT DO NOTHING;
  END IF;
  RETURN uid;
END $$;

-- Removes the signed-in student and everything of theirs, sign-in included.
CREATE FUNCTION student.delete_account() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE sub uuid;
BEGIN
  DELETE FROM student.app_user WHERE id = student.me() AND role = 'student' RETURNING auth_sub INTO sub;
  IF sub IS NULL THEN
    RAISE EXCEPTION 'only a student can delete their account here' USING ERRCODE = 'WP002';
  END IF;
  DELETE FROM auth.users WHERE id = sub;
END $$;

REVOKE EXECUTE ON FUNCTION student.login(uuid), student.delete_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION student.login(uuid), student.delete_account() TO api_rw;
COMMIT;
