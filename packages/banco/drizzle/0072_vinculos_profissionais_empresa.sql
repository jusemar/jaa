CREATE TYPE "public"."lado_vinculo" AS ENUM('empresa', 'profissional');--> statement-breakpoint
CREATE TYPE "public"."modelo_vinculo" AS ENUM('empresa', 'profissional', 'negociado');--> statement-breakpoint
CREATE TYPE "public"."status_proposta_vinculo" AS ENUM('pendente', 'aceita', 'recusada', 'substituida', 'retirada');--> statement-breakpoint
CREATE TYPE "public"."status_vinculo_profissional" AS ENUM('em_negociacao', 'ativo', 'recusado', 'cancelado', 'encerrado');--> statement-breakpoint
ALTER TYPE "public"."papel_no_agendamento" ADD VALUE 'empresa';--> statement-breakpoint
ALTER TYPE "public"."tipo_notificacao" ADD VALUE 'vinculo_proposta';--> statement-breakpoint
ALTER TYPE "public"."tipo_notificacao" ADD VALUE 'vinculo_aceito';--> statement-breakpoint
ALTER TYPE "public"."tipo_notificacao" ADD VALUE 'vinculo_recusado';--> statement-breakpoint
ALTER TYPE "public"."tipo_notificacao" ADD VALUE 'vinculo_encerrado';--> statement-breakpoint
CREATE TABLE "periodos_proposta_vinculo" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"proposta_id" uuid NOT NULL,
	"dia_semana" smallint NOT NULL,
	"inicio" time NOT NULL,
	"fim" time NOT NULL,
	CONSTRAINT "periodos_proposta_vinculo_dia_valido" CHECK ("periodos_proposta_vinculo"."dia_semana" between 1 and 7),
	CONSTRAINT "periodos_proposta_vinculo_inicio_antes_do_fim" CHECK ("periodos_proposta_vinculo"."inicio" < "periodos_proposta_vinculo"."fim"),
	CONSTRAINT "periodos_proposta_vinculo_fim_ate_24h" CHECK ("periodos_proposta_vinculo"."fim" <= '24:00'::time),
	CONSTRAINT "periodos_proposta_vinculo_minutos_inteiros" CHECK (extract(second from "periodos_proposta_vinculo"."inicio") = 0 and extract(second from "periodos_proposta_vinculo"."fim") = 0)
);
--> statement-breakpoint
CREATE TABLE "propostas_vinculo" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"vinculo_id" uuid NOT NULL,
	"versao" integer NOT NULL,
	"autor_lado" "lado_vinculo" NOT NULL,
	"autor_identidade_id" uuid NOT NULL,
	"operador_usuario_id" text,
	"modelo" "modelo_vinculo" NOT NULL,
	"mensagem" text,
	"status" "status_proposta_vinculo" DEFAULT 'pendente' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"respondida_em" timestamp with time zone,
	"respondida_por_lado" "lado_vinculo",
	"respondida_por_identidade_id" uuid,
	"respondida_por_usuario_id" text,
	"vigente_desde" timestamp with time zone,
	CONSTRAINT "propostas_vinculo_versao_valida" CHECK ("propostas_vinculo"."versao" >= 1),
	CONSTRAINT "propostas_vinculo_modelo_do_autor" CHECK ("propostas_vinculo"."modelo"::text = 'negociado' or "propostas_vinculo"."modelo"::text = "propostas_vinculo"."autor_lado"::text),
	CONSTRAINT "propostas_vinculo_resposta_coerente" CHECK (case "propostas_vinculo"."status"::text
        when 'pendente' then "propostas_vinculo"."respondida_em" is null and "propostas_vinculo"."respondida_por_lado" is null and "propostas_vinculo"."vigente_desde" is null
        when 'aceita' then "propostas_vinculo"."respondida_em" is not null and "propostas_vinculo"."respondida_por_lado" is not null and "propostas_vinculo"."respondida_por_lado"::text <> "propostas_vinculo"."autor_lado"::text and "propostas_vinculo"."vigente_desde" is not null
        when 'recusada' then "propostas_vinculo"."respondida_em" is not null and "propostas_vinculo"."respondida_por_lado" is not null and "propostas_vinculo"."respondida_por_lado"::text <> "propostas_vinculo"."autor_lado"::text and "propostas_vinculo"."vigente_desde" is null
        when 'retirada' then "propostas_vinculo"."respondida_em" is not null and "propostas_vinculo"."respondida_por_lado"::text = "propostas_vinculo"."autor_lado"::text and "propostas_vinculo"."vigente_desde" is null
        else "propostas_vinculo"."respondida_em" is not null and "propostas_vinculo"."respondida_por_lado" is not null and "propostas_vinculo"."vigente_desde" is null
      end),
	CONSTRAINT "propostas_vinculo_mensagem_valida" CHECK ("propostas_vinculo"."mensagem" is null or (char_length("propostas_vinculo"."mensagem") between 1 and 500 and "propostas_vinculo"."mensagem" = btrim("propostas_vinculo"."mensagem")))
);
--> statement-breakpoint
CREATE TABLE "servicos_proposta_vinculo" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"proposta_id" uuid NOT NULL,
	"vinculo_id" uuid NOT NULL,
	"servico_oferecido_id" uuid NOT NULL,
	"servico_agenda_id" uuid NOT NULL,
	"origem" "lado_vinculo" NOT NULL,
	"preco_centavos" integer NOT NULL,
	"duracao_minutos" integer NOT NULL,
	CONSTRAINT "servicos_proposta_vinculo_preco_positivo" CHECK ("servicos_proposta_vinculo"."preco_centavos" > 0),
	CONSTRAINT "servicos_proposta_vinculo_duracao_valida" CHECK ("servicos_proposta_vinculo"."duracao_minutos" between 5 and 720)
);
--> statement-breakpoint
CREATE TABLE "vinculos_profissionais" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"profissional_identidade_id" uuid NOT NULL,
	"profissional_identidade_tipo" "tipo_identidade" DEFAULT 'pessoal' NOT NULL,
	"status" "status_vinculo_profissional" DEFAULT 'em_negociacao' NOT NULL,
	"proposta_vigente_id" uuid,
	"convidado_por_usuario_id" text,
	"ativado_em" timestamp with time zone,
	"finalizado_em" timestamp with time zone,
	"finalizado_por" "lado_vinculo",
	"finalizado_por_usuario_id" text,
	"motivo" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vinculos_profissionais_somente_pessoal" CHECK ("vinculos_profissionais"."profissional_identidade_tipo"::text = 'pessoal'),
	CONSTRAINT "vinculos_profissionais_estado_coerente" CHECK (case "vinculos_profissionais"."status"::text
        when 'em_negociacao' then "vinculos_profissionais"."proposta_vigente_id" is null and "vinculos_profissionais"."ativado_em" is null and "vinculos_profissionais"."finalizado_em" is null and "vinculos_profissionais"."finalizado_por" is null
        when 'ativo' then "vinculos_profissionais"."proposta_vigente_id" is not null and "vinculos_profissionais"."ativado_em" is not null and "vinculos_profissionais"."finalizado_em" is null and "vinculos_profissionais"."finalizado_por" is null
        when 'encerrado' then "vinculos_profissionais"."proposta_vigente_id" is not null and "vinculos_profissionais"."ativado_em" is not null and "vinculos_profissionais"."finalizado_em" is not null and "vinculos_profissionais"."finalizado_por" is not null
        else "vinculos_profissionais"."proposta_vigente_id" is null and "vinculos_profissionais"."ativado_em" is null and "vinculos_profissionais"."finalizado_em" is not null and "vinculos_profissionais"."finalizado_por" is not null
      end),
	CONSTRAINT "vinculos_profissionais_motivo_valido" CHECK ("vinculos_profissionais"."motivo" is null or (char_length("vinculos_profissionais"."motivo") between 1 and 200 and "vinculos_profissionais"."motivo" = btrim("vinculos_profissionais"."motivo")))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "periodos_proposta_vinculo_inicio_unico" ON "periodos_proposta_vinculo" USING btree ("proposta_id","dia_semana","inicio");--> statement-breakpoint
