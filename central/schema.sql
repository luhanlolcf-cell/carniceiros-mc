CREATE TABLE app.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  name text NOT NULL,
  nickname text,
  role text NOT NULL DEFAULT 'Membro',
  phone text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX members_owner_idx ON app.members (owner_id);
CREATE TABLE app.meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  title text NOT NULL,
  kind text NOT NULL DEFAULT 'Ordinária',
  location text,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'agendada',
  started_at timestamptz,
  ended_at timestamptz,
  ata_abertura text,
  ata_encerramento text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX meetings_owner_idx ON app.meetings (owner_id, scheduled_at);
CREATE TABLE app.flyers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  object_path text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending',
  session_id text,
  extraction jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX flyers_owner_idx ON app.flyers (owner_id);
CREATE TABLE app.pauta_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES app.meetings (id),
  owner_id text NOT NULL,
  sort_order integer NOT NULL,
  title text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'pendente',
  discussion text,
  decision text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pauta_meeting_idx ON app.pauta_items (meeting_id, sort_order);
CREATE TABLE app.attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES app.meetings (id),
  member_id uuid NOT NULL REFERENCES app.members (id),
  owner_id text NOT NULL,
  status text NOT NULL DEFAULT 'pendente',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (meeting_id, member_id)
);
CREATE INDEX attendance_meeting_idx ON app.attendance (meeting_id);
CREATE TABLE app.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  title text NOT NULL,
  kind text NOT NULL DEFAULT 'Outro',
  location text,
  event_date text NOT NULL,
  start_time text,
  end_time text,
  description text,
  source text NOT NULL DEFAULT 'manual',
  flyer_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_owner_date_idx ON app.events (owner_id, event_date);
CREATE TABLE app.event_rsvp (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES app.events (id),
  member_id uuid NOT NULL REFERENCES app.members (id),
  owner_id text NOT NULL,
  status text NOT NULL DEFAULT 'confirmado',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, member_id)
);
CREATE INDEX event_rsvp_event_idx ON app.event_rsvp (event_id);
CREATE TABLE app.ai_coordination (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lock_key text NOT NULL UNIQUE,
  record jsonb,
  lease_owner text,
  lease_expires text NOT NULL,
  fence integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  member_id uuid,
  name text NOT NULL,
  email text UNIQUE,
  level text NOT NULL DEFAULT 'membro',
  status text NOT NULL DEFAULT 'pendente',
  password_salt text,
  password_hash text,
  password_iterations integer,
  invite_digest text,
  invite_expires timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX users_owner_idx ON app.users (owner_id);
CREATE TABLE app.sessions (
  token_digest text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app.users (id),
  -- Coluna adicionada em produção: a migração da plataforma não aceita padrão em coluna nova, então o Function trata vazio como 'web'.
  client text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX sessions_user_idx ON app.sessions (user_id);
CREATE TABLE app.auth_limiter (
  key text PRIMARY KEY,
  window_started_at timestamptz NOT NULL,
  attempt_count integer NOT NULL DEFAULT 0
);
-- Pacote do bundle do APK: publicado junto do site (o zip vai para o Storage do próprio site).
CREATE TABLE app.app_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  build bigint NOT NULL UNIQUE,
  version_name text NOT NULL,
  zip_path text NOT NULL,
  zip_sha256 text NOT NULL,
  zip_bytes integer NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX app_releases_owner_idx ON app.app_releases (owner_id);