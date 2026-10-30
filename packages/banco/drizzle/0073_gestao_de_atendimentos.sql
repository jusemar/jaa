CREATE TYPE "public"."autorizacao_extra_atendimento" AS ENUM('jaaa', 'presencial');--> statement-breakpoint
CREATE TYPE "public"."evento_fila_espera" AS ENUM('entrou', 'trocou_profissional', 'chamado', 'pulado', 'atendido', 'saiu');--> statement-breakpoint
CREATE TYPE "public"."situacao_extra_atendimento" AS ENUM('pendente', 'autorizado', 'recusado');--> statement-breakpoint
CREATE TYPE "public"."situacao_fila_espera" AS ENUM('aguardando', 'chamado', 'atendido', 'pulado', 'saiu');--> statement-breakpoint
CREATE TYPE "public"."situacao_oferta_atendimento" AS ENUM('pendente', 'aceita', 'recusada', 'substituida');--> statement-breakpoint
CREATE TYPE "public"."tipo_oferta_atendimento" AS ENUM('antecipar', 'trocar_profissional');--> statement-breakpoint
ALTER TYPE "public"."evento_agendamento" ADD VALUE 'chegou';--> statement-breakpoint
ALTER TYPE "public"."evento_agendamento" ADD VALUE 'iniciado';--> statement-breakpoint
ALTER TYPE "public"."evento_agendamento" ADD VALUE 'servico_extra';--> statement-breakpoint
ALTER TYPE "public"."evento_agendamento" ADD VALUE 'profissional_trocado';--> statement-breakpoint
ALTER TYPE "public"."evento_agendamento" ADD VALUE 'risco_aceito';--> statement-breakpoint
ALTER TYPE "public"."tipo_notificacao" ADD VALUE 'agendamento_resposta_pedida';--> statement-breakpoint
ALTER TYPE "public"."tipo_notificacao" ADD VALUE 'agendamento_atraso';--> statement-breakpoint
ALTER TYPE "public"."tipo_notificacao" ADD VALUE 'fila_chamada';--> statement-breakpoint
CREATE TABLE "entradas_fila_espera" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"agenda_id" uuid NOT NULL,
	"cliente_identidade_id" uuid NOT NULL,
	"servico_oferecido_id" uuid NOT NULL,
	"servico_nome" text NOT NULL,
	"vinculo_desejado_id" uuid,
	"situacao" "situacao_fila_espera" DEFAULT 'aguardando' NOT NULL,
	"chamado_em" timestamp with time zone,
	"agendamento_id" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"encerrado_em" timestamp with time zone,
	CONSTRAINT "entradas_fila_espera_encerramento_coerente" CHECK (("entradas_fila_espera"."situacao" in ('aguardando', 'chamado')) = ("entradas_fila_espera"."encerrado_em" is null))
);
--> statement-breakpoint
CREATE TABLE "eventos_fila_espera" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"entrada_id" uuid NOT NULL,
	"evento" "evento_fila_espera" NOT NULL,
	"autor_papel" "papel_no_agendamento" NOT NULL,
	"operador_usuario_id" text,
	"vinculo_anterior_id" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "observacoes_atendimento" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"agendamento_id" uuid NOT NULL,
	"texto" text NOT NULL,
	"autor_papel" "papel_no_agendamento" NOT NULL,
	"operador_usuario_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "observacoes_atendimento_texto_valido" CHECK (char_length("observacoes_atendimento"."texto") between 1 and 500 and "observacoes_atendimento"."texto" = btrim("observacoes_atendimento"."texto"))
);
--> statement-breakpoint
CREATE TABLE "ofertas_atendimento" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"agendamento_id" uuid NOT NULL,
	"tipo" "tipo_oferta_atendimento" NOT NULL,
	"novo_inicio" timestamp with time zone,
	"vinculo_destino_id" uuid,
	"situacao" "situacao_oferta_atendimento" DEFAULT 'pendente' NOT NULL,
	"autor_papel" "papel_no_agendamento" NOT NULL,
	"autor_identidade_id" uuid NOT NULL,
	"operador_usuario_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"respondida_em" timestamp with time zone,
	CONSTRAINT "ofertas_atendimento_alvo_coerente" CHECK (case "ofertas_atendimento"."tipo"::text when 'antecipar' then "ofertas_atendimento"."novo_inicio" is not null and "ofertas_atendimento"."vinculo_destino_id" is null else "ofertas_atendimento"."vinculo_destino_id" is not null and "ofertas_atendimento"."novo_inicio" is null end)
);
--> statement-breakpoint
CREATE TABLE "servicos_extras_atendimento" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"agendamento_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"preco_centavos" integer NOT NULL,
	"duracao_minutos" integer NOT NULL,
	"situacao" "situacao_extra_atendimento" DEFAULT 'pendente' NOT NULL,
	"autorizacao" "autorizacao_extra_atendimento",
	"autor_papel" "papel_no_agendamento" NOT NULL,
	"operador_usuario_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"respondido_em" timestamp with time zone,
	CONSTRAINT "servicos_extras_atendimento_preco_positivo" CHECK ("servicos_extras_atendimento"."preco_centavos" > 0),
	CONSTRAINT "servicos_extras_atendimento_duracao_valida" CHECK ("servicos_extras_atendimento"."duracao_minutos" between 5 and 720),
	CONSTRAINT "servicos_extras_atendimento_nome_valido" CHECK (char_length("servicos_extras_atendimento"."nome") between 1 and 60),
	CONSTRAINT "servicos_extras_atendimento_autorizacao_coerente" CHECK (("servicos_extras_atendimento"."situacao"::text = 'autorizado') = ("servicos_extras_atendimento"."autorizacao" is not null))
);
--> statement-breakpoint
ALTER TABLE "agendamentos" DROP CONSTRAINT "agendamentos_duracao_coerente";--> statement-breakpoint
ALTER TABLE "notificacoes" DROP CONSTRAINT "notificacoes_um_assunto";--> statement-breakpoint
ALTER TABLE "bloqueios_agenda" ADD COLUMN "extraordinario" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bloqueios_agenda" ADD COLUMN "vinculo_id" uuid;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "motivo_cancelamento" text;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "chegada_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "chegada_por" "papel_no_agendamento";--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "inicio_real_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "inicio_real_por" "papel_no_agendamento";--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "conclusao_real_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "nao_compareceu_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "minutos_extras" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "encaixe" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "risco_aceito_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "aceita_outro_profissional" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "profissional_original_id" uuid;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "retorno_de_id" uuid;--> statement-breakpoint
ALTER TABLE "historico_agendamento" ADD COLUMN "detalhe" text;--> statement-breakpoint
ALTER TABLE "notificacoes" ADD COLUMN "fila_id" uuid;--> statement-breakpoint
ALTER TABLE "entradas_fila_espera" ADD CONSTRAINT "entradas_fila_espera_agenda_id_agendas_id_fk" FOREIGN KEY ("agenda_id") REFERENCES "public"."agendas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entradas_fila_espera" ADD CONSTRAINT "entradas_fila_espera_cliente_identidade_id_identidades_id_fk" FOREIGN KEY ("cliente_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entradas_fila_espera" ADD CONSTRAINT "entradas_fila_espera_servico_oferecido_id_servicos_oferecidos_id_fk" FOREIGN KEY ("servico_oferecido_id") REFERENCES "public"."servicos_oferecidos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entradas_fila_espera" ADD CONSTRAINT "entradas_fila_espera_vinculo_desejado_id_vinculos_profissionais_id_fk" FOREIGN KEY ("vinculo_desejado_id") REFERENCES "public"."vinculos_profissionais"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entradas_fila_espera" ADD CONSTRAINT "entradas_fila_espera_agendamento_id_agendamentos_id_fk" FOREIGN KEY ("agendamento_id") REFERENCES "public"."agendamentos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos_fila_espera" ADD CONSTRAINT "eventos_fila_espera_entrada_id_entradas_fila_espera_id_fk" FOREIGN KEY ("entrada_id") REFERENCES "public"."entradas_fila_espera"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos_fila_espera" ADD CONSTRAINT "eventos_fila_espera_operador_usuario_id_users_id_fk" FOREIGN KEY ("operador_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos_fila_espera" ADD CONSTRAINT "eventos_fila_espera_vinculo_anterior_id_vinculos_profissionais_id_fk" FOREIGN KEY ("vinculo_anterior_id") REFERENCES "public"."vinculos_profissionais"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observacoes_atendimento" ADD CONSTRAINT "observacoes_atendimento_agendamento_id_agendamentos_id_fk" FOREIGN KEY ("agendamento_id") REFERENCES "public"."agendamentos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observacoes_atendimento" ADD CONSTRAINT "observacoes_atendimento_operador_usuario_id_users_id_fk" FOREIGN KEY ("operador_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ofertas_atendimento" ADD CONSTRAINT "ofertas_atendimento_agendamento_id_agendamentos_id_fk" FOREIGN KEY ("agendamento_id") REFERENCES "public"."agendamentos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ofertas_atendimento" ADD CONSTRAINT "ofertas_atendimento_vinculo_destino_id_vinculos_profissionais_id_fk" FOREIGN KEY ("vinculo_destino_id") REFERENCES "public"."vinculos_profissionais"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ofertas_atendimento" ADD CONSTRAINT "ofertas_atendimento_autor_identidade_id_identidades_id_fk" FOREIGN KEY ("autor_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ofertas_atendimento" ADD CONSTRAINT "ofertas_atendimento_operador_usuario_id_users_id_fk" FOREIGN KEY ("operador_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servicos_extras_atendimento" ADD CONSTRAINT "servicos_extras_atendimento_agendamento_id_agendamentos_id_fk" FOREIGN KEY ("agendamento_id") REFERENCES "public"."agendamentos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servicos_extras_atendimento" ADD CONSTRAINT "servicos_extras_atendimento_operador_usuario_id_users_id_fk" FOREIGN KEY ("operador_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "entradas_fila_espera_uma_em_aberto" ON "entradas_fila_espera" USING btree ("agenda_id","cliente_identidade_id") WHERE "entradas_fila_espera"."situacao" in ('aguardando', 'chamado');--> statement-breakpoint
CREATE INDEX "entradas_fila_espera_painel_idx" ON "entradas_fila_espera" USING btree ("agenda_id","id") WHERE "entradas_fila_espera"."situacao" in ('aguardando', 'chamado');--> statement-breakpoint
CREATE INDEX "entradas_fila_espera_cliente_idx" ON "entradas_fila_espera" USING btree ("cliente_identidade_id","situacao");--> statement-breakpoint
CREATE INDEX "eventos_fila_espera_entrada_idx" ON "eventos_fila_espera" USING btree ("entrada_id","id");--> statement-breakpoint
CREATE INDEX "observacoes_atendimento_agendamento_idx" ON "observacoes_atendimento" USING btree ("agendamento_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "ofertas_atendimento_uma_pendente" ON "ofertas_atendimento" USING btree ("agendamento_id") WHERE "ofertas_atendimento"."situacao" = 'pendente';--> statement-breakpoint
CREATE INDEX "servicos_extras_atendimento_agendamento_idx" ON "servicos_extras_atendimento" USING btree ("agendamento_id");--> statement-breakpoint
ALTER TABLE "bloqueios_agenda" ADD CONSTRAINT "bloqueios_agenda_vinculo_id_vinculos_profissionais_id_fk" FOREIGN KEY ("vinculo_id") REFERENCES "public"."vinculos_profissionais"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_profissional_original_id_identidades_id_fk" FOREIGN KEY ("profissional_original_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_retorno_de_id_agendamentos_id_fk" FOREIGN KEY ("retorno_de_id") REFERENCES "public"."agendamentos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_fila_id_entradas_fila_espera_id_fk" FOREIGN KEY ("fila_id") REFERENCES "public"."entradas_fila_espera"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "notificacoes_ocorrencia_fila_unica" ON "notificacoes" USING btree ("identidade_id","fila_id","chave") WHERE "notificacoes"."fila_id" is not null;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_operacao_coerente" CHECK (("agendamentos"."chegada_em" is null) = ("agendamentos"."chegada_por" is null) and ("agendamentos"."inicio_real_em" is null) = ("agendamentos"."inicio_real_por" is null)
        and ("agendamentos"."conclusao_real_em" is null or "agendamentos"."status"::text = 'concluido')
        and ("agendamentos"."nao_compareceu_em" is null or "agendamentos"."status"::text = 'nao_compareceu')
        and ("agendamentos"."motivo_cancelamento" is null or "agendamentos"."status"::text = 'cancelado')
        and ("agendamentos"."status"::text <> 'nao_compareceu' or ("agendamentos"."chegada_em" is null and "agendamentos"."inicio_real_em" is null))
        and ("agendamentos"."status"::text <> 'cancelado' or "agendamentos"."inicio_real_em" is null));--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_motivo_cancelamento_valido" CHECK ("agendamentos"."motivo_cancelamento" is null or (char_length("agendamentos"."motivo_cancelamento") between 1 and 200 and "agendamentos"."motivo_cancelamento" = btrim("agendamentos"."motivo_cancelamento")));--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_duracao_coerente" CHECK ("agendamentos"."duracao_minutos" between 5 and 720 and "agendamentos"."minutos_extras" >= 0 and "agendamentos"."fim" = "agendamentos"."inicio" + make_interval(mins => "agendamentos"."duracao_minutos" + "agendamentos"."minutos_extras"));--> statement-breakpoint
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_um_assunto" CHECK (num_nonnulls("notificacoes"."agendamento_id", "notificacoes"."vinculo_id", "notificacoes"."fila_id") = 1);--> statement-breakpoint
-- ===== Manual (0073): o que o drizzle-kit não gera =====
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_fila_do_tipo" CHECK (("fila_id" IS NOT NULL) = ("tipo"::text = 'fila_chamada'));--> statement-breakpoint

-- CONFLITO (0067), com a operação: o tempo ocupado de um atendimento que já acabou termina quando ele acabou
-- (concluído mais cedo ou falta marcada liberam o resto), e quem aceitou o risco do encaixe só precisa do
-- INÍCIO livre. Quem marca depois enxerga a reserva inteira dele. Mesmo erro, mesma trava, mesma constraint.
CREATE OR REPLACE FUNCTION public.agendamentos_sem_conflito() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  intervalo interval;
BEGIN
  IF NEW.status = 'cancelado' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status <> 'cancelado' AND NEW.inicio = OLD.inicio AND NEW.fim = OLD.fim AND NEW.agenda_id = OLD.agenda_id THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.agendas WHERE id = NEW.agenda_id FOR UPDATE;
  intervalo := make_interval(mins => coalesce((SELECT c.intervalo_minutos FROM public.configuracoes_agenda c WHERE c.agenda_id = NEW.agenda_id), 0));
  IF EXISTS (
    SELECT 1 FROM public.agendamentos a
     WHERE a.agenda_id = NEW.agenda_id
       AND a.id <> NEW.id
       AND a.status <> 'cancelado'
       AND NEW.inicio < least(a.fim, coalesce(a.conclusao_real_em, a.nao_compareceu_em, a.fim)) + intervalo
       AND CASE WHEN NEW.risco_aceito_em IS NOT NULL THEN a.inicio <= NEW.inicio ELSE a.inicio < NEW.fim + intervalo END
  ) THEN
    RAISE EXCEPTION 'Horário em conflito com outro agendamento do profissional.'
      USING ERRCODE = 'exclusion_violation', CONSTRAINT = 'agendamentos_sem_conflito';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

-- O contratado não muda (0072) — exceto a TROCA de profissional na mesma empresa, antes de iniciar. Os fatos da
-- operação só são gravados uma vez e só enquanto o atendimento está em aberto.
CREATE OR REPLACE FUNCTION public.agendamentos_alteracao_valida() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_troca boolean := NEW.agenda_id IS DISTINCT FROM OLD.agenda_id OR NEW.vinculo_id IS DISTINCT FROM OLD.vinculo_id OR NEW.servico_vinculo_id IS DISTINCT FROM OLD.servico_vinculo_id;
BEGIN
  IF v_troca AND (OLD.vinculo_id IS NULL OR NEW.vinculo_id IS NULL OR OLD.status <> 'confirmado' OR OLD.inicio_real_em IS NOT NULL) THEN
    RAISE EXCEPTION 'Só atendimento pela empresa, ainda não iniciado, troca de profissional.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_alteracao_valida';
  END IF;
  IF NEW.perfil_id IS DISTINCT FROM OLD.perfil_id
     OR NEW.servico_oferecido_id IS DISTINCT FROM OLD.servico_oferecido_id
     OR NEW.cliente_identidade_id IS DISTINCT FROM OLD.cliente_identidade_id
     OR NEW.servico_nome IS DISTINCT FROM OLD.servico_nome
     OR NEW.atividade_nome IS DISTINCT FROM OLD.atividade_nome
     OR NEW.preco_centavos IS DISTINCT FROM OLD.preco_centavos
     OR NEW.duracao_minutos IS DISTINCT FROM OLD.duracao_minutos
     OR NEW.fuso_horario IS DISTINCT FROM OLD.fuso_horario
     OR NEW.observacao IS DISTINCT FROM OLD.observacao
     OR NEW.antecedencia_alteracao_cliente_minutos IS DISTINCT FROM OLD.antecedencia_alteracao_cliente_minutos
     OR NEW.id_cliente IS DISTINCT FROM OLD.id_cliente
     OR NEW.encaixe IS DISTINCT FROM OLD.encaixe
     OR NEW.retorno_de_id IS DISTINCT FROM OLD.retorno_de_id
     OR NEW.minutos_extras < OLD.minutos_extras
     OR NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
    RAISE EXCEPTION 'O que foi contratado no agendamento não muda.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_alteracao_valida';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NOT (OLD.status = 'confirmado' AND NEW.status IN ('cancelado', 'concluido', 'nao_compareceu')) THEN
    RAISE EXCEPTION 'Transição de status inválida: % → %.', OLD.status, NEW.status
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_alteracao_valida';
  END IF;
  IF (NEW.inicio IS DISTINCT FROM OLD.inicio OR NEW.fim IS DISTINCT FROM OLD.fim) AND OLD.status <> 'confirmado' THEN
    RAISE EXCEPTION 'Só agendamento confirmado muda de horário.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_alteracao_valida';
  END IF;
  IF NEW.inicio IS DISTINCT FROM OLD.inicio AND OLD.inicio_real_em IS NOT NULL THEN
    RAISE EXCEPTION 'Atendimento já iniciado não muda de início.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_alteracao_valida';
  END IF;
  IF (OLD.chegada_em IS NOT NULL AND NEW.chegada_em IS DISTINCT FROM OLD.chegada_em)
     OR (OLD.inicio_real_em IS NOT NULL AND NEW.inicio_real_em IS DISTINCT FROM OLD.inicio_real_em)
     OR (OLD.conclusao_real_em IS NOT NULL AND NEW.conclusao_real_em IS DISTINCT FROM OLD.conclusao_real_em)
     OR (OLD.profissional_original_id IS NOT NULL AND NEW.profissional_original_id IS DISTINCT FROM OLD.profissional_original_id)
     OR (OLD.status <> 'confirmado' AND (NEW.chegada_em IS DISTINCT FROM OLD.chegada_em OR NEW.inicio_real_em IS DISTINCT FROM OLD.inicio_real_em)) THEN
    RAISE EXCEPTION 'Os fatos do atendimento só são registrados uma vez, com ele em aberto.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_alteracao_valida';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

-- Pela empresa (0072): agora também na TROCA de profissional — o destino precisa de vínculo ativo, oferta vigente
-- e a agenda física da pessoa, e o vínculo é da MESMA empresa.
CREATE OR REPLACE FUNCTION public.agendamentos_do_vinculo() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_status text;
  v_vigente uuid;
  v_profissional uuid;
  v_empresa uuid;
BEGIN
  IF NEW.vinculo_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.vinculo_id IS NOT DISTINCT FROM OLD.vinculo_id AND NEW.servico_vinculo_id IS NOT DISTINCT FROM OLD.servico_vinculo_id AND NEW.agenda_id IS NOT DISTINCT FROM OLD.agenda_id THEN
    RETURN NEW;
  END IF;
  SELECT v.status::text, v.proposta_vigente_id, v.profissional_identidade_id, v.empresa_id INTO v_status, v_vigente, v_profissional, v_empresa
  FROM public.vinculos_profissionais v WHERE v.id = NEW.vinculo_id FOR SHARE;
  IF v_status IS DISTINCT FROM 'ativo' THEN
    RAISE EXCEPTION 'O vínculo não está ativo: não recebe agendamentos.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_do_vinculo';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.servicos_proposta_vinculo s WHERE s.id = NEW.servico_vinculo_id AND s.proposta_id = v_vigente) THEN
    RAISE EXCEPTION 'A oferta não é das condições vigentes do vínculo.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_do_vinculo';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.agendas a WHERE a.id = NEW.agenda_id AND a.identidade_id = v_profissional) THEN
    RAISE EXCEPTION 'Agendamento pela empresa fica na agenda do próprio profissional.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_do_vinculo';
  END IF;
  IF TG_OP = 'UPDATE' AND NOT EXISTS (SELECT 1 FROM public.vinculos_profissionais v WHERE v.id = OLD.vinculo_id AND v.empresa_id = v_empresa) THEN
    RAISE EXCEPTION 'A troca de profissional é dentro da mesma empresa.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_do_vinculo';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER agendamentos_do_vinculo ON public.agendamentos;--> statement-breakpoint
CREATE TRIGGER agendamentos_do_vinculo
  BEFORE INSERT OR UPDATE OF vinculo_id, servico_vinculo_id, agenda_id ON public.agendamentos
  FOR EACH ROW EXECUTE FUNCTION public.agendamentos_do_vinculo();--> statement-breakpoint

-- Observações e eventos da fila: só acréscimo (a linha pode sumir só em cascata, junto com o dono).
CREATE FUNCTION public.operacao_somente_acrescimo() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Registro da operação não muda.'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'operacao_somente_acrescimo';
END;
$$;--> statement-breakpoint
CREATE TRIGGER observacoes_atendimento_somente_acrescimo BEFORE UPDATE ON public.observacoes_atendimento
  FOR EACH ROW EXECUTE FUNCTION public.operacao_somente_acrescimo();--> statement-breakpoint
CREATE TRIGGER eventos_fila_espera_somente_acrescimo BEFORE UPDATE ON public.eventos_fila_espera
  FOR EACH ROW EXECUTE FUNCTION public.operacao_somente_acrescimo();
