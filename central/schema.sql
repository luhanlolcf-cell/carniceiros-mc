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
  ata_topicos jsonb,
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
  justificativa text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (meeting_id, member_id)
);
CREATE INDEX attendance_meeting_idx ON app.attendance (meeting_id);
CREATE TABLE app.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  title text NOT NULL,
  kind text NOT NULL DEFAULT 'Outro',
  -- app.events.fixado (boolean, migração aditiva sem padrão; nulo = não fixado): data confirmada, é o que dispara o aviso automático ao grupo e o e-mail da agenda junto com tipo Festa.
  location text,
  -- encontro para ir ao evento (costumeiramente a saída do comboio), distinto do local do evento
  meetup_location text,
  meetup_time text,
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
  -- motivo escrito pelo próprio membro (opcional no evento) e presença real conferida pela liderança
  justificativa text,
  presenca_real text,
  justificativa_tardia boolean,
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
-- Notas avulsas do mês (bebida do rolê e outras despesas): título livre, quantas linhas a diretoria precisar.
CREATE TABLE app.conta_notas (
  id uuid PRIMARY KEY,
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
-- Auditoria: só o que a liderança fez sobre um registro (ação + campos), nunca o conteúdo do campo.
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
CREATE INDEX audit_log_owner_idx ON app.audit_log (owner_id, created_at);
CREATE INDEX audit_log_action_idx ON app.audit_log (owner_id, action);
-- Segurança: credencial inválida, trava de tentativa e negação de permissão. Sem senha, token ou texto livre.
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
-- Lembretes de WhatsApp agendados pelo admin; envio disparado pelo tick da central.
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
-- Valor da mensalidade do clube por época: o reajuste vale da competência dele em diante,
-- e as linhas antigas ficam como histórico para os meses anteriores não mudarem de valor.
CREATE TABLE app.mensalidade_valores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  competencia text NOT NULL,
  valor_cents integer NOT NULL,
  observacao text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, competencia)
);
CREATE INDEX mensalidade_valores_owner_idx ON app.mensalidade_valores (owner_id, competencia);
-- Caderno de fiados do bar: uma linha por copo servido no nome do integrante. O lançamento é o consumo
-- real e nunca recebe desconto — quem abate a conta do mês até a Reunião Ordinária paga 70% no acerto.
-- Quem lança é do cadastro do bar: app.members.pode_fiado (boolean, migração aditiva sem padrão; nulo = não lança).
CREATE TABLE app.fiado_lancamentos (
  id uuid PRIMARY KEY,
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
-- Acerto do fiado: uma linha por integrante/mês. O desconto fica congelado aqui, junto do valor pago,
-- para remarcar ou apagar a reunião depois não reescrever o recibo do mês.
CREATE TABLE app.fiado_acertos (
  id uuid PRIMARY KEY,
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