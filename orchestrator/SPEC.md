# SPEC — Modular Offline-First Study Engine (PWA)

## 1. Propósito e Invariantes Arquiteturais
Construir uma PWA offline-first white-label para rotinas curtas de estudo (10 a 20 min) otimizada para uso com uma mão em transporte público e adaptável a qualquer domínio (ex: Biomedicina/Vestibular, Graduação em Engenharia) exclusivamente via troca de Domain Packs em `public/packs/<packId>/`.

### Invariantes Invioláveis
1. **Zero acoplamento de domínio em `src/`:** Nenhum arquivo em `src/` pode conter nomes de matérias, cores hexadecimais de disciplinas, frases motivacionais ou caminhos fixos de imagens. Tudo é carregado do `DomainPack` ativo.
2. **Offline-First Real:** Service Worker via `vite-plugin-pwa` (Workbox) faz precache de todo o app shell, fontes KaTeX e assets do pacote ativo. O app deve operar integralmente em modo avião.
3. **Isolamento por Pacote no IndexedDB (Dexie.js):** Todas as tabelas persistentes (`userStats`, `logs`, `userPreferences`) são particionadas por `packId`, permitindo alternar entre múltiplos pacotes no mesmo dispositivo sem misturar histórico ou streak.
4. **Ergonomia Mobile (Ônibus):** Todos os botões interativos devem ter altura mínima de `48px` (CTAs principais >= `52px`–`60px`), bordas arredondadas (`16px`) e zero dependência de digitação fina durante a sessão.
5. **Anti-Spoiler Estrito:** No estado `feedback_wrong`, é proibido revelar, destacar ou sugerir `correctOptionId`.

---

## 2. Motor de Aprendizado (`src/core/engine/`)

### 2.1 Roteamento de Modo e Aritmética Modular
Seja `S = userStats.sessionNumber + 1` o número da sessão a ser executada:

- **Quando `mode === 'daily'`:**
  1. Se `S % macroInterval === 0` -> `sessionType = 'macro_review'`. Seleciona questões respondidas nas últimas `macroInterval - 1` sessões, ordenadas por maior contagem histórica de erros (`W_e`) descendente, respeitando o orçamento de tempo ou `macroBatchSize`.
  2. Senão, se `S % microInterval === 0` -> `sessionType = 'micro_review'`. Seleciona questões erradas (`wasCorrect === false`) na janela `[S - (microInterval - 1), S - 1]`. Se houver menos questões que o lote mínimo, completa com questões vistas de maior `W_e`.
  3. Caso contrário -> `sessionType = 'normal'`. Seleciona questões inéditas (`questionId` ausente em `logs` do `packId`). Se o banco inédito esgotar, recicla as questões vistas há mais tempo (`timestamp ASC`).
  - **Filtro de cálculo:** Se `includeCalculations === false`, filtra estritamente `question.requiresCalculation === false` antes da seleção. Se `true`, aceita ambas.

- **Quando `mode === 'calculation_only'`:**
  - Filtra estritamente `question.requiresCalculation === true`.
  - Prioriza questões de cálculo com histórico de erro (`W_e > 0`), completa com cálculos inéditos e, se esgotados, recicla os mais antigos por `timestamp ASC`.

### 2.2 Empacotamento por Tempo e Ordenação por Dificuldade
- Seleciona questões até atingir o orçamento:
  `sum(q.estimatedSeconds) <= timeBudgetSlackFactor * targetSessionSeconds` (garantindo no mínimo 1 questão).
- Ordena o lote selecionado de forma estável por `difficulty ASC` (`1` Fácil -> `2` Média -> `3` Difícil).
- Inicializa `slots` com 1 `ProgressSlot` por questão única na ordem final, todos com `status: 'unseen'`, e carrega `queue` (FIFO) na mesma ordem.

### 2.3 Regra de Primeiro Contato (Introdução Visual de Tópicos Novos)
- Antes de transitar para `answering` na questão da cabeça da fila (`queue[0]`), verifica:
  1. Existe `primers[question.topicId]`?
  2. O usuário nunca registrou nenhum log para `question.topicId` no `packId` atual?
  3. `question.topicId` ainda não está em `shownPrimerTopicIds`?
