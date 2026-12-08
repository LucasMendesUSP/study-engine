---
trigger: glob
globs: "orchestrator/CONTRACTS.ts"
description: "Proteção de contrato contra alterações não autorizadas por subagentes."
---

# Proteção de Contratos

- `orchestrator/CONTRACTS.ts` é somente leitura durante a execução de subagentes.
- Caso um módulo exija novo campo ou mudança de tipo, interrompa a edição, documente o impacto no plano e aguarde aprovação explícita antes de modificar este arquivo.
