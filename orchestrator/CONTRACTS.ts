// orchestrator/CONTRACTS.ts
// READ-ONLY para subagentes durante a execução. Alterações exigem aprovação humana.

/* ============================================================================
 * 1. CONFIGURAÇÃO DO DOMÍNIO (domain_config.json)
 * ============================================================================ */

export interface SubjectTheme {
  name: string;
  primaryHex: string;       // Cor principal (crachá, botões de destaque, nós Mermaid)
  surfaceHex: string;       // Fundo suave para cartões de explicação/introdução
  borderHex: string;        // Bordas e divisórias temáticas
  textOnSurfaceHex: string; // Texto de alto contraste sobre surfaceHex
}

export interface ReviewRules {
  microInterval: number; // Padrão: 5 (revisão dos erros em [S-4, S-1])
  macroInterval: number; // Padrão: 30 (revisão geral ponderada por erro)
  macroBatchSize?: number; // Quantidade máxima de questões na macro revisão (padrão: 15)
}

export interface HomeAppearanceConfig {
  showMotivationalHeader: boolean;
  backgroundImage: string | null; // Caminho relativo em /packs/<packId>/media/... ou null
  backgroundOpacity: number;      // Intervalo [0, 1], recomendado 0.12 a 0.18
  backgroundBlendMode: 'normal' | 'luminosity' | 'multiply' | 'soft-light';
  defaultIncludeCalculations: boolean;
  fallbackEndQuote: string;       // Usada se quotes.json estiver vazio
  backgroundHex?: string;         // Cor de fundo da Home e Summary (white-label)
  accentHex?: string;             // Cor de destaque da Home/botões principais
  surfaceBorderHex?: string;      // Borda dos cartões na Home
}

export interface CurriculumTopicNode {
  topicId: string;
  order: number;           // Ordem pedagógica canônica (inteiro >= 1)
  prerequisites: string[]; // topicIds que precisam ser dominados antes
  stage?: string;          // Rótulo opcional da fase
}

export interface CurriculumConfig {
  unlockThreshold?: number;  // Fração [0 < x <= 1] de acertos distintos (padrão: 0.75)
  focusSingleTopic?: boolean; // Padrão: false
  topics: CurriculumTopicNode[];
}

export interface DomainConfig {
  packId: string;
  version: string;
  title: string;
  targetSessionSeconds: number;   // Ex: 900 (15 min)
  timeBudgetSlackFactor: number;  // Ex: 0.75 (reserva 25% para leitura de erros/retornos)
  reviewRules: ReviewRules;
  homeAppearance: HomeAppearanceConfig;
  subjects: Record<string, SubjectTheme>;
  curriculum?: CurriculumConfig;
}

/* ============================================================================
 * 2. MÍDIA VISUAL E GRÁFICOS (Discriminated Union)
 * ============================================================================ */

export interface ChartDataPoint {
  x: number | string;
  y: number;
  label?: string;
}

export type VisualMedia =
  | {
      type: 'none';
    }
  | {
      type: 'image';
      src: string;      // Caminho relativo dentro de /packs/<packId>/media/
      alt: string;
      caption?: string;
    }
  | {
      type: 'mermaid';
      payload: string;  // Código Mermaid (flowchart, mindmap, etc.)
      caption?: string;
    }
  | {
      type: 'chart';
      chartKind: 'line' | 'bar' | 'area';
      xLabel: string;
      yLabel: string;
      seriesName: string;
      data: ChartDataPoint[];
      caption?: string;
    };

/* ============================================================================
 * 3. INTRODUÇÃO DE TÓPICOS NOVOS (topic_primers.json)
 * ============================================================================ */

export interface TopicPrimer {
  topicId: string;
  subjectId: string;          // Deve existir em DomainConfig.subjects
  title: string;
  practicalIntuition: string; // Máx. 2 frases conectando teoria ao contexto prático (ex: biomedicina)
  visual: VisualMedia;        // Mapa mental, fluxograma ou gráfico introdutório
  keyAnchors: [string, string, string]; // Exatamente 3 âncoras rápidas de memorização
}

/* ============================================================================
 * 4. FORMULÁRIO POR TÓPICO — NÃO NICHADO (topic_formulas.json)
 * ============================================================================ */

export interface FormulaItem {
  label: string;        // Ex: "Equação de Henderson-Hasselbalch"
  latex: string;        // LaTeX puro (sem delimitadores $), renderizado em displayMode
  variablesNote?: string; // Legenda breve das grandezas (ex: "C: concentração, V: volume")
}

export interface TopicFormulas {
  topicId: string;
  subjectId: string;
  topicTitle: string;
  formulas: FormulaItem[];
}

/* ============================================================================
 * 5. BANCO DE QUESTÕES (questions.json)
 * ============================================================================ */

export type DifficultyLevel = 1 | 2 | 3; // 1 = Fácil, 2 = Média, 3 = Difícil

