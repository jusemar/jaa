---
paths:
  - "apps/mobile/**"
---

# Mobile (apps/mobile)

- Ambientes, EAS, OTA × build nativo: `docs/mobile-ambientes-e-distribuicao.md`. Mudança nativa (biblioteca, permissão, plugin) exige novo build, nunca update.
- Regras de tela copiadas da Web: mudou lá, muda aqui (e vice-versa). Paridade e telas: `docs/interfaces-web-e-mobile.md`.
- Cuidados que não podem ser desfeitos: opções de gravação de áudio ACHATADAS, pausar antes de `seekTo(0)`, `RECORD_AUDIO` declarada (`docs/mensageria.md`); registrador de push sem loop (`docs/mensageria.md`); `RECEIVE_BOOT_COMPLETED` no rastreamento (`docs/logistica.md`); multipart por `XMLHttpRequest`.