CREATE UNIQUE INDEX "propostas_vinculo_versao_unica" ON "propostas_vinculo" USING btree ("vinculo_id","versao");--> statement-breakpoint
CREATE UNIQUE INDEX "propostas_vinculo_uma_pendente" ON "propostas_vinculo" USING btree ("vinculo_id") WHERE "propostas_vinculo"."status" = 'pendente';--> statement-breakpoint
CREATE UNIQUE INDEX "propostas_vinculo_id_vinculo_unico" ON "propostas_vinculo" USING btree ("id","vinculo_id");--> statement-breakpoint
CREATE UNIQUE INDEX "servicos_proposta_vinculo_servico_unico" ON "servicos_proposta_vinculo" USING btree ("proposta_id","servico_oferecido_id");--> statement-breakpoint
CREATE UNIQUE INDEX "servicos_proposta_vinculo_id_vinculo_unico" ON "servicos_proposta_vinculo" USING btree ("id","vinculo_id");--> statement-breakpoint
CREATE INDEX "servicos_proposta_vinculo_servico_idx" ON "servicos_proposta_vinculo" USING btree ("servico_oferecido_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vinculos_profissionais_em_aberto_unico" ON "vinculos_profissionais" USING btree ("empresa_id","profissional_identidade_id") WHERE "vinculos_profissionais"."status" in ('em_negociacao', 'ativo');--> statement-breakpoint
CREATE INDEX "vinculos_profissionais_profissional_idx" ON "vinculos_profissionais" USING btree ("profissional_identidade_id","status");--> statement-breakpoint
CREATE INDEX "vinculos_profissionais_empresa_idx" ON "vinculos_profissionais" USING btree ("empresa_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "vinculos_profissionais_id_empresa_unico" ON "vinculos_profissionais" USING btree ("id","empresa_id");--> statement-breakpoint
ALTER TABLE "agendamentos" ALTER COLUMN "servico_oferecido_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "notificacoes" ALTER COLUMN "agendamento_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "vinculo_id" uuid;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "servico_vinculo_id" uuid;--> statement-breakpoint
ALTER TABLE "notificacoes" ADD COLUMN "vinculo_id" uuid;--> statement-breakpoint
ALTER TABLE "periodos_proposta_vinculo" ADD CONSTRAINT "periodos_proposta_vinculo_proposta_id_propostas_vinculo_id_fk" FOREIGN KEY ("proposta_id") REFERENCES "public"."propostas_vinculo"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "propostas_vinculo" ADD CONSTRAINT "propostas_vinculo_vinculo_id_vinculos_profissionais_id_fk" FOREIGN KEY ("vinculo_id") REFERENCES "public"."vinculos_profissionais"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "propostas_vinculo" ADD CONSTRAINT "propostas_vinculo_autor_identidade_id_identidades_id_fk" FOREIGN KEY ("autor_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "propostas_vinculo" ADD CONSTRAINT "propostas_vinculo_operador_usuario_id_users_id_fk" FOREIGN KEY ("operador_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "propostas_vinculo" ADD CONSTRAINT "propostas_vinculo_respondida_por_identidade_id_identidades_id_fk" FOREIGN KEY ("respondida_por_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "propostas_vinculo" ADD CONSTRAINT "propostas_vinculo_respondida_por_usuario_id_users_id_fk" FOREIGN KEY ("respondida_por_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servicos_proposta_vinculo" ADD CONSTRAINT "servicos_proposta_vinculo_proposta_fk" FOREIGN KEY ("proposta_id","vinculo_id") REFERENCES "public"."propostas_vinculo"("id","vinculo_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servicos_proposta_vinculo" ADD CONSTRAINT "servicos_proposta_vinculo_servico_fk" FOREIGN KEY ("servico_oferecido_id","servico_agenda_id") REFERENCES "public"."servicos_oferecidos"("id","agenda_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vinculos_profissionais" ADD CONSTRAINT "vinculos_profissionais_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vinculos_profissionais" ADD CONSTRAINT "vinculos_profissionais_proposta_vigente_id_propostas_vinculo_id_fk" FOREIGN KEY ("proposta_vigente_id") REFERENCES "public"."propostas_vinculo"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vinculos_profissionais" ADD CONSTRAINT "vinculos_profissionais_convidado_por_usuario_id_users_id_fk" FOREIGN KEY ("convidado_por_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vinculos_profissionais" ADD CONSTRAINT "vinculos_profissionais_finalizado_por_usuario_id_users_id_fk" FOREIGN KEY ("finalizado_por_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vinculos_profissionais" ADD CONSTRAINT "vinculos_profissionais_identidade_pessoal_fk" FOREIGN KEY ("profissional_identidade_id","profissional_identidade_tipo") REFERENCES "public"."identidades"("id","tipo") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_vinculo_id_vinculos_profissionais_id_fk" FOREIGN KEY ("vinculo_id") REFERENCES "public"."vinculos_profissionais"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_oferta_do_vinculo_fk" FOREIGN KEY ("servico_vinculo_id","vinculo_id") REFERENCES "public"."servicos_proposta_vinculo"("id","vinculo_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_vinculo_id_vinculos_profissionais_id_fk" FOREIGN KEY ("vinculo_id") REFERENCES "public"."vinculos_profissionais"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agendamentos_vinculo_inicio_idx" ON "agendamentos" USING btree ("vinculo_id","inicio") WHERE "agendamentos"."vinculo_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "notificacoes_ocorrencia_vinculo_unica" ON "notificacoes" USING btree ("identidade_id","vinculo_id","chave") WHERE "notificacoes"."vinculo_id" is not null;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_origem_do_servico" CHECK (("agendamentos"."servico_vinculo_id" is null) = ("agendamentos"."vinculo_id" is null) and ("agendamentos"."servico_oferecido_id" is null) <> ("agendamentos"."servico_vinculo_id" is null));--> statement-breakpoint
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_um_assunto" CHECK (("notificacoes"."agendamento_id" is null) <> ("notificacoes"."vinculo_id" is null));--> statement-breakpoint
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_tipo_do_assunto" CHECK (("notificacoes"."vinculo_id" is not null) = ("notificacoes"."tipo"::text in ('vinculo_proposta', 'vinculo_aceito', 'vinculo_recusado', 'vinculo_encerrado')));--> statement-breakpoint
-- ===== Manual (0072): o que o drizzle-kit não gera =====
-- A proposta VIGENTE é do MESMO vínculo (FK composta; fica fora do schema do Drizzle por ser circular).
ALTER TABLE "vinculos_profissionais" ADD CONSTRAINT "vinculos_profissionais_vigente_do_vinculo_fk" FOREIGN KEY ("proposta_vigente_id","id") REFERENCES "public"."propostas_vinculo"("id","vinculo_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint

-- VÍNCULO: nunca é apagado; empresa e pessoa não mudam; transições só para frente; a vigente é sempre ACEITA.
CREATE FUNCTION public.vinculos_profissionais_alteracao_valida() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Vínculo não é apagado: encerre-o.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'vinculos_profissionais_alteracao_valida';
  END IF;
  IF NEW.empresa_id IS DISTINCT FROM OLD.empresa_id OR NEW.profissional_identidade_id IS DISTINCT FROM OLD.profissional_identidade_id OR NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
    RAISE EXCEPTION 'As partes do vínculo não mudam.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'vinculos_profissionais_alteracao_valida';
  END IF;
  IF NEW.status::text IS DISTINCT FROM OLD.status::text AND NOT (
       (OLD.status::text = 'em_negociacao' AND NEW.status::text IN ('ativo', 'recusado', 'cancelado'))
    OR (OLD.status::text = 'ativo' AND NEW.status::text = 'encerrado')
  ) THEN
    RAISE EXCEPTION 'Transição de vínculo inválida: % → %.', OLD.status, NEW.status
      USING ERRCODE = 'check_violation', CONSTRAINT = 'vinculos_profissionais_alteracao_valida';
  END IF;
  IF OLD.status::text NOT IN ('em_negociacao', 'ativo') AND (NEW.proposta_vigente_id IS DISTINCT FROM OLD.proposta_vigente_id OR NEW.finalizado_em IS DISTINCT FROM OLD.finalizado_em OR NEW.motivo IS DISTINCT FROM OLD.motivo) THEN
    RAISE EXCEPTION 'Vínculo finalizado não muda.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'vinculos_profissionais_alteracao_valida';
  END IF;
  IF NEW.proposta_vigente_id IS NOT NULL AND NEW.proposta_vigente_id IS DISTINCT FROM OLD.proposta_vigente_id
     AND NOT EXISTS (SELECT 1 FROM public.propostas_vinculo p WHERE p.id = NEW.proposta_vigente_id AND p.status::text = 'aceita') THEN
    RAISE EXCEPTION 'Só proposta ACEITA vale como condição do vínculo.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'vinculos_profissionais_alteracao_valida';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER vinculos_profissionais_alteracao_valida
  BEFORE UPDATE OR DELETE ON public.vinculos_profissionais
  FOR EACH ROW EXECUTE FUNCTION public.vinculos_profissionais_alteracao_valida();--> statement-breakpoint

-- PROPOSTA: conteúdo imutável; só a RESPOSTA (uma vez, a partir de pendente). Nunca apagada.
CREATE FUNCTION public.propostas_vinculo_alteracao_valida() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Proposta de vínculo não é apagada.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'propostas_vinculo_alteracao_valida';
  END IF;
  IF NEW.vinculo_id IS DISTINCT FROM OLD.vinculo_id OR NEW.versao IS DISTINCT FROM OLD.versao OR NEW.autor_lado IS DISTINCT FROM OLD.autor_lado
     OR NEW.autor_identidade_id IS DISTINCT FROM OLD.autor_identidade_id OR NEW.operador_usuario_id IS DISTINCT FROM OLD.operador_usuario_id
     OR NEW.modelo IS DISTINCT FROM OLD.modelo OR NEW.mensagem IS DISTINCT FROM OLD.mensagem OR NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
    RAISE EXCEPTION 'O que foi proposto não muda: faça uma nova proposta.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'propostas_vinculo_alteracao_valida';
  END IF;
  IF OLD.status::text <> 'pendente' AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.respondida_em IS DISTINCT FROM OLD.respondida_em
     OR NEW.respondida_por_lado IS DISTINCT FROM OLD.respondida_por_lado OR NEW.respondida_por_identidade_id IS DISTINCT FROM OLD.respondida_por_identidade_id
     OR NEW.vigente_desde IS DISTINCT FROM OLD.vigente_desde) THEN
    RAISE EXCEPTION 'Proposta já respondida não muda.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'propostas_vinculo_alteracao_valida';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER propostas_vinculo_alteracao_valida
  BEFORE UPDATE OR DELETE ON public.propostas_vinculo
  FOR EACH ROW EXECUTE FUNCTION public.propostas_vinculo_alteracao_valida();--> statement-breakpoint

-- OFERTAS e GRADE da proposta: entram só enquanto ela está pendente; depois disso, nunca mudam nem somem.
CREATE FUNCTION public.condicoes_proposta_somente_acrescimo() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'As condições de uma proposta não mudam: faça uma nova proposta.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'condicoes_proposta_somente_acrescimo';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.propostas_vinculo p WHERE p.id = NEW.proposta_id AND p.status::text = 'pendente') THEN
    RAISE EXCEPTION 'Só proposta pendente recebe condições.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'condicoes_proposta_somente_acrescimo';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER servicos_proposta_vinculo_somente_acrescimo
  BEFORE INSERT OR UPDATE OR DELETE ON public.servicos_proposta_vinculo
  FOR EACH ROW EXECUTE FUNCTION public.condicoes_proposta_somente_acrescimo();--> statement-breakpoint
CREATE TRIGGER periodos_proposta_vinculo_somente_acrescimo
  BEFORE INSERT OR UPDATE OR DELETE ON public.periodos_proposta_vinculo
  FOR EACH ROW EXECUTE FUNCTION public.condicoes_proposta_somente_acrescimo();--> statement-breakpoint

-- OFERTA: o serviço de base é da agenda da EMPRESA (origem empresa) ou da agenda do PROFISSIONAL (origem
-- profissional) DESTE vínculo, e a origem cabe no modelo da proposta.
CREATE FUNCTION public.servicos_proposta_vinculo_coerente() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_empresa uuid;
  v_profissional uuid;
  v_modelo text;
  v_dono uuid;
BEGIN
  SELECT v.empresa_id, v.profissional_identidade_id, p.modelo::text INTO v_empresa, v_profissional, v_modelo
  FROM public.propostas_vinculo p JOIN public.vinculos_profissionais v ON v.id = p.vinculo_id
  WHERE p.id = NEW.proposta_id;
  SELECT a.identidade_id INTO v_dono FROM public.agendas a WHERE a.id = NEW.servico_agenda_id;
  IF (NEW.origem::text = 'profissional' AND v_dono IS DISTINCT FROM v_profissional)
     OR (NEW.origem::text = 'empresa' AND NOT EXISTS (SELECT 1 FROM public.identidades i WHERE i.id = v_dono AND i.empresa_id = v_empresa)) THEN
    RAISE EXCEPTION 'O serviço da proposta não é da empresa nem do profissional deste vínculo.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'servicos_proposta_vinculo_coerente';
  END IF;
  IF v_modelo <> 'negociado' AND v_modelo <> NEW.origem::text THEN
    RAISE EXCEPTION 'Neste modelo, os serviços são de quem define as condições.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'servicos_proposta_vinculo_coerente';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER servicos_proposta_vinculo_coerente
  BEFORE INSERT ON public.servicos_proposta_vinculo
  FOR EACH ROW EXECUTE FUNCTION public.servicos_proposta_vinculo_coerente();--> statement-breakpoint

-- GRADE: dois períodos do mesmo dia na mesma proposta não se cruzam (encostar pode).
CREATE FUNCTION public.periodos_proposta_vinculo_sem_sobreposicao() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.periodos_proposta_vinculo p
     WHERE p.proposta_id = NEW.proposta_id AND p.dia_semana = NEW.dia_semana AND p.id <> NEW.id
       AND p.inicio < NEW.fim AND NEW.inicio < p.fim
  ) THEN
    RAISE EXCEPTION 'Horários sobrepostos na grade do vínculo.'
      USING ERRCODE = 'exclusion_violation', CONSTRAINT = 'periodos_proposta_vinculo_sem_sobreposicao';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER periodos_proposta_vinculo_sem_sobreposicao
  BEFORE INSERT ON public.periodos_proposta_vinculo
  FOR EACH ROW EXECUTE FUNCTION public.periodos_proposta_vinculo_sem_sobreposicao();--> statement-breakpoint

-- AGENDAMENTO PELA EMPRESA: nasce só com o vínculo ATIVO (trava compartilhada: um encerramento simultâneo
-- espera ou é esperado), com uma oferta da versão VIGENTE e na agenda FÍSICA do profissional — é ela que o
-- trigger de conflito trava, então o horário vale entre todas as empresas e o atendimento próprio.
CREATE FUNCTION public.agendamentos_do_vinculo() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_status text;
  v_vigente uuid;
  v_profissional uuid;
BEGIN
  IF NEW.vinculo_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT v.status::text, v.proposta_vigente_id, v.profissional_identidade_id INTO v_status, v_vigente, v_profissional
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
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER agendamentos_do_vinculo
  BEFORE INSERT ON public.agendamentos
  FOR EACH ROW EXECUTE FUNCTION public.agendamentos_do_vinculo();--> statement-breakpoint

-- O que foi contratado não muda (0066) — agora também a origem pela empresa (vínculo e oferta).
CREATE OR REPLACE FUNCTION public.agendamentos_alteracao_valida() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.perfil_id IS DISTINCT FROM OLD.perfil_id
     OR NEW.agenda_id IS DISTINCT FROM OLD.agenda_id
     OR NEW.servico_oferecido_id IS DISTINCT FROM OLD.servico_oferecido_id
     OR NEW.vinculo_id IS DISTINCT FROM OLD.vinculo_id
     OR NEW.servico_vinculo_id IS DISTINCT FROM OLD.servico_vinculo_id
     OR NEW.cliente_identidade_id IS DISTINCT FROM OLD.cliente_identidade_id
     OR NEW.servico_nome IS DISTINCT FROM OLD.servico_nome
     OR NEW.atividade_nome IS DISTINCT FROM OLD.atividade_nome
     OR NEW.preco_centavos IS DISTINCT FROM OLD.preco_centavos
     OR NEW.duracao_minutos IS DISTINCT FROM OLD.duracao_minutos
     OR NEW.fuso_horario IS DISTINCT FROM OLD.fuso_horario
     OR NEW.observacao IS DISTINCT FROM OLD.observacao
     OR NEW.antecedencia_alteracao_cliente_minutos IS DISTINCT FROM OLD.antecedencia_alteracao_cliente_minutos
     OR NEW.id_cliente IS DISTINCT FROM OLD.id_cliente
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
  RETURN NEW;
END;
$$;--> statement-breakpoint

-- CARD NA CONVERSA (0067): marcado pela EMPRESA, a conversa é entre o cliente e a EMPRESA (o profissional
-- fala com a empresa, nunca recebe o cliente da empresa na conversa pessoal dele). Demais regras iguais.
CREATE OR REPLACE FUNCTION public.mensagens_agendamento_coerente() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_cliente uuid;
  v_profissional uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.agendamento_id IS DISTINCT FROM OLD.agendamento_id
       OR (OLD.agendamento_id IS NOT NULL AND (NEW.conversa_id IS DISTINCT FROM OLD.conversa_id OR NEW.remetente_identidade_id IS DISTINCT FROM OLD.remetente_identidade_id)) THEN
      RAISE EXCEPTION 'O card de agendamento não muda de agendamento nem de conversa.'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'mensagens_agendamento_coerente';
    END IF;
    IF OLD.tipo::text = 'agendamento' AND NEW.excluida_para_todos_em IS NOT NULL AND OLD.excluida_para_todos_em IS NULL THEN
      RAISE EXCEPTION 'O card de agendamento não é apagado para todos.'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'mensagens_agendamento_coerente';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.agendamento_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT agendamento.cliente_identidade_id, coalesce(empresa_identidade.id, agenda.identidade_id) INTO v_cliente, v_profissional
  FROM public.agendamentos agendamento
  JOIN public.agendas agenda ON agenda.id = agendamento.agenda_id
  LEFT JOIN public.vinculos_profissionais vinculo ON vinculo.id = agendamento.vinculo_id
  LEFT JOIN public.identidades empresa_identidade ON empresa_identidade.empresa_id = vinculo.empresa_id
  WHERE agendamento.id = NEW.agendamento_id;
  IF v_cliente IS NULL
     OR NEW.remetente_identidade_id NOT IN (v_cliente, v_profissional)
     OR NOT EXISTS (SELECT 1 FROM public.conversas conversa WHERE conversa.id = NEW.conversa_id AND conversa.tipo::text = 'direta')
     OR NOT EXISTS (SELECT 1 FROM public.participantes_conversa participante WHERE participante.conversa_id = NEW.conversa_id AND participante.identidade_id = v_cliente)
     OR NOT EXISTS (SELECT 1 FROM public.participantes_conversa participante WHERE participante.conversa_id = NEW.conversa_id AND participante.identidade_id = v_profissional) THEN
    RAISE EXCEPTION 'O card do agendamento % só existe na conversa entre o cliente e o profissional.', NEW.agendamento_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'mensagens_agendamento_coerente';
  END IF;
  RETURN NEW;
END;
$$;
