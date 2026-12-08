// scripts/validate_pack.ts
// Uso: npx tsx scripts/validate_pack.ts public/packs/biomed_objetivo

import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import katex from 'katex';
import 'katex/contrib/mhchem'; // Habilita comandos químicos \ce{...} e \pu{...} no dry-run

/* ============================================================================
 * 1. SCHEMAS ZOD (Espelho estrito de orchestrator/CONTRACTS.ts)
 * ============================================================================ */

const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Deve ser uma cor hexadecimal válida (#RRGGBB)');

const SubjectThemeSchema = z.object({
  name: z.string().min(1),
  primaryHex: HexColorSchema,
  surfaceHex: HexColorSchema,
  borderHex: HexColorSchema,
  textOnSurfaceHex: HexColorSchema,
});

const CurriculumTopicNodeSchema = z.object({
  topicId: z.string().min(1),
  order: z.number().int().min(1),
  prerequisites: z.array(z.string().min(1)),
  stage: z.string().min(1).optional(),
});

const CurriculumConfigSchema = z.object({
  unlockThreshold: z.number().gt(0).lte(1).optional(),
  focusSingleTopic: z.boolean().optional(),
  topics: z.array(CurriculumTopicNodeSchema).min(1),
});

const DomainConfigSchema = z.object({
  packId: z.string().regex(/^[a-z0-9_-]+$/, 'packId deve usar apenas minúsculas, números, _ ou -'),
  version: z.string().min(1),
  title: z.string().min(1),
  targetSessionSeconds: z.number().int().positive(),
  timeBudgetSlackFactor: z.number().gt(0).lte(1),
  reviewRules: z.object({
    microInterval: z.number().int().min(2),
    macroInterval: z.number().int().min(5),
    macroBatchSize: z.number().int().positive().optional(),
  }),
  homeAppearance: z.object({
    showMotivationalHeader: z.boolean(),
    backgroundImage: z.string().min(1).nullable(),
    backgroundOpacity: z.number().min(0).max(1),
    backgroundBlendMode: z.enum(['normal', 'luminosity', 'multiply', 'soft-light']),
    defaultIncludeCalculations: z.boolean(),
    fallbackEndQuote: z.string().min(1),
    backgroundHex: HexColorSchema.optional(),
    accentHex: HexColorSchema.optional(),
    surfaceBorderHex: HexColorSchema.optional(),
  }),
  subjects: z.record(z.string().min(1), SubjectThemeSchema).refine(
    (obj) => Object.keys(obj).length > 0,
    'Deve existir ao menos 1 matéria em subjects'
  ),
  curriculum: CurriculumConfigSchema.optional(),
});

const ChartDataPointSchema = z.object({
  x: z.union([z.number(), z.string()]),
  y: z.number(),
  label: z.string().optional(),
});

const VisualMediaSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({
    type: z.literal('image'),
    src: z.string().min(1),
    alt: z.string().min(1),
    caption: z.string().optional(),
  }),
  z.object({
    type: z.literal('mermaid'),
    payload: z.string().min(5),
    caption: z.string().optional(),
  }),
  z.object({
    type: z.literal('chart'),
    chartKind: z.enum(['line', 'bar', 'area']),
    xLabel: z.string().min(1),
    yLabel: z.string().min(1),
    seriesName: z.string().min(1),
    data: z.array(ChartDataPointSchema).min(2),
    caption: z.string().optional(),
  }),
]);

const TopicPrimerSchema = z.object({
  topicId: z.string().min(1),
  subjectId: z.string().min(1),
  title: z.string().min(1),
  practicalIntuition: z.string().min(10),
  visual: VisualMediaSchema,
  keyAnchors: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)]),
});

const TopicFormulasSchema = z.object({
  topicId: z.string().min(1),
  subjectId: z.string().min(1),
  topicTitle: z.string().min(1),
  formulas: z.array(
    z.object({
      label: z.string().min(1),
      latex: z.string().min(1),
      variablesNote: z.string().optional(),
    })
  ),
});

const QuestionOptionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  wrongExplanation: z.string().nullable(),
});

