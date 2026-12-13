-- ============================================================================
-- 0001_roles_and_profiles.sql
-- Idempotent creation/update of core roles (`student`, `teacher`, `admin`),
-- user profiles, student activation codes, audit logs, and auth triggers.
-- Safe to review and re-apply.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
    CREATE TYPE public.app_role AS ENUM ('student', 'teacher', 'admin');
  END IF;
END
$$;

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- User Profiles (1:1 with auth.users, optionally linked to legacy firebase_uid)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  firebase_uid text UNIQUE,
  email text,
  full_name text NOT NULL DEFAULT 'طالب',
  gender text CHECK (gender IN ('male', 'female')),
  governorate text,
  school text,
  grade text NOT NULL DEFAULT 'السادس الإعدادي العلمي',
  branch text NOT NULL DEFAULT 'scientific',
  section text,
  phone text,
  parent_phone text,
  study_goal text,
  avatar_url text,
  student_code text,
  academic_year text,
  group_id text,
  is_active boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended', 'expired', 'graduated', 'archived')),
  activated_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Authoritative Role Mapping (`student`, `teacher`, `admin`)
CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL DEFAULT 'student',
  assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Student Activation Codes (pre-generated / imported rosters)
CREATE TABLE IF NOT EXISTS public.student_codes (
  code text PRIMARY KEY,
  status text NOT NULL DEFAULT 'unused' CHECK (status IN ('unused', 'used', 'revoked', 'expired', 'suspended')),
  academic_year text,
  batch_id text,
  assigned_student_name text,
  gender text CHECK (gender IN ('male', 'female')),
  governorate text,
  school text,
  phone text,
  branch text,
  group_id text,
  used_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  activated_at timestamptz,
  expires_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Immutable Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role public.app_role,
  action text NOT NULL,
  target_type text,
  target_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Security-definer role lookup helpers (avoids recursive RLS lookups)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT ur.role FROM public.user_roles ur WHERE ur.user_id = auth.uid()),
    'student'::public.app_role
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_role() = 'admin'::public.app_role;
$$;

CREATE OR REPLACE FUNCTION public.is_teacher_or_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_role() IN ('teacher'::public.app_role, 'admin'::public.app_role);
$$;

-- Automatically provision least-privilege 'student' profile & role on Auth signup
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  meta_name text;
  meta_gender text;
BEGIN
  meta_name := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'full_name', '')), '');
  IF meta_name IS NULL THEN
    meta_name := COALESCE(split_part(COALESCE(NEW.email, ''), '@', 1), 'طالب');
  END IF;

  meta_gender := NEW.raw_user_meta_data ->> 'gender';
  IF meta_gender NOT IN ('male', 'female') THEN
    meta_gender := NULL;
  END IF;

  INSERT INTO public.profiles (id, email, full_name, gender, last_login_at)
  VALUES (NEW.id, NEW.email, meta_name, meta_gender, now())
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        updated_at = now();

  -- Strictly force default 'student' role; never trust client signup metadata for roles
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'student'::public.app_role)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_user_roles_updated_at ON public.user_roles;
CREATE TRIGGER trg_user_roles_updated_at
  BEFORE UPDATE ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_student_codes_updated_at ON public.student_codes;
CREATE TRIGGER trg_student_codes_updated_at
  BEFORE UPDATE ON public.student_codes
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();