export interface QuestionOption {
  id: string; // Ex: "a", "b", "c", "d"
  text: string; // Suporta LaTeX inline com $...$
  /**
   * Obrigatório (string não vazia) para TODA alternativa incorreta.
   * Deve ser null para a alternativa correta.
   * INVARIANTE ANTI-SPOILER: nunca revelar ou insinuar qual é a resposta certa.
   */
  wrongExplanation: string | null;
}

export interface CorrectExplanation {
  summary: string; // Explica por que a alternativa correta está certa E por que as demais falham
  visual?: VisualMedia;
  referenceNote?: string; // Referência do material (ex: "Objetivo Módulo 4 — Bioquímica")
}

export interface Question {
  id: string;
  subjectId: string;          // Chave em DomainConfig.subjects
  topicId: string;            // Chave em topic_formulas.json e opcionalmente topic_primers.json
  difficulty: DifficultyLevel;
  estimatedSeconds: number;   // Ex: 45 a 180
  requiresCalculation: boolean; // true = conta à mão; false = conceitual/mental (ônibus)
  statement: string;          // Suporta LaTeX inline ($...$) e bloco ($$...$$)
  media?: VisualMedia;        // Imagem/diagrama/gráfico do enunciado (opcional)
  options: QuestionOption[];  // Mínimo 2, padrão 4 ou 5 alternativas
  correctOptionId: string;    // Deve corresponder exatamente a um options[i].id
  correctExplanation: CorrectExplanation;
}

/* ============================================================================
 * 6. FILA DE FRASES MOTIVACIONAIS (quotes.json)
 * ============================================================================ */

export type QuotePlacement = 'home' | 'end_session' | 'any';

export interface Quote {
  id: string;
  order: number; // Define a sequência determinística da fila circular
  placement: QuotePlacement;
  text: string;
}

/* ============================================================================
 * 7. ESTADO PERSISTIDO LOCALMENTE (IndexedDB / Dexie.js)
 * ============================================================================ */

export interface UserStats {
  packId: string;                   // Chave primária (isola Biomedicina de Graduação)
  sessionNumber: number;            // Contador modular S (incrementa somente em mode === 'daily')
  currentStreak: number;
  longestStreak: number;
  lastCompletedDate: string | null; // Data local ISO "YYYY-MM-DD"
  homeQuoteIndex: number;           // Cursor circular para frases da Home
  endQuoteIndex: number;            // Cursor circular para frases da tela FIM
}

export interface QuestionLog {
  id?: number; // Auto-incremento no Dexie
  packId: string;
  questionId: string;
  topicId: string;
  sessionNumber: number;
  sessionMode: SessionMode;
  wasCorrect: boolean;
  timestamp: number; // Unix epoch em ms
}

export interface UserPreferences {
  packId: string; // Chave primária
  includeCalculations: boolean;
}

/* ============================================================================
 * 8. MÁQUINA DE ESTADOS DA SESSÃO EM MEMÓRIA (SessionController)
 * ============================================================================ */

export type SessionMode = 'daily' | 'calculation_only';
export type SessionType = 'normal' | 'micro_review' | 'macro_review';

export type SessionState =
  | 'idle'
  | 'loading'
  | 'primer'           // Exibindo TopicPrimerView antes da 1ª questão de um tópico inédito
  | 'answering'        // Exibindo enunciado + alternativas limpas + botão Equações
  | 'feedback_wrong'   // Exibindo apenas wrongExplanation da opção clicada (anti-spoiler)
  | 'feedback_correct' // Exibindo correctExplanation completa
  | 'finished';        // Transação atômica concluída; exibindo FIM + frase travada

export type SlotStatus = 'unseen' | 'missed' | 'mastered';

export interface ProgressSlot {
  questionId: string;
  difficulty: DifficultyLevel;
  status: SlotStatus;
}

export interface SessionRuntimeState {
  packId: string;
  mode: SessionMode;
  sessionType: SessionType;
  includeCalculations: boolean;
  state: SessionState;
  slots: ProgressSlot[];          // Vetor fixo de N retângulos (ordem Fácil -> Difícil)
  queue: Question[];              // Fila FIFO ativa (erro faz re-enqueue no final)
  activePrimer: TopicPrimer | null;
  shownPrimerTopicIds: string[];  // Evita repetir o mesmo primer dentro da sessão
  selectedOptionId: string | null;
  displayedOptionIds: string[];   // Ordem visual atual das alternativas (embaralhada no retry)
  isFormulaDrawerOpen: boolean;
  completedQuote: Quote | null;   // Frase travada na transição -> finished (idempotência)
}

/* ============================================================================
 * 9. PACOTE CONSOLIDADO (Loader em Runtime e Validador)
 * ============================================================================ */

export interface DomainPack {
  config: DomainConfig;
  primers: Record<string, TopicPrimer>;
  formulas: Record<string, TopicFormulas>;
  questions: Question[];
  quotes: Quote[];
}
