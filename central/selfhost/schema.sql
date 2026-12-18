-- Espelho do schema publicado na nuvem Qoder (lido tabela por tabela em 2026-12-17).
-- Nomes de índice e restrição seguem os originais para que mensagens de erro continuem reconhecíveis.
CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE app.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  name text NOT NULL,
  nickname text,
  role text NOT NULL DEFAULT 'Membro',
  phone text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  email text,
  cargo text,
  funcao text,
  patch text,
  mensalidade_cents integer,
  pode_fiado boolean
);
CREATE INDEX members_owner_idx ON app.members (owner_id);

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
  updated_at timestamptz NOT NULL DEFAULT now(),
  photo_path text
);
CREATE INDEX users_owner_idx ON app.users (owner_id);

CREATE TABLE app.sessions (
  token_digest text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app.users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  client text
);
CREATE INDEX sessions_user_idx ON app.sessions (user_id);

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
  created_at timestamptz NOT NULL DEFAULT now(),
  ata_topicos jsonb
);
CREATE INDEX meetings_owner_idx ON app.meetings (owner_id, scheduled_at);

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
  justificativa text,
  CONSTRAINT attendance_meeting_id_member_id_key UNIQUE (meeting_id, member_id)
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
  created_at timestamptz NOT NULL DEFAULT now(),
  meetup_location text,
  meetup_time text,
  fixado boolean
);
CREATE INDEX events_owner_date_idx ON app.events (owner_id, event_date);

CREATE TABLE app.event_rsvp (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES app.events (id),
  member_id uuid NOT NULL REFERENCES app.members (id),
  owner_id text NOT NULL,
  status text NOT NULL DEFAULT 'confirmado',
  created_at timestamptz NOT NULL DEFAULT now(),
  justificativa text,
  presenca_real text,
  justificativa_tardia boolean,
  CONSTRAINT event_rsvp_event_id_member_id_key UNIQUE (event_id, member_id)
);
CREATE INDEX event_rsvp_event_idx ON app.event_rsvp (event_id);

CREATE TABLE app.mensalidade (
  id uuid NOT NULL PRIMARY KEY,
  owner_id text NOT NULL,
  member_id uuid NOT NULL REFERENCES app.members (id),
  competencia text NOT NULL,
  status text NOT NULL,
  observacao text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz,
  CONSTRAINT mensalidade_member_id_competencia_key UNIQUE (member_id, competencia)
);
CREATE INDEX mensalidade_competencia_idx ON app.mensalidade (competencia);
CREATE INDEX mensalidade_owner_id_idx ON app.mensalidade (owner_id);

CREATE TABLE app.mensalidade_valores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  competencia text NOT NULL,
  valor_cents integer NOT NULL,
  observacao text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mensalidade_valores_owner_id_competencia_key UNIQUE (owner_id, competencia)
);
CREATE INDEX mensalidade_valores_owner_idx ON app.mensalidade_valores (owner_id, competencia);

CREATE TABLE app.contas (
  id uuid NOT NULL PRIMARY KEY,
  owner_id text NOT NULL,
  categoria text NOT NULL,
  competencia text NOT NULL,
  valor_cents integer,
  vencimento text,
  status text NOT NULL,
  observacao text,
  comprovante_path text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CONSTRAINT contas_owner_id_categoria_competencia_key UNIQUE (owner_id, categoria, competencia)
);
CREATE INDEX contas_competencia_idx ON app.contas (competencia);
CREATE INDEX contas_owner_idx ON app.contas (owner_id);

CREATE TABLE app.conta_notas (
  id uuid NOT NULL PRIMARY KEY,
  owner_id text NOT NULL,
  competencia text NOT NULL,
  titulo text NOT NULL,
  valor_cents integer,
  data text,
  status text NOT NULL DEFAULT 'pendente',
  observacao text,
  arquivo_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conta_notas_owner_idx ON app.conta_notas (owner_id, competencia);

CREATE TABLE app.fiado_lancamentos (
  id uuid NOT NULL PRIMARY KEY,
  owner_id text NOT NULL,
  member_id uuid NOT NULL,
  competencia text NOT NULL,
  descricao text NOT NULL,
  valor_cents integer NOT NULL,
  data text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fiado_lancamentos_owner_idx ON app.fiado_lancamentos (owner_id, competencia, member_id);

CREATE TABLE app.fiado_acertos (
  id uuid NOT NULL PRIMARY KEY,
  owner_id text NOT NULL,
  member_id uuid NOT NULL,
  competencia text NOT NULL,
  valor_total_cents integer NOT NULL,
  desconto_cents integer NOT NULL,
  valor_devido_cents integer NOT NULL,
  valor_pago_cents integer NOT NULL,
  pago_em text NOT NULL,
  observacao text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fiado_acertos_owner_idx ON app.fiado_acertos (owner_id, competencia, member_id);

CREATE TABLE app.estoque (
  id uuid NOT NULL PRIMARY KEY,
  owner_id text NOT NULL,
  produto text NOT NULL,
  quantidade integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX estoque_owner_idx ON app.estoque (owner_id, produto);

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

CREATE TABLE app.ai_coordination (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lock_key text NOT NULL UNIQUE,
  record jsonb,
  lease_owner text,
  lease_expires text NOT NULL,
  fence integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.auth_limiter (
  key text PRIMARY KEY,
  window_started_at timestamptz NOT NULL,
  attempt_count integer NOT NULL DEFAULT 0
);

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

CREATE TABLE app.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  actor_id uuid,
  actor_name text,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_action_idx ON app.audit_log (owner_id, action);
CREATE INDEX audit_log_owner_date_idx ON app.audit_log (owner_id, created_at);

CREATE TABLE app.security_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event text NOT NULL,
  email text,
  user_id uuid,
  ip text,
  route text,
  client text,
  detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX security_log_date_idx ON app.security_log (created_at);
CREATE INDEX security_log_event_idx ON app.security_log (event, created_at);

CREATE TABLE app.reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  member_id uuid,
  member_name text,
  phone text,
  subject text NOT NULL,
  message text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  sent_at timestamptz,
  error text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reminders_owner_status_idx ON app.reminders (owner_id, status);
CREATE INDEX reminders_scheduled_idx ON app.reminders (status, scheduled_at);
