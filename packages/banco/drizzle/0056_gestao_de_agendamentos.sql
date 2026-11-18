-- GESTÃO DO AGENDAMENTO: cancelamento (quando e por qual lado), histórico só-acréscimo de eventos e as
-- travas do banco — transições de status da máquina de estados, horário só muda enquanto `confirmado`,
-- snapshot e partes do agendamento nunca mudam, histórico nunca é alterado.
-- Nenhuma rota anterior cancelava: não há agendamento `cancelado` para completar antes da CHECK.
CREATE TYPE "public"."evento_agendamento" AS ENUM('confirmado', 'reagendado', 'cancelado', 'concluido', 'nao_compareceu');--> statement-breakpoint
CREATE TYPE "public"."papel_no_agendamento" AS ENUM('cliente', 'profissional');--> statement-breakpoint
CREATE TABLE "historico_agendamento" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"agendamento_id" uuid NOT NULL,
	"evento" "evento_agendamento" NOT NULL,
	"autor_identidade_id" uuid NOT NULL,
	"autor_papel" "papel_no_agendamento" NOT NULL,
	"inicio_anterior" timestamp with time zone,
	"fim_anterior" timestamp with time zone,
	"inicio_novo" timestamp with time zone,
	"fim_novo" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "historico_agendamento_horarios_coerentes" CHECK (("historico_agendamento"."evento"::text = 'reagendado') = ("historico_agendamento"."inicio_anterior" is not null and "historico_agendamento"."fim_anterior" is not null and "historico_agendamento"."inicio_novo" is not null and "historico_agendamento"."fim_novo" is not null))
);
--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "cancelado_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "cancelado_por" "papel_no_agendamento";--> statement-breakpoint
ALTER TABLE "historico_agendamento" ADD CONSTRAINT "historico_agendamento_agendamento_id_agendamentos_id_fk" FOREIGN KEY ("agendamento_id") REFERENCES "public"."agendamentos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historico_agendamento" ADD CONSTRAINT "historico_agendamento_autor_identidade_id_identidades_id_fk" FOREIGN KEY ("autor_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "historico_agendamento_agendamento_idx" ON "historico_agendamento" USING btree ("agendamento_id","id");--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_cancelamento_coerente" CHECK (("agendamentos"."status"::text = 'cancelado') = ("agendamentos"."cancelado_em" is not null and "agendamentos"."cancelado_por" is not null));
--> statement-breakpoint
-- Agendamentos que já existiam ganham o evento de criação (autor: o cliente que confirmou).
INSERT INTO "historico_agendamento" ("agendamento_id", "evento", "autor_identidade_id", "autor_papel", "criado_em")
SELECT "id", 'confirmado', "cliente_identidade_id", 'cliente', "criado_em" FROM "agendamentos";
--> statement-breakpoint
-- MÁQUINA DE ESTADOS no banco (a mesma de TRANSICOES_STATUS_AGENDAMENTO em @jaa/contratos):
-- confirmado → cancelado | concluido | nao_compareceu; estados finais não mudam. O horário só muda
-- (reagendamento) enquanto confirmado. Partes e snapshot do que foi contratado nunca mudam.
CREATE FUNCTION public.agendamentos_alteracao_valida() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.perfil_id IS DISTINCT FROM OLD.perfil_id
     OR NEW.servico_oferecido_id IS DISTINCT FROM OLD.servico_oferecido_id
     OR NEW.cliente_identidade_id IS DISTINCT FROM OLD.cliente_identidade_id
     OR NEW.servico_nome IS DISTINCT FROM OLD.servico_nome
     OR NEW.atividade_nome IS DISTINCT FROM OLD.atividade_nome
     OR NEW.preco_centavos IS DISTINCT FROM OLD.preco_centavos
     OR NEW.duracao_minutos IS DISTINCT FROM OLD.duracao_minutos
     OR NEW.fuso_horario IS DISTINCT FROM OLD.fuso_horario
     OR NEW.observacao IS DISTINCT FROM OLD.observacao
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
$$;
--> statement-breakpoint
CREATE TRIGGER agendamentos_alteracao_valida
  BEFORE UPDATE ON public.agendamentos
  FOR EACH ROW EXECUTE FUNCTION public.agendamentos_alteracao_valida();
--> statement-breakpoint
-- HISTÓRICO só cresce: nenhum evento é reescrito.
CREATE FUNCTION public.historico_agendamento_imutavel() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'O histórico do agendamento não é alterado.'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'historico_agendamento_imutavel';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER historico_agendamento_imutavel
  BEFORE UPDATE ON public.historico_agendamento
  FOR EACH ROW EXECUTE FUNCTION public.historico_agendamento_imutavel();