const QuestionSchema = z.object({
  id: z.string().min(1),
  subjectId: z.string().min(1),
  topicId: z.string().min(1),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  estimatedSeconds: z.number().int().min(15).max(600),
  requiresCalculation: z.boolean(),
  statement: z.string().min(5),
  media: VisualMediaSchema.optional(),
  options: z.array(QuestionOptionSchema).min(2),
  correctOptionId: z.string().min(1),
  correctExplanation: z.object({
    summary: z.string().min(10),
    visual: VisualMediaSchema.optional(),
    referenceNote: z.string().optional(),
  }),
});

const QuoteSchema = z.object({
  id: z.string().min(1),
  order: z.number().int().min(0),
  placement: z.enum(['home', 'end_session', 'any']),
  text: z.string().min(1),
});

/* ============================================================================
 * 2. UTILITÁRIOS DE VALIDAÇÃO (KaTeX, Mermaid e Anti-Spoiler)
 * ============================================================================ */

const errors: string[] = [];
const warnings: string[] = [];

function readJsonFile(packDir: string, filename: string): unknown | null {
  const fullPath = path.join(packDir, filename);
  if (!fs.existsSync(fullPath)) {
    errors.push(`[ARQUIVO AUSENTE] ${filename} não encontrado em ${packDir}`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
  } catch (err) {
    errors.push(`[JSON INVÁLIDO] ${filename}: ${(err as Error).message}`);
    return null;
  }
}

/**
 * Extrai blocos $$...$$ e $...$ de um texto e valida via KaTeX throwOnError.
 */
function validateLatexInText(text: string, contextLabel: string): void {
  // Verifica quantidade par de delimitadores $ não escapados
  const unescapedDollars = text.replace(/\\\$/g, '').match(/\$\$/g);
  const withoutDisplay = text.replace(/\\\$/g, '').replace(/\$\$[\s\S]*?\$\$/g, '');
  const singleDollars = withoutDisplay.match(/\$/g);
  if (singleDollars && singleDollars.length % 2 !== 0) {
    errors.push(`[LATEX DELIMITADOR] ${contextLabel}: quantidade ímpar de '$'`);
    return;
  }

  // Valida blocos display $$...$$
  const displayRegex = /\$\$([\s\S]*?)\$\$/g;
  let match: RegExpExecArray | null;
  while ((match = displayRegex.exec(text)) !== null) {
    const raw = match[1];
    if (raw === undefined) continue;
    const expr = raw.trim();
    try {
      katex.renderToString(expr, { displayMode: true, throwOnError: true });
    } catch (err) {
      errors.push(`[LATEX DISPLAY] ${contextLabel} -> "${expr}": ${(err as Error).message}`);
    }
  }

  // Valida inline $...$
  const inlineRegex = /\$([^$]+?)\$/g;
  while ((match = inlineRegex.exec(withoutDisplay)) !== null) {
    const raw = match[1];
    if (raw === undefined) continue;
    const expr = raw.trim();
    try {
      katex.renderToString(expr, { displayMode: false, throwOnError: true });
    } catch (err) {
      errors.push(`[LATEX INLINE] ${contextLabel} -> "${expr}": ${(err as Error).message}`);
    }
  }

  void unescapedDollars;
}

function validateRawLatexFormula(latex: string, contextLabel: string): void {
  try {
    katex.renderToString(latex, { displayMode: true, throwOnError: true });
  } catch (err) {
    errors.push(`[LATEX FÓRMULA] ${contextLabel} -> "${latex}": ${(err as Error).message}`);
  }
}

function validateVisualMedia(media: z.infer<typeof VisualMediaSchema> | undefined, contextLabel: string): void {
  if (!media || media.type === 'none') return;

  if (media.type === 'mermaid') {
    const trimmed = media.payload.trim();
    const validHeader = /^(flowchart|graph|mindmap|sequenceDiagram|stateDiagram-v2|pie)\b/;
    if (!validHeader.test(trimmed)) {
      errors.push(
        `[MERMAID] ${contextLabel}: diagrama deve iniciar com flowchart, graph, mindmap, sequenceDiagram, stateDiagram-v2 ou pie.`
      );
    }
    // Checagem básica de balanceamento de colchetes
    const opens = (trimmed.match(/\[/g) ?? []).length;
    const closes = (trimmed.match(/\]/g) ?? []).length;
    if (opens !== closes) {
      errors.push(`[MERMAID] ${contextLabel}: colchetes desbalanceados (${opens} '[' vs ${closes} ']').`);
    }
  }
}

const SPOILER_REGEX = /\b(resposta\s+correta|alternativa\s+(certa|correta)|gabarito|opção\s+[a-e]\s+é\s+a\s+correta)\b/i;

const BANNED_JARGON_REGEX =
  /\b(outrossim|consoante|assintoticamente|depreende-se|infere-se|hodierno|exarcebado|inexoravelmente)\b/i;

function checkReadability(text: string, contextLabel: string): void {
  // Remove blocos LaTeX antes de contar palavras
  const cleanText = text.replace(/\$\$[\s\S]*?\$\$/g, ' ').replace(/\$[^$]+?\$/g, ' ');
  const sentences = cleanText.split(/[.!?]+/).filter((s) => s.trim().length > 0);

  for (const s of sentences) {
    const wordCount = s.trim().split(/\s+/).length;
    if (wordCount > 28) {
      warnings.push(
        `[LEGIBILIDADE] ${contextLabel}: frase muito longa (${wordCount} palavras) — quebre em frases menores para leitura no ônibus.`
      );
    }
  }

  if (BANNED_JARGON_REGEX.test(cleanText)) {
    warnings.push(`[LEGIBILIDADE] ${contextLabel}: contém termo rebuscado/vestibulês.`);
  }
}

/* ============================================================================
 * 3. EXECUÇÃO PRINCIPAL
 * ============================================================================ */

function main(): void {
  const packArg = process.argv[2];
  if (!packArg) {
    console.error('Uso: npx tsx scripts/validate_pack.ts <caminho_do_pacote>');
    process.exit(1);
  }

  const packDir = path.resolve(packArg);
  console.log(`\nValidando Domain Pack em: ${packDir}\n`);

  const rawConfig = readJsonFile(packDir, 'domain_config.json');
  const rawPrimers = readJsonFile(packDir, 'topic_primers.json');
  const rawFormulas = readJsonFile(packDir, 'topic_formulas.json');
  const rawQuestions = readJsonFile(packDir, 'questions.json');
  const rawQuotes = readJsonFile(packDir, 'quotes.json');

  // 1. Validação estrutural com Zod
  const parsedConfig = rawConfig ? DomainConfigSchema.safeParse(rawConfig) : null;
  if (parsedConfig && !parsedConfig.success) {
    errors.push(`[SCHEMA domain_config.json] ${parsedConfig.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | ')}`);
  }

  const parsedPrimers = rawPrimers ? z.record(z.string(), TopicPrimerSchema).safeParse(rawPrimers) : null;
  if (parsedPrimers && !parsedPrimers.success) {
    errors.push(`[SCHEMA topic_primers.json] ${parsedPrimers.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | ')}`);
  }

  const parsedFormulas = rawFormulas ? z.record(z.string(), TopicFormulasSchema).safeParse(rawFormulas) : null;
  if (parsedFormulas && !parsedFormulas.success) {
    errors.push(`[SCHEMA topic_formulas.json] ${parsedFormulas.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | ')}`);
  }

  const parsedQuestions = rawQuestions ? z.array(QuestionSchema).min(1).safeParse(rawQuestions) : null;
  if (parsedQuestions && !parsedQuestions.success) {
    errors.push(`[SCHEMA questions.json] ${parsedQuestions.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | ')}`);
  }

  const parsedQuotes = rawQuotes ? z.array(QuoteSchema).safeParse(rawQuotes) : null;
  if (parsedQuotes && !parsedQuotes.success) {
    errors.push(`[SCHEMA quotes.json] ${parsedQuotes.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | ')}`);
  }

  // 2. Validação semântica, referencial e dry-run de LaTeX/Mermaid
  if (parsedConfig?.success && parsedFormulas?.success && parsedPrimers?.success && parsedQuestions?.success && parsedQuotes?.success) {
    const config = parsedConfig.data;
    const subjectIds = new Set(Object.keys(config.subjects));
    const formulaMap = parsedFormulas.data;
    const primerMap = parsedPrimers.data;
    const questions = parsedQuestions.data;
    const quotes = parsedQuotes.data;

    if (config.reviewRules.macroInterval <= config.reviewRules.microInterval) {
      errors.push('[CONFIG] macroInterval deve ser estritamente maior que microInterval.');
    }

    if (config.curriculum !== undefined) {
      const curriculumTopics = config.curriculum.topics;
      const topicNodeMap = new Map<string, (typeof curriculumTopics)[number]>();

      for (const node of curriculumTopics) {
        if (topicNodeMap.has(node.topicId)) {
          errors.push(`[CURRICULUM] topicId duplicado em curriculum.topics: "${node.topicId}".`);
        } else {
          topicNodeMap.set(node.topicId, node);
        }
      }

      for (const node of curriculumTopics) {
        for (const prereq of node.prerequisites) {
          if (prereq === node.topicId) {
            errors.push(`[CURRICULUM] Auto-dependência inválida no tópico "${node.topicId}".`);
          } else if (!topicNodeMap.has(prereq)) {
            errors.push(
              `[CURRICULUM] Tópico "${node.topicId}" referencia pré-requisito inexistente "${prereq}".`
            );
          }
        }
      }

      const visitState = new Map<string, 0 | 1 | 2>();
      const stack: string[] = [];

      const detectCycle = (topicId: string): boolean => {
        const state = visitState.get(topicId) ?? 0;
        if (state === 1) {
          const cycleStart = stack.indexOf(topicId);
          const cyclePath = [...stack.slice(Math.max(0, cycleStart)), topicId].join(' -> ');
          errors.push(`[CURRICULUM] Ciclo detectado nos pré-requisitos: ${cyclePath}.`);
          return true;
        }
        if (state === 2) {
          return false;
        }

        visitState.set(topicId, 1);
        stack.push(topicId);
        const node = topicNodeMap.get(topicId);
        if (node !== undefined) {
          for (const prereq of node.prerequisites) {
            if (prereq !== topicId && topicNodeMap.has(prereq) && detectCycle(prereq)) {
              stack.pop();
              visitState.set(topicId, 2);
              return true;
            }
          }
        }
        stack.pop();
        visitState.set(topicId, 2);
        return false;
      };

      for (const node of curriculumTopics) {
        if ((visitState.get(node.topicId) ?? 0) === 0) {
          detectCycle(node.topicId);
        }
      }

      for (const q of questions) {
        if (!topicNodeMap.has(q.topicId)) {
          errors.push(
            `[CURRICULUM] Questão "${q.id}" usa topicId "${q.topicId}", ausente em domain_config.curriculum.topics.`
          );
        }
      }
    }

    // Valida topic_formulas.json
    for (const [key, topic] of Object.entries(formulaMap)) {
      if (key !== topic.topicId) {
        errors.push(`[FORMULAS] Chave "${key}" diverge de topicId "${topic.topicId}".`);
      }
      if (!subjectIds.has(topic.subjectId)) {
        errors.push(`[FORMULAS] topic "${key}" referencia subjectId inexistente "${topic.subjectId}".`);
      }
      topic.formulas.forEach((f, idx) => {
        validateRawLatexFormula(f.latex, `topic_formulas[${key}].formulas[${idx}] (${f.label})`);
      });
    }

    // Valida topic_primers.json
    for (const [key, primer] of Object.entries(primerMap)) {
      if (key !== primer.topicId) {
        errors.push(`[PRIMERS] Chave "${key}" diverge de topicId "${primer.topicId}".`);
      }
      if (!subjectIds.has(primer.subjectId)) {
        errors.push(`[PRIMERS] primer "${key}" referencia subjectId inexistente "${primer.subjectId}".`);
      }
      validateLatexInText(primer.practicalIntuition, `primer[${key}].practicalIntuition`);
      primer.keyAnchors.forEach((anchor, i) => validateLatexInText(anchor, `primer[${key}].keyAnchors[${i}]`));
      validateVisualMedia(primer.visual, `primer[${key}].visual`);
    }

    // Valida questions.json
    const seenQuestionIds = new Set<string>();
    for (const q of questions) {
      if (seenQuestionIds.has(q.id)) {
        errors.push(`[QUESTÕES] ID duplicado: "${q.id}".`);
      }
      seenQuestionIds.add(q.id);

      if (!subjectIds.has(q.subjectId)) {
        errors.push(`[QUESTÃO ${q.id}] subjectId "${q.subjectId}" não existe em domain_config.json.`);
      }
      if (!formulaMap[q.topicId]) {
        if (q.requiresCalculation) {
          errors.push(`[QUESTÃO ${q.id}] requiresCalculation=true, mas topicId "${q.topicId}" não existe em topic_formulas.json.`);
        } else {
          warnings.push(`[QUESTÃO ${q.id}] topicId "${q.topicId}" não possui entrada em topic_formulas.json (botão Equações ficará oculto).`);
        }
      }
      if (!primerMap[q.topicId]) {
        warnings.push(`[QUESTÃO ${q.id}] topicId "${q.topicId}" não possui introdução visual em topic_primers.json.`);
      }

      validateLatexInText(q.statement, `question[${q.id}].statement`);
      checkReadability(q.statement, `question[${q.id}].statement`);
      validateVisualMedia(q.media, `question[${q.id}].media`);
      validateLatexInText(q.correctExplanation.summary, `question[${q.id}].correctExplanation.summary`);
      checkReadability(q.correctExplanation.summary, `question[${q.id}].correctExplanation.summary`);
      validateVisualMedia(q.correctExplanation.visual, `question[${q.id}].correctExplanation.visual`);

      // Valida alternativas + regra anti-spoiler
      const optionIds = new Set<string>();
      let correctMatches = 0;

      for (const opt of q.options) {
        if (optionIds.has(opt.id)) {
          errors.push(`[QUESTÃO ${q.id}] option.id duplicado: "${opt.id}".`);
        }
        optionIds.add(opt.id);
        validateLatexInText(opt.text, `question[${q.id}].option[${opt.id}].text`);
        checkReadability(opt.text, `question[${q.id}].option[${opt.id}].text`);

        if (opt.id === q.correctOptionId) {
          correctMatches += 1;
          if (opt.wrongExplanation !== null) {
            errors.push(`[QUESTÃO ${q.id}] alternativa correta "${opt.id}" deve ter wrongExplanation = null.`);
          }
        } else {
          if (!opt.wrongExplanation || opt.wrongExplanation.trim().length < 5) {
            errors.push(`[QUESTÃO ${q.id}] alternativa incorreta "${opt.id}" exige wrongExplanation preenchido.`);
          } else {
            validateLatexInText(opt.wrongExplanation, `question[${q.id}].option[${opt.id}].wrongExplanation`);
            checkReadability(opt.wrongExplanation, `question[${q.id}].option[${opt.id}].wrongExplanation`);
            if (SPOILER_REGEX.test(opt.wrongExplanation)) {
              warnings.push(`[ANTI-SPOILER ${q.id}/${opt.id}] wrongExplanation pode estar vazando a resposta: "${opt.wrongExplanation}"`);
            }
          }
        }
      }

      if (correctMatches !== 1) {
        errors.push(`[QUESTÃO ${q.id}] correctOptionId "${q.correctOptionId}" deve corresponder a exatamente 1 alternativa (encontradas: ${correctMatches}).`);
      }
    }

    // Valida quotes.json
    const seenQuoteIds = new Set<string>();
    for (const qt of quotes) {
      if (seenQuoteIds.has(qt.id)) {
        errors.push(`[QUOTES] ID duplicado: "${qt.id}".`);
      }
      seenQuoteIds.add(qt.id);
    }
    const endQuotesCount = quotes.filter((q) => q.placement === 'end_session' || q.placement === 'any').length;
    if (endQuotesCount === 0) {
      warnings.push('[QUOTES] Nenhuma frase para end_session encontrada; será usado fallbackEndQuote.');
    }
  }

  // 4. Relatório final
  if (warnings.length > 0) {
    console.warn(`AVISOS (${warnings.length}):`);
    warnings.forEach((w) => console.warn(`  ! ${w}`));
    console.warn('');
  }

  if (errors.length > 0) {
    console.error(`ERROS BLOQUEANTES (${errors.length}):`);
    errors.forEach((e) => console.error(`  x ${e}`));
    process.exit(1);
  }

  console.log('Validação concluída com sucesso (0 erros bloqueantes).');
  process.exit(0);
}

main();
