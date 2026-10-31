CREATE TYPE "public"."tipo_comissao" AS ENUM('sem_comissao', 'percentual', 'fixo');--> statement-breakpoint
CREATE TYPE "public"."forma_acerto" AS ENUM('pix', 'dinheiro', 'transferencia', 'outro');--> statement-breakpoint
CREATE TYPE "public"."forma_pagamento_cliente" AS ENUM('dinheiro', 'pix', 'debito', 'credito', 'outro');--> statement-breakpoint
CREATE TYPE "public"."origem_regra_comissao" AS ENUM('padrao', 'excecao');--> statement-breakpoint
CREATE TYPE "public"."periodicidade_acerto" AS ENUM('diario', 'semanal', 'quinzenal', 'mensal');--> statement-breakpoint
CREATE TYPE "public"."quem_concede_desconto" AS ENUM('empresa', 'profissional', 'ambos');--> statement-breakpoint
CREATE TYPE "public"."situacao_desconto_atendimento" AS ENUM('pendente', 'aplicado', 'recusado', 'retirado', 'caducado');--> statement-breakpoint
CREATE TYPE "public"."tipo_item_financeiro" AS ENUM('principal', 'extra');--> statement-breakpoint
CREATE TYPE "public"."tipo_lancamento_financeiro" AS ENUM('atendimento', 'acerto', 'ajuste', 'estorno');--> statement-breakpoint
ALTER TYPE "public"."evento_agendamento" ADD VALUE 'desconto_aplicado';--> statement-breakpoint
ALTER TYPE "public"."tipo_notificacao" ADD VALUE 'vinculo_financeiro';--> statement-breakpoint
CREATE TABLE "condicoes_financeiras_proposta" (
	"proposta_id" uuid PRIMARY KEY NOT NULL,
	"comissao_tipo" "tipo_comissao" NOT NULL,
	"comissao_percentual_bp" integer,
	"comissao_fixa_centavos" integer,
	"recebedor" "lado_vinculo" NOT NULL,
	"desconto_quem" "quem_concede_desconto" NOT NULL,
	"desconto_limite_bp" integer NOT NULL,
	"periodicidade" "periodicidade_acerto" NOT NULL,
	CONSTRAINT "condicoes_financeiras_proposta_comissao_coerente" CHECK (case "condicoes_financeiras_proposta"."comissao_tipo"::text
        when 'sem_comissao' then "condicoes_financeiras_proposta"."comissao_percentual_bp" is null and "condicoes_financeiras_proposta"."comissao_fixa_centavos" is null
        when 'percentual' then "condicoes_financeiras_proposta"."comissao_percentual_bp" between 1 and 10000 and "condicoes_financeiras_proposta"."comissao_fixa_centavos" is null
        else "condicoes_financeiras_proposta"."comissao_percentual_bp" is null and "condicoes_financeiras_proposta"."comissao_fixa_centavos" > 0
      end),
	CONSTRAINT "condicoes_financeiras_proposta_limite_valido" CHECK ("condicoes_financeiras_proposta"."desconto_limite_bp" between 0 and 10000)
);
--> statement-breakpoint
CREATE TABLE "descontos_atendimento" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"agendamento_id" uuid NOT NULL,
	"id_cliente" uuid NOT NULL,
	"valor_centavos" integer NOT NULL,
	"motivo" text,
	"situacao" "situacao_desconto_atendimento" NOT NULL,
	"autor_lado" "lado_vinculo" NOT NULL,
	"autor_identidade_id" uuid NOT NULL,
	"operador_usuario_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"respondido_em" timestamp with time zone,
	"respondido_por_lado" "lado_vinculo",
	"respondido_por_identidade_id" uuid,
	"respondido_por_usuario_id" text,
	CONSTRAINT "descontos_atendimento_valor_positivo" CHECK ("descontos_atendimento"."valor_centavos" > 0),
	CONSTRAINT "descontos_atendimento_motivo_valido" CHECK ("descontos_atendimento"."motivo" is null or (char_length("descontos_atendimento"."motivo") between 1 and 200 and "descontos_atendimento"."motivo" = btrim("descontos_atendimento"."motivo"))),
	CONSTRAINT "descontos_atendimento_resposta_coerente" CHECK (case "descontos_atendimento"."situacao"::text
        when 'pendente' then "descontos_atendimento"."respondido_em" is null and "descontos_atendimento"."respondido_por_lado" is null
        when 'aplicado' then "descontos_atendimento"."respondido_por_lado" is null or "descontos_atendimento"."respondido_por_lado"::text <> "descontos_atendimento"."autor_lado"::text
        when 'recusado' then "descontos_atendimento"."respondido_em" is not null and "descontos_atendimento"."respondido_por_lado"::text <> "descontos_atendimento"."autor_lado"::text
        when 'retirado' then "descontos_atendimento"."respondido_em" is not null and "descontos_atendimento"."respondido_por_lado"::text = "descontos_atendimento"."autor_lado"::text
        else "descontos_atendimento"."respondido_em" is not null
      end)
);
--> statement-breakpoint
CREATE TABLE "itens_snapshot_financeiro" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"tipo" "tipo_item_financeiro" NOT NULL,
	"extra_id" uuid,
	"nome" text NOT NULL,
	"preco_centavos" integer NOT NULL,
	"desconto_centavos" integer NOT NULL,
	"cobrado_centavos" integer NOT NULL,
	"regra_tipo" "tipo_comissao" NOT NULL,
	"regra_origem" "origem_regra_comissao" NOT NULL,
	"regra_percentual_bp" integer,
	"regra_fixa_centavos" integer,
	"comissao_centavos" integer NOT NULL,
	CONSTRAINT "itens_snapshot_financeiro_conta_coerente" CHECK ("itens_snapshot_financeiro"."cobrado_centavos" = "itens_snapshot_financeiro"."preco_centavos" - "itens_snapshot_financeiro"."desconto_centavos" and "itens_snapshot_financeiro"."cobrado_centavos" >= 0 and "itens_snapshot_financeiro"."comissao_centavos" between 0 and "itens_snapshot_financeiro"."cobrado_centavos"),
	CONSTRAINT "itens_snapshot_financeiro_extra_coerente" CHECK (("itens_snapshot_financeiro"."tipo"::text = 'extra') = ("itens_snapshot_financeiro"."extra_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "lancamentos_financeiros" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"vinculo_id" uuid NOT NULL,
	"tipo" "tipo_lancamento_financeiro" NOT NULL,
	"efeito_centavos" bigint NOT NULL,
	"referencia" date NOT NULL,
	"snapshot_id" uuid,
	"original_id" uuid,
	"pagador" "lado_vinculo",
	"forma" "forma_acerto",
	"motivo" text,
	"observacao" text,
	"id_cliente" uuid,
	"autor_lado" "lado_vinculo" NOT NULL,
	"autor_identidade_id" uuid NOT NULL,
	"operador_usuario_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lancamentos_financeiros_campos_do_tipo" CHECK (case "lancamentos_financeiros"."tipo"::text
        when 'atendimento' then "lancamentos_financeiros"."snapshot_id" is not null and "lancamentos_financeiros"."original_id" is null and "lancamentos_financeiros"."id_cliente" is null and "lancamentos_financeiros"."motivo" is null and "lancamentos_financeiros"."forma" is null and "lancamentos_financeiros"."pagador" is null
        when 'acerto' then "lancamentos_financeiros"."snapshot_id" is null and "lancamentos_financeiros"."original_id" is null and "lancamentos_financeiros"."id_cliente" is not null and "lancamentos_financeiros"."forma" is not null and "lancamentos_financeiros"."pagador" is not null and "lancamentos_financeiros"."motivo" is null and "lancamentos_financeiros"."efeito_centavos" <> 0
          and (("lancamentos_financeiros"."pagador"::text = 'empresa') = ("lancamentos_financeiros"."efeito_centavos" < 0))
        when 'ajuste' then "lancamentos_financeiros"."snapshot_id" is null and "lancamentos_financeiros"."original_id" is null and "lancamentos_financeiros"."id_cliente" is not null and "lancamentos_financeiros"."motivo" is not null and "lancamentos_financeiros"."forma" is null and "lancamentos_financeiros"."pagador" is null and "lancamentos_financeiros"."efeito_centavos" <> 0
        else "lancamentos_financeiros"."snapshot_id" is null and "lancamentos_financeiros"."original_id" is not null and "lancamentos_financeiros"."id_cliente" is not null and "lancamentos_financeiros"."motivo" is not null and "lancamentos_financeiros"."forma" is null and "lancamentos_financeiros"."pagador" is null and "lancamentos_financeiros"."efeito_centavos" <> 0
      end),
	CONSTRAINT "lancamentos_financeiros_motivo_valido" CHECK ("lancamentos_financeiros"."motivo" is null or (char_length("lancamentos_financeiros"."motivo") between 3 and 200 and "lancamentos_financeiros"."motivo" = btrim("lancamentos_financeiros"."motivo"))),
	CONSTRAINT "lancamentos_financeiros_observacao_valida" CHECK ("lancamentos_financeiros"."observacao" is null or (char_length("lancamentos_financeiros"."observacao") between 1 and 200 and "lancamentos_financeiros"."observacao" = btrim("lancamentos_financeiros"."observacao")))
);
--> statement-breakpoint
CREATE TABLE "snapshots_financeiros_atendimento" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"agendamento_id" uuid NOT NULL,
	"vinculo_id" uuid NOT NULL,
	"proposta_id" uuid NOT NULL,
	"empresa_id" uuid NOT NULL,
	"profissional_identidade_id" uuid NOT NULL,
	"cliente_identidade_id" uuid NOT NULL,
	"cliente_nome" text NOT NULL,
	"profissional_nome" text NOT NULL,
	"empresa_nome" text NOT NULL,
	"recebedor" "lado_vinculo" NOT NULL,
	"forma_pagamento" "forma_pagamento_cliente",
	"bruto_centavos" integer NOT NULL,
	"desconto_centavos" integer NOT NULL,
	"cobrado_centavos" integer NOT NULL,
	"comissao_centavos" integer NOT NULL,
	"profissional_centavos" integer NOT NULL,
	"desconto_id" uuid,
	"concluido_em" timestamp with time zone NOT NULL,
	"concluido_por_lado" "lado_vinculo" NOT NULL,
	"concluido_por_identidade_id" uuid NOT NULL,
	"operador_usuario_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "snapshots_financeiros_valores_nao_negativos" CHECK ("snapshots_financeiros_atendimento"."bruto_centavos" > 0 and "snapshots_financeiros_atendimento"."desconto_centavos" >= 0 and "snapshots_financeiros_atendimento"."cobrado_centavos" >= 0 and "snapshots_financeiros_atendimento"."comissao_centavos" >= 0 and "snapshots_financeiros_atendimento"."profissional_centavos" >= 0),
	CONSTRAINT "snapshots_financeiros_cobrado_coerente" CHECK ("snapshots_financeiros_atendimento"."cobrado_centavos" = "snapshots_financeiros_atendimento"."bruto_centavos" - "snapshots_financeiros_atendimento"."desconto_centavos"),
	CONSTRAINT "snapshots_financeiros_divisao_coerente" CHECK ("snapshots_financeiros_atendimento"."comissao_centavos" + "snapshots_financeiros_atendimento"."profissional_centavos" = "snapshots_financeiros_atendimento"."cobrado_centavos")
);
--> statement-breakpoint
ALTER TABLE "notificacoes" DROP CONSTRAINT "notificacoes_tipo_do_assunto";--> statement-breakpoint
ALTER TABLE "servicos_proposta_vinculo" ADD COLUMN "comissao_tipo" "tipo_comissao";--> statement-breakpoint
ALTER TABLE "servicos_proposta_vinculo" ADD COLUMN "comissao_percentual_bp" integer;--> statement-breakpoint
ALTER TABLE "servicos_proposta_vinculo" ADD COLUMN "comissao_fixa_centavos" integer;--> statement-breakpoint
ALTER TABLE "servicos_extras_atendimento" ADD COLUMN "servico_vinculo_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "descontos_atendimento_id_cliente_unico" ON "descontos_atendimento" USING btree ("agendamento_id","id_cliente");--> statement-breakpoint
CREATE UNIQUE INDEX "descontos_atendimento_um_ativo" ON "descontos_atendimento" USING btree ("agendamento_id") WHERE "descontos_atendimento"."situacao" in ('pendente', 'aplicado');--> statement-breakpoint
CREATE UNIQUE INDEX "lancamentos_financeiros_id_vinculo_unico" ON "lancamentos_financeiros" USING btree ("id","vinculo_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lancamentos_financeiros_um_por_snapshot" ON "lancamentos_financeiros" USING btree ("snapshot_id") WHERE "lancamentos_financeiros"."snapshot_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "lancamentos_financeiros_id_cliente_unico" ON "lancamentos_financeiros" USING btree ("vinculo_id","id_cliente") WHERE "lancamentos_financeiros"."id_cliente" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "snapshots_financeiros_um_por_atendimento" ON "snapshots_financeiros_atendimento" USING btree ("agendamento_id");--> statement-breakpoint
CREATE UNIQUE INDEX "snapshots_financeiros_id_vinculo_unico" ON "snapshots_financeiros_atendimento" USING btree ("id","vinculo_id");--> statement-breakpoint
ALTER TABLE "condicoes_financeiras_proposta" ADD CONSTRAINT "condicoes_financeiras_proposta_proposta_id_propostas_vinculo_id_fk" FOREIGN KEY ("proposta_id") REFERENCES "public"."propostas_vinculo"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "descontos_atendimento" ADD CONSTRAINT "descontos_atendimento_agendamento_id_agendamentos_id_fk" FOREIGN KEY ("agendamento_id") REFERENCES "public"."agendamentos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "descontos_atendimento" ADD CONSTRAINT "descontos_atendimento_autor_identidade_id_identidades_id_fk" FOREIGN KEY ("autor_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "descontos_atendimento" ADD CONSTRAINT "descontos_atendimento_operador_usuario_id_users_id_fk" FOREIGN KEY ("operador_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "descontos_atendimento" ADD CONSTRAINT "descontos_atendimento_respondido_por_identidade_id_identidades_id_fk" FOREIGN KEY ("respondido_por_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "descontos_atendimento" ADD CONSTRAINT "descontos_atendimento_respondido_por_usuario_id_users_id_fk" FOREIGN KEY ("respondido_por_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itens_snapshot_financeiro" ADD CONSTRAINT "itens_snapshot_financeiro_snapshot_id_snapshots_financeiros_atendimento_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."snapshots_financeiros_atendimento"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itens_snapshot_financeiro" ADD CONSTRAINT "itens_snapshot_financeiro_extra_id_servicos_extras_atendimento_id_fk" FOREIGN KEY ("extra_id") REFERENCES "public"."servicos_extras_atendimento"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lancamentos_financeiros" ADD CONSTRAINT "lancamentos_financeiros_vinculo_id_vinculos_profissionais_id_fk" FOREIGN KEY ("vinculo_id") REFERENCES "public"."vinculos_profissionais"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lancamentos_financeiros" ADD CONSTRAINT "lancamentos_financeiros_autor_identidade_id_identidades_id_fk" FOREIGN KEY ("autor_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lancamentos_financeiros" ADD CONSTRAINT "lancamentos_financeiros_operador_usuario_id_users_id_fk" FOREIGN KEY ("operador_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lancamentos_financeiros" ADD CONSTRAINT "lancamentos_financeiros_snapshot_fk" FOREIGN KEY ("snapshot_id","vinculo_id") REFERENCES "public"."snapshots_financeiros_atendimento"("id","vinculo_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lancamentos_financeiros" ADD CONSTRAINT "lancamentos_financeiros_original_fk" FOREIGN KEY ("original_id","vinculo_id") REFERENCES "public"."lancamentos_financeiros"("id","vinculo_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots_financeiros_atendimento" ADD CONSTRAINT "snapshots_financeiros_atendimento_agendamento_id_agendamentos_id_fk" FOREIGN KEY ("agendamento_id") REFERENCES "public"."agendamentos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots_financeiros_atendimento" ADD CONSTRAINT "snapshots_financeiros_atendimento_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots_financeiros_atendimento" ADD CONSTRAINT "snapshots_financeiros_atendimento_profissional_identidade_id_identidades_id_fk" FOREIGN KEY ("profissional_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots_financeiros_atendimento" ADD CONSTRAINT "snapshots_financeiros_atendimento_cliente_identidade_id_identidades_id_fk" FOREIGN KEY ("cliente_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots_financeiros_atendimento" ADD CONSTRAINT "snapshots_financeiros_atendimento_desconto_id_descontos_atendimento_id_fk" FOREIGN KEY ("desconto_id") REFERENCES "public"."descontos_atendimento"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots_financeiros_atendimento" ADD CONSTRAINT "snapshots_financeiros_atendimento_concluido_por_identidade_id_identidades_id_fk" FOREIGN KEY ("concluido_por_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots_financeiros_atendimento" ADD CONSTRAINT "snapshots_financeiros_atendimento_operador_usuario_id_users_id_fk" FOREIGN KEY ("operador_usuario_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots_financeiros_atendimento" ADD CONSTRAINT "snapshots_financeiros_proposta_do_vinculo_fk" FOREIGN KEY ("proposta_id","vinculo_id") REFERENCES "public"."propostas_vinculo"("id","vinculo_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots_financeiros_atendimento" ADD CONSTRAINT "snapshots_financeiros_vinculo_fk" FOREIGN KEY ("vinculo_id","empresa_id") REFERENCES "public"."vinculos_profissionais"("id","empresa_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "itens_snapshot_financeiro_snapshot_idx" ON "itens_snapshot_financeiro" USING btree ("snapshot_id","id");--> statement-breakpoint
CREATE INDEX "lancamentos_financeiros_vinculo_referencia_idx" ON "lancamentos_financeiros" USING btree ("vinculo_id","referencia","id");--> statement-breakpoint
CREATE INDEX "lancamentos_financeiros_original_idx" ON "lancamentos_financeiros" USING btree ("original_id") WHERE "lancamentos_financeiros"."original_id" is not null;--> statement-breakpoint
ALTER TABLE "servicos_extras_atendimento" ADD CONSTRAINT "servicos_extras_atendimento_servico_vinculo_id_servicos_proposta_vinculo_id_fk" FOREIGN KEY ("servico_vinculo_id") REFERENCES "public"."servicos_proposta_vinculo"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servicos_proposta_vinculo" ADD CONSTRAINT "servicos_proposta_vinculo_comissao_coerente" CHECK (case
        when "servicos_proposta_vinculo"."comissao_tipo" is null then "servicos_proposta_vinculo"."comissao_percentual_bp" is null and "servicos_proposta_vinculo"."comissao_fixa_centavos" is null
        when "servicos_proposta_vinculo"."comissao_tipo"::text = 'sem_comissao' then "servicos_proposta_vinculo"."comissao_percentual_bp" is null and "servicos_proposta_vinculo"."comissao_fixa_centavos" is null
        when "servicos_proposta_vinculo"."comissao_tipo"::text = 'percentual' then "servicos_proposta_vinculo"."comissao_percentual_bp" between 1 and 10000 and "servicos_proposta_vinculo"."comissao_fixa_centavos" is null
        else "servicos_proposta_vinculo"."comissao_percentual_bp" is null and "servicos_proposta_vinculo"."comissao_fixa_centavos" > 0
      end);--> statement-breakpoint
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_tipo_do_assunto" CHECK (("notificacoes"."vinculo_id" is not null) = ("notificacoes"."tipo"::text in ('vinculo_proposta', 'vinculo_aceito', 'vinculo_recusado', 'vinculo_encerrado', 'vinculo_financeiro')));--> statement-breakpoint

-- CONDIÇÕES FINANCEIRAS: entram só com a proposta pendente e nunca mudam (a mesma regra das ofertas e da grade).
CREATE TRIGGER condicoes_financeiras_proposta_somente_acrescimo
  BEFORE INSERT OR UPDATE OR DELETE ON public.condicoes_financeiras_proposta
  FOR EACH ROW EXECUTE FUNCTION public.condicoes_proposta_somente_acrescimo();--> statement-breakpoint

-- O FINANCEIRO CONSOLIDADO é só acréscimo: corrigir é lançar de novo, nunca reescrever o passado.
CREATE FUNCTION public.financeiro_somente_acrescimo() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Registro financeiro não muda nem é apagado: faça um ajuste ou um estorno.'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'financeiro_somente_acrescimo';
END;
$$;--> statement-breakpoint
CREATE TRIGGER snapshots_financeiros_somente_acrescimo BEFORE UPDATE OR DELETE ON public.snapshots_financeiros_atendimento
  FOR EACH ROW EXECUTE FUNCTION public.financeiro_somente_acrescimo();--> statement-breakpoint
CREATE TRIGGER itens_snapshot_financeiro_somente_acrescimo BEFORE UPDATE OR DELETE ON public.itens_snapshot_financeiro
  FOR EACH ROW EXECUTE FUNCTION public.financeiro_somente_acrescimo();--> statement-breakpoint
CREATE TRIGGER lancamentos_financeiros_somente_acrescimo BEFORE UPDATE OR DELETE ON public.lancamentos_financeiros
  FOR EACH ROW EXECUTE FUNCTION public.financeiro_somente_acrescimo();--> statement-breakpoint

-- DESCONTO: o que foi pedido não muda; só a resposta, uma vez. Nunca é apagado.
CREATE FUNCTION public.descontos_atendimento_alteracao_valida() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Desconto não é apagado.' USING ERRCODE = 'check_violation', CONSTRAINT = 'descontos_atendimento_alteracao_valida';
  END IF;
  IF NEW.agendamento_id IS DISTINCT FROM OLD.agendamento_id OR NEW.id_cliente IS DISTINCT FROM OLD.id_cliente OR NEW.valor_centavos IS DISTINCT FROM OLD.valor_centavos
     OR NEW.motivo IS DISTINCT FROM OLD.motivo OR NEW.autor_lado IS DISTINCT FROM OLD.autor_lado OR NEW.autor_identidade_id IS DISTINCT FROM OLD.autor_identidade_id
     OR NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
    RAISE EXCEPTION 'O desconto pedido não muda: retire e peça outro.' USING ERRCODE = 'check_violation', CONSTRAINT = 'descontos_atendimento_alteracao_valida';
  END IF;
  IF NOT ((OLD.situacao::text = 'pendente' AND NEW.situacao::text IN ('aplicado', 'recusado', 'retirado', 'caducado'))
       OR (OLD.situacao::text = 'aplicado' AND NEW.situacao::text = 'retirado')) THEN
    RAISE EXCEPTION 'Transição de desconto inválida.' USING ERRCODE = 'check_violation', CONSTRAINT = 'descontos_atendimento_alteracao_valida';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER descontos_atendimento_alteracao_valida BEFORE UPDATE OR DELETE ON public.descontos_atendimento
  FOR EACH ROW EXECUTE FUNCTION public.descontos_atendimento_alteracao_valida();--> statement-breakpoint

-- ESTORNO: aponta para um lançamento que não é estorno, com o sinal contrário e sem passar do que ainda resta dele.
CREATE FUNCTION public.lancamentos_financeiros_estorno_coerente() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_tipo text;
  v_efeito bigint;
  v_estornado bigint;
BEGIN
  IF NEW.tipo::text <> 'estorno' THEN
    RETURN NEW;
  END IF;
  -- A linha do original fica travada: dois estornos do mesmo lançamento passam um de cada vez.
  SELECT l.tipo::text, l.efeito_centavos INTO v_tipo, v_efeito FROM public.lancamentos_financeiros l WHERE l.id = NEW.original_id FOR KEY SHARE;
  SELECT coalesce(sum(l.efeito_centavos), 0) INTO v_estornado FROM public.lancamentos_financeiros l WHERE l.original_id = NEW.original_id;
  IF v_tipo = 'estorno' OR sign(NEW.efeito_centavos) = sign(v_efeito) OR abs(v_estornado + NEW.efeito_centavos) > abs(v_efeito) THEN
    RAISE EXCEPTION 'Estorno incoerente com o lançamento original.' USING ERRCODE = 'check_violation', CONSTRAINT = 'lancamentos_financeiros_estorno_coerente';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER lancamentos_financeiros_estorno_coerente BEFORE INSERT ON public.lancamentos_financeiros
  FOR EACH ROW EXECUTE FUNCTION public.lancamentos_financeiros_estorno_coerente();--> statement-breakpoint

-- No COMMIT, o snapshot precisa fechar: atendimento concluído, deste vínculo, itens que somam EXATAMENTE os totais.
CREATE FUNCTION public.snapshots_financeiros_coerentes() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_preco bigint;
  v_desconto bigint;
  v_cobrado bigint;
  v_comissao bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.agendamentos a WHERE a.id = NEW.agendamento_id AND a.status::text = 'concluido' AND a.vinculo_id = NEW.vinculo_id) THEN
    RAISE EXCEPTION 'Só atendimento concluído deste vínculo gera financeiro.' USING ERRCODE = 'check_violation', CONSTRAINT = 'snapshots_financeiros_coerentes';
  END IF;
  SELECT coalesce(sum(i.preco_centavos), 0), coalesce(sum(i.desconto_centavos), 0), coalesce(sum(i.cobrado_centavos), 0), coalesce(sum(i.comissao_centavos), 0)
    INTO v_preco, v_desconto, v_cobrado, v_comissao FROM public.itens_snapshot_financeiro i WHERE i.snapshot_id = NEW.id;
  IF v_preco <> NEW.bruto_centavos OR v_desconto <> NEW.desconto_centavos OR v_cobrado <> NEW.cobrado_centavos OR v_comissao <> NEW.comissao_centavos THEN
    RAISE EXCEPTION 'Os itens não fecham com os totais do snapshot.' USING ERRCODE = 'check_violation', CONSTRAINT = 'snapshots_financeiros_coerentes';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lancamentos_financeiros l WHERE l.snapshot_id = NEW.id AND l.tipo::text = 'atendimento') THEN
    RAISE EXCEPTION 'Snapshot sem lançamento na conta do vínculo.' USING ERRCODE = 'check_violation', CONSTRAINT = 'snapshots_financeiros_coerentes';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER snapshots_financeiros_coerentes AFTER INSERT ON public.snapshots_financeiros_atendimento
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.snapshots_financeiros_coerentes();