- Se as 3 condições forem verdadeiras, entra em estado `primer`, exibe `TopicPrimerView` e adiciona `topicId` a `shownPrimerTopicIds`. Ao confirmar leitura, transita para `answering`.

### 2.4 Loop FIFO e Transições da Máquina de Estados
- `answering`: exibe `queue[0]` com alternativas completamente limpas (sem marcação de erros anteriores). Se o slot da questão atual tiver `status === 'missed'` (é um retorno), embaralha a ordem visual das alternativas (`displayedOptionIds`).
- `submitAnswer(optionId)`:
  - Grava imediatamente um registro em `logs` no Dexie.
  - Se `optionId === currentQuestion.correctOptionId`:
    - Atualiza o slot correspondente para `status = 'mastered'` (verde).
    - Remove a questão da cabeça da fila (`queue.shift()`).
    - Transita para `feedback_correct`.
  - Se incorreta:
    - Atualiza o slot correspondente para `status = 'missed'` (vermelho).
    - Move a questão da cabeça para a cauda da fila (`queue.push(queue.shift())`).
    - Transita para `feedback_wrong`.
- `acknowledgeFeedback()`:
  - Se `queue.length === 0` -> executa Commit Atômico e transita para `finished`.
  - Senão -> avalia Regra de Primeiro Contato para a nova `queue[0]` e transita para `primer` ou `answering`.

### 2.5 Cálculo Determinístico de Streak (`ΔD`)
Usando a data local do dispositivo no formato `YYYY-MM-DD`:
- `ΔD = diffInCalendarDays(todayLocal, lastCompletedDate)`.
- `lastCompletedDate === null`: `currentStreak = 1`.
- `ΔD === 0`: mantém `currentStreak` inalterada.
- `ΔD === 1`: `currentStreak += 1`.
- `ΔD > 1`: `currentStreak = 1` (reset visual para 0 na Home antes da sessão do dia).
- `longestStreak = max(longestStreak, currentStreak)`.

---

## 3. Contratos de Telas (`src/features/`)

### Tela 1: `HomeView`
- **Camada de Fundo:** Se `homeAppearance.backgroundImage` não for nulo, renderiza imagem fixa com `opacity`, `mix-blend-mode` e gradiente claro superior garantindo contraste mínimo WCAG AA/AAA sob luz solar.
- **Topo:** Se `showMotivationalHeader === true`, exibe frase do cursor `homeQuoteIndex` (placement `'home'` ou `'any'`). Ícone discreto no canto superior direito para abrir modal de **Troca/Importação de Pacote (.json)**.
- **Módulo Streak (estilo Duolingo):** Número de dias seguidos, marcadores dos últimos 7 dias e contador até a próxima revisão (`mod 5` e `mod 30`).
- **Bloco de Ações (centralizado, largura 85%–90%, max-width `420px`, zona inferior/central):**
  1. **Botão 1 (CTA Primário):** altura mínima `60px`, `rounded-2xl`, preenchimento sólido, amplo espaço de clique. Rótulo dinâmico: `"Iniciar Sessão"` | `"Iniciar Revisão (5)"` | `"Revisão Geral (30)"`. Dispara `startSession('daily', includeCalculations)`.
  2. **Checkbox abaixo do Botão 1:** linha inteira clicável (`min-height: 48px`), rótulo `"Incluir contas à mão"`. Persiste em `userPreferences`.
  3. **Botão 2 (CTA Secundário):** altura mínima `52px`, `rounded-2xl`, estilo outline/tonal, rótulo `"Apenas Contas à Mão"`. Dispara `startSession('calculation_only', true)`.
- **Visibilidade Condicional:** Ocultar a Checkbox e o Botão 2 automaticamente caso o pacote ativo não contenha nenhuma questão com `requiresCalculation === true`.
- **Regras de Conclusão:** Ambos os modos mantêm/incrementam a `streak`; somente `mode === 'daily'` incrementa `sessionNumber` (`S`).

### Tela 2: `TopicPrimerView` (Introdução Leve de Tópico Novo)
- Fundo suave `subject.surfaceHex`, borda `subject.borderHex`, crachá com `subject.primaryHex`.
- Exibe: Título do tópico, `practicalIntuition` (KaTeX), `visual` (Mermaid tematizado com as cores da matéria ou Recharts) e lista das 3 `keyAnchors`.
- Botão inferior fixo (`min-height: 52px`): `"Começar exercícios"`.

