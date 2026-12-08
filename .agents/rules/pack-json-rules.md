---
trigger: glob
globs: "public/packs/**/*.json"
description: "Regras de integridade, anti-spoiler e validação KaTeX/Mermaid para Domain Packs."
---

# Regras de Domain Packs

1. Todo JSON dentro de `public/packs/<packId>/` deve obedecer estritamente às interfaces de `orchestrator/CONTRACTS.ts`.
2. Em `questions.json`, toda alternativa diferente de `correctOptionId` exige `wrongExplanation` não vazio e livre de qualquer pista ou revelação da alternativa correta.
3. Em `topic_formulas.json`, inclua todas as equações clássicas do tópico macro — nunca filtre apenas a equação usada na questão.
4. Após qualquer criação ou edição em arquivos de pacote, execute obrigatoriamente `npx tsx scripts/validate_pack.ts public/packs/<packId>` e corrija todos os erros antes de concluir.
