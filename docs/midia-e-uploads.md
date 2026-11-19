# Uploads e mídia (R2, imagens públicas e bucket privado)

> Documento de consulta SOB DEMANDA (não é carregado automaticamente). Texto extraído sem alterações do CLAUDE.md da Fase F (backup integral em `docs/arquivo/CLAUDE-fase-f-2026-11-18.md`; versão anterior em `docs/arquivo/CLAUDE-completo-2026-11-18.md`); os números de seção são os do original, citados em comentários do código. Em conflito, valem o `CLAUDE.md` da raiz e as contradições resolvidas em `docs/README.md`.

# 23. Uploads e Mídia

Na Fase 1, texto é prioridade.

## Estado atual: imagens públicas (foto de perfil, logo da empresa, imagem principal do produto)

- **Storage: Cloudflare R2**, atrás da interface `ArmazenamentoDeArquivos` (`apps/api/src/lib/armazenamento/`). O domínio nunca conhece o provedor; R2 é falado por SigV4 próprio (`assinatura-s3.ts`, sem AWS SDK). Variáveis só da API: `R2_CONTA_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (as quatro juntas), `R2_URL_PUBLICA` e `R2_ENDPOINT` (opcional; derivado da conta). Sem elas o armazenamento fica "indisponível" e o upload responde 503 `ARMAZENAMENTO_INDISPONIVEL`; configuração parcial impede a API de subir **em produção**. Web e Mobile nunca recebem credencial do R2: recebem só a URL pública pronta;
- **o banco guarda a CHAVE, nunca a URL** (`identidades.foto_chave`, `produtos.imagem_chave`); a URL é montada na leitura a partir de `R2_URL_PUBLICA`. A chave é gerada pelo servidor: `<tipo>/<donoId>/<uuid>.webp` (chave nova a cada envio — nada é sobrescrito e cache de CDN não mostra a imagem velha);
- **upload passa pela API** (multipart, campo `arquivo`, 1 arquivo, máx. 8 MB): `POST|DELETE /perfil/foto` (identidade ATUANTE: avatar da pessoa ou logo da empresa) e `POST|DELETE /empresas/:empresaId/produtos/:produtoId/imagem` (permissão `gerenciar-produtos`, produto escopado pela empresa). Mesmas rotas para Web e Mobile; muda só o transporte da sessão. **Não há URL pré-assinada** nesta etapa;
- **ordem obrigatória**: autorizar → limite de envios → ler e processar → gravar → trocar a referência. Quem não pode alterar o alvo não chega a consumir CPU nem a gravar no storage;
- **pipeline** (`pipeline-imagem.ts`, `sharp`): o tipo é decidido pelos BYTES (JPEG/PNG/WebP), EXIF (inclusive geolocalização) é descartado, a imagem é redimensionada (avatar/logo 512 px, produto 1024 px) e reencodada em WebP. Arquivo grande → 413, inválido → 400 `ARQUIVO_INVALIDO`;
- **limite de envios por CONTA** (`lib/limite-de-uso.ts`, janela fixa persistida na tabela `rate_limits` do Better Auth com chaves `jaa:*`, sem mudar a estrutura dela): foto de perfil 10 / 10 min, imagem de produto 60 / 10 min. Excedente → 429 `LIMITE_DE_ENVIOS_ATINGIDO` com `Retry-After`. Tentativas inválidas também contam;
- **troca e remoção**: grava a nova → troca a chave no banco com a linha travada (`for update`), recebendo a anterior → só então remove a anterior. Se a troca falhar ou for recusada, remove-se a NOVA. Remover: banco primeiro, arquivo depois. Assim o banco nunca aponta para arquivo inexistente; no pior caso sobra um objeto **órfão**;
- **foto fora do perfil**: identidades exibidas com avatar usam `identidadeVisivelSchema` (participante + `fotoUrl`) — lista de conversas, conversa aberta, contatos e busca — e as identidades operáveis ("Agindo como", contexto da conta) também trazem `fotoUrl`. A decisão é do SERVIDOR, num único ponto (`features/perfil/lib/visibilidade-foto.ts`, em lote por página, sem N+1), com a mesma regra do perfil público (`podeVer`: `visibilidadeFoto` do dono + agenda DO DONO + exceções; a própria identidade sempre vê a sua): sem permissão ou sem foto → `null`, e o cliente mostra as iniciais. `participanteConversaSchema` puro (pedidos, entregas, eventos) continua sem foto;
- **imagem do produto para o cliente**: o catálogo público (`imagemUrl`) alimenta card, detalhe e o carrinho. O carrinho do navegador guarda a URL do momento em que o item entrou; ao abrir o catálogo, ela é atualizada com a imagem ATUAL (`atualizarImagensDoCarrinho`), e URL que não carrega cai no marcador neutro. O card do PEDIDO não mostra imagem (itens são snapshot de nome/preço);
- **Mobile (foto do perfil)**: câmera e galeria via `expo-image-picker` (recorte quadrado), normalização no aparelho para JPEG ≤ 1024 px com `expo-image-manipulator` (HEIC/HEIF e tipos declarados incorretos pelo Android nunca chegam à API) e envio multipart pela MESMA rota (`src/lib/envio-arquivo.ts`, sem `Content-Type` manual). Permissão de câmera só ao tocar em "Tirar foto"; armazenamento e microfone bloqueados no manifesto. A imagem principal do produto também é administrada no app (galeria ou câmera, sem recorte, pela mesma rota multipart);
- **bucket PRIVADO (imagens e áudios de conversa — seção 14, "Imagens no chat" e "Mensagens de voz")**: `jaa-privado`, na mesma conta (reaproveita `R2_CONTA_ID` e `R2_ENDPOINT`) com token próprio: `R2_BUCKET_PRIVADO`, `R2_ACCESS_KEY_ID_PRIVADO`, `R2_SECRET_ACCESS_KEY_PRIVADO`. Interface `ArmazenamentoPrivado` (salvar, remover, `urlAssinadaLeitura`) **sem** `urlPublica`; criado por `criarArmazenamentoPrivado` e injetado em `criarAplicacao` (`armazenamentoPrivado`). Leitura = URL GET assinada SigV4 pela query (`assinarUrlS3`, `UNSIGNED-PAYLOAD`, só `host` assinado), validade padrão 20 min, limite do Jaa 1 min–1 h; gerada só depois de autorizar, nunca persistida. Público e privado são validados SEPARADAMENTE (`situacaoArmazenamentoPublico/Privado`: ausente/parcial/completo; parcial é proibido em produção). Não existe URL assinada de escrita;
- **pendências**: varredura de órfãos no storage; foto no aviso `notificacao:nova-mensagem` (o Web usa a identidade da lista de conversas); foto com privacidade "ninguém" continua acessível a quem já tem a URL (bucket público); o domínio `r2.dev` é de desenvolvimento — produção exige domínio próprio no bucket.

## Regras gerais

Quando mídia for iniciada:

- não armazenar arquivos grandes diretamente no PostgreSQL;
- usar storage apropriado;
- usar URLs/identificadores controlados;
- validar tipo e tamanho;
- impedir upload arbitrário inseguro;
- prever processamento quando necessário.

Não antecipar essa infraestrutura sem necessidade.

---