### Tela 3: `ExerciseView`
- **Topo (Progresso por Slots Fixos):**
  - Exibe exatamente `N` retângulos arredondados (`border-radius: 6px`), um para cada questão única da bateria, na ordem original (`Fácil -> Difícil`).
  - Cores de preenchimento: Cinza (`unseen`), Vermelho (`missed`), Verde (`mastered`).
  - Ponteiro ativo: borda preta de alto contraste (`2px solid #000000`) no retângulo correspondente a `queue[0].id`.
- **Ordem Vertical do Conteúdo:**
  1. Crachá colorido da matéria + título do tópico.
  2. Enunciado (`statement`, com suporte a KaTeX inline e display).
  3. Mídia opcional (`media`: imagem, diagrama Mermaid ou gráfico Recharts) — omitida se `type === 'none'` ou indefinida.
  4. Lista de Alternativas (`min-height: 52px` cada, `rounded-xl`, sempre limpas sem marcação de erro anterior).
  5. Botão **"Equações"** imediatamente abaixo das alternativas: visível para questões conceituais e de cálculo sempre que `topicFormulas[question.topicId]` existir e tiver >= 1 fórmula. Abre um **Bottom Sheet** com **todas** as fórmulas do tópico macro (sem filtrar nem dar dica de qual usar).
- **Estados de Feedback (Painel inferior ou cartão colorido pela matéria):**
  - `feedback_correct`: mostra `correctExplanation.summary` (por que está certa + refutação das outras), mídia opcional e `referenceNote`. Botão `"Próximo exercício"`.
  - `feedback_wrong`: mostra exclusivamente `selectedOption.wrongExplanation`. Botão `"Entendi, seguir na fila"` (avança na FIFO sem permitir tentativa imediata).

### Tela 4: `SessionSummaryView`
- **Commit Atômico (Antes da Renderização):**
  Executa uma única transação `readwrite` no Dexie para:
  1. Atualizar `currentStreak`, `longestStreak` e `lastCompletedDate`.
  2. Incrementar `sessionNumber` (+1) apenas se `mode === 'daily'`.
  3. Ler a próxima frase de encerramento (`endQuotes[endQuoteIndex % endQuotes.length]`), gravar em `completedQuote` e incrementar `endQuoteIndex`.
- **Idempotência:** Re-renderizações ou bloqueio/desbloqueio da tela não podem reexecutar o commit nem avançar `endQuoteIndex`.
- **Hierarquia Visual:**
  1. Título principal em destaque: **"FIM"**.
  2. Frase motivacional em fonte menor (`text-sm`/`text-base`, `max-width: 340px`, centralizada) exibindo `completedQuote.text`.
  3. Botão Primário (`min-height: 52px`, `rounded-2xl`): **"Mais uma bateria"** (ou **"Iniciar Revisão"** se o próximo `S` acionar `mod 5` / `mod 30`), herdando `{ mode, includeCalculations }`.
  4. Botão Secundário (`min-height: 52px`, `rounded-2xl`): **"Tela inicial"**, retornando à `HomeView`.

### Modal: Gerenciador de Pacotes (Adaptação White-Label)
- Acessível por ícone discreto na `HomeView`.
- Lista pacotes embarcados em `public/packs/` (ex: `biomed_objetivo`, `eng_graduacao`) e permite importar um pacote customizado `.json` diretamente do aparelho para o IndexedDB, validando o schema antes de ativar.

---

## 4. Critérios de Verificação (Definition of Done)
1. `npm run typecheck` passa com 0 erros.
2. Testes unitários cobrem: fila FIFO com retorno de erro, slots fixos com borda ativa voltando para retângulo vermelho, empacotamento por tempo + ordenação `difficulty ASC`, ciclos `mod 5` e `mod 30`, cálculo de `streak` (`ΔD = 0, 1, >1`), cursor circular de frases e idempotência do commit final.
3. `npx tsx scripts/validate_pack.ts public/packs/_template_mock` retorna código 0.
4. Build de produção gera Service Worker funcional e carrega offline após o primeiro acesso.
