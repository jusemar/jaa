"use client";

import { useState, type InputHTMLAttributes, type Ref } from "react";
import { IconeOlho, IconeOlhoRiscado } from "./icones";
import { ESTILO_CAMPO, Rotulo } from "./primitivos";

/*
 * CAMPO DE SENHA com "mostrar/ocultar" — o mesmo campo dos primitivos, com um botão de olho à direita.
 *
 * - Começa oculto; o botão só troca o `type` do MESMO input, então o valor, o `name` e o
 *   `autoComplete` não mudam (gerenciadores de senha e preenchimento automático continuam funcionando).
 * - `type="button"`: tocar no olho nunca envia o formulário.
 * - Rótulo fixo + `aria-pressed`: o leitor de tela anuncia "Mostrar senha, ativado/desativado"; o
 *   ícone também muda (olho aberto → olho riscado) para quem enxerga.
 * - `data-campo-senha`: o globals.css esconde o olho NATIVO do Edge (::-ms-reveal) só aqui, para não
 *   aparecerem dois ícones.
 * - O estado é só da tela: nada é guardado nem registrado.
 */
export function CampoSenha({
  rotulo,
  dica,
  erro,
  id,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { rotulo: string; dica?: string; erro?: string | null; id: string; ref?: Ref<HTMLInputElement> }) {
  const [visivel, setVisivel] = useState(false);
  return (
    <Rotulo texto={rotulo} {...(dica ? { dica } : {})} erro={erro ?? null} id={id}>
      <div className="relative">
        <input
          {...props}
          id={id}
          data-campo-senha
          type={visivel ? "text" : "password"}
          aria-describedby={erro ? `${id}-erro` : dica ? `${id}-dica` : undefined}
          aria-invalid={erro ? true : undefined}
          className={`${ESTILO_CAMPO} pr-12`}
        />
        <button
          type="button"
          data-mostrar-senha={visivel ? "visivel" : "oculta"}
          aria-label="Mostrar senha"
          aria-pressed={visivel}
          aria-controls={id}
          onClick={() => setVisivel((atual) => !atual)}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-jaa-compacto text-conteudo-suave transition-colors hover:text-conteudo"
        >
          {visivel ? <IconeOlhoRiscado className="h-5 w-5" /> : <IconeOlho className="h-5 w-5" />}
        </button>
      </div>
    </Rotulo>
  );
}
