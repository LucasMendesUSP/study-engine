import { z } from 'zod';
import type {
  ChartDataPoint,
  DomainConfig,
  DomainPack,
  FormulaItem,
  Question,
  Quote,
  TopicFormulas,
  TopicPrimer,
  VisualMedia,
} from '../../../orchestrator/CONTRACTS';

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
  packId: z
    .string()
    .regex(/^[a-z0-9_-]+$/, 'packId deve usar apenas minúsculas, números, _ ou -'),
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
  subjects: z
    .record(z.string().min(1), SubjectThemeSchema)
    .refine((obj) => Object.keys(obj).length > 0, 'Deve existir ao menos 1 matéria em subjects'),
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

const FormulaItemSchema = z.object({
  label: z.string().min(1),
  latex: z.string().min(1),
  variablesNote: z.string().optional(),
});

const TopicFormulasSchema = z.object({
  topicId: z.string().min(1),
  subjectId: z.string().min(1),
  topicTitle: z.string().min(1),
  formulas: z.array(FormulaItemSchema),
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

const DomainPackSchema = z.object({
  config: DomainConfigSchema,
  primers: z.record(z.string(), TopicPrimerSchema),
  formulas: z.record(z.string(), TopicFormulasSchema),
  questions: z.array(QuestionSchema).min(1),
  quotes: z.array(QuoteSchema),
});

type ParsedVisualMedia = z.infer<typeof VisualMediaSchema>;

function normalizeVisualMedia(media: ParsedVisualMedia): VisualMedia {
  switch (media.type) {
    case 'none':
      return { type: 'none' };
    case 'image':
      return {
        type: 'image',
        src: media.src,
        alt: media.alt,
        ...(media.caption !== undefined ? { caption: media.caption } : {}),
      };
    case 'mermaid':
      return {
        type: 'mermaid',
        payload: media.payload,
        ...(media.caption !== undefined ? { caption: media.caption } : {}),
      };
    case 'chart': {
      const data: ChartDataPoint[] = media.data.map((pt) => ({
        x: pt.x,
        y: pt.y,
        ...(pt.label !== undefined ? { label: pt.label } : {}),
      }));
      return {
        type: 'chart',
        chartKind: media.chartKind,
        xLabel: media.xLabel,
        yLabel: media.yLabel,
        seriesName: media.seriesName,
        data,
        ...(media.caption !== undefined ? { caption: media.caption } : {}),
      };
    }
  }
}

function normalizeDomainPack(parsed: z.infer<typeof DomainPackSchema>): DomainPack {
  const config: DomainConfig = {
    packId: parsed.config.packId,
    version: parsed.config.version,
    title: parsed.config.title,
    targetSessionSeconds: parsed.config.targetSessionSeconds,
    timeBudgetSlackFactor: parsed.config.timeBudgetSlackFactor,
    reviewRules: {
      microInterval: parsed.config.reviewRules.microInterval,
      macroInterval: parsed.config.reviewRules.macroInterval,
      ...(parsed.config.reviewRules.macroBatchSize !== undefined
        ? { macroBatchSize: parsed.config.reviewRules.macroBatchSize }
        : {}),
    },
    homeAppearance: {
      showMotivationalHeader: parsed.config.homeAppearance.showMotivationalHeader,
      backgroundImage: parsed.config.homeAppearance.backgroundImage,
      backgroundOpacity: parsed.config.homeAppearance.backgroundOpacity,
      backgroundBlendMode: parsed.config.homeAppearance.backgroundBlendMode,
      defaultIncludeCalculations: parsed.config.homeAppearance.defaultIncludeCalculations,
      fallbackEndQuote: parsed.config.homeAppearance.fallbackEndQuote,
      ...(parsed.config.homeAppearance.backgroundHex !== undefined
        ? { backgroundHex: parsed.config.homeAppearance.backgroundHex }
        : {}),
      ...(parsed.config.homeAppearance.accentHex !== undefined
        ? { accentHex: parsed.config.homeAppearance.accentHex }
        : {}),
      ...(parsed.config.homeAppearance.surfaceBorderHex !== undefined
        ? { surfaceBorderHex: parsed.config.homeAppearance.surfaceBorderHex }
        : {}),
    },
    subjects: parsed.config.subjects,
    ...(parsed.config.curriculum !== undefined
      ? {
          curriculum: {
            ...(parsed.config.curriculum.unlockThreshold !== undefined
              ? { unlockThreshold: parsed.config.curriculum.unlockThreshold }
              : {}),
            ...(parsed.config.curriculum.focusSingleTopic !== undefined
              ? { focusSingleTopic: parsed.config.curriculum.focusSingleTopic }
              : {}),
            topics: parsed.config.curriculum.topics.map((t) => ({
              topicId: t.topicId,
              order: t.order,
              prerequisites: [...t.prerequisites],
              ...(t.stage !== undefined ? { stage: t.stage } : {}),
            })),
          },
        }
      : {}),
  };

  const primers: Record<string, TopicPrimer> = {};
  for (const [key, primer] of Object.entries(parsed.primers)) {
    primers[key] = {
      topicId: primer.topicId,
      subjectId: primer.subjectId,
      title: primer.title,
      practicalIntuition: primer.practicalIntuition,
      visual: normalizeVisualMedia(primer.visual),
      keyAnchors: primer.keyAnchors,
    };
  }

  const formulas: Record<string, TopicFormulas> = {};
  for (const [key, topic] of Object.entries(parsed.formulas)) {
    const items: FormulaItem[] = topic.formulas.map((f) => ({
      label: f.label,
      latex: f.latex,
      ...(f.variablesNote !== undefined ? { variablesNote: f.variablesNote } : {}),
    }));
    formulas[key] = {
      topicId: topic.topicId,
      subjectId: topic.subjectId,
      topicTitle: topic.topicTitle,
      formulas: items,
    };
  }

  const questions: Question[] = parsed.questions.map((q) => ({
    id: q.id,
    subjectId: q.subjectId,
    topicId: q.topicId,
    difficulty: q.difficulty,
    estimatedSeconds: q.estimatedSeconds,
    requiresCalculation: q.requiresCalculation,
    statement: q.statement,
    ...(q.media !== undefined ? { media: normalizeVisualMedia(q.media) } : {}),
    options: q.options,
    correctOptionId: q.correctOptionId,
    correctExplanation: {
      summary: q.correctExplanation.summary,
      ...(q.correctExplanation.visual !== undefined
        ? { visual: normalizeVisualMedia(q.correctExplanation.visual) }
        : {}),
      ...(q.correctExplanation.referenceNote !== undefined
        ? { referenceNote: q.correctExplanation.referenceNote }
        : {}),
    },
  }));

  const quotes: Quote[] = parsed.quotes;

  return { config, primers, formulas, questions, quotes };
}

export function validateDomainPack(
  raw: unknown
): { ok: true; pack: DomainPack } | { ok: false; errors: string[] } {
  const parsed = DomainPackSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map(
        (issue) => `[SCHEMA ${issue.path.join('.') || 'root'}] ${issue.message}`
      ),
    };
  }

  const pack = normalizeDomainPack(parsed.data);
  const errors: string[] = [];
  const subjectIds = new Set(Object.keys(pack.config.subjects));

  if (pack.config.reviewRules.macroInterval <= pack.config.reviewRules.microInterval) {
    errors.push('[CONFIG] macroInterval deve ser estritamente maior que microInterval.');
  }

  if (pack.config.curriculum !== undefined) {
    const curriculumTopics = pack.config.curriculum.topics;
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

    for (const q of pack.questions) {
      if (!topicNodeMap.has(q.topicId)) {
        errors.push(
          `[CURRICULUM] Questão "${q.id}" usa topicId "${q.topicId}", ausente em domain_config.curriculum.topics.`
        );
      }
    }
  }

  for (const [key, topic] of Object.entries(pack.formulas)) {
    if (key !== topic.topicId) {
      errors.push(`[FORMULAS] Chave "${key}" diverge de topicId "${topic.topicId}".`);
    }
    if (!subjectIds.has(topic.subjectId)) {
      errors.push(
        `[FORMULAS] topic "${key}" referencia subjectId inexistente "${topic.subjectId}".`
      );
    }
  }

  for (const [key, primer] of Object.entries(pack.primers)) {
    if (key !== primer.topicId) {
      errors.push(`[PRIMERS] Chave "${key}" diverge de topicId "${primer.topicId}".`);
    }
    if (!subjectIds.has(primer.subjectId)) {
      errors.push(
        `[PRIMERS] primer "${key}" referencia subjectId inexistente "${primer.subjectId}".`
      );
    }
  }

  const seenQuestionIds = new Set<string>();
  for (const q of pack.questions) {
    if (seenQuestionIds.has(q.id)) {
      errors.push(`[QUESTÕES] ID duplicado: "${q.id}".`);
    }
    seenQuestionIds.add(q.id);

    if (!subjectIds.has(q.subjectId)) {
      errors.push(`[QUESTÃO ${q.id}] subjectId "${q.subjectId}" não existe em domain_config.json.`);
    }

    if (q.requiresCalculation && !pack.formulas[q.topicId]) {
      errors.push(
        `[QUESTÃO ${q.id}] requiresCalculation=true, mas topicId "${q.topicId}" não existe em topic_formulas.json.`
      );
    }

    const optionIds = new Set<string>();
    let correctMatches = 0;

    for (const opt of q.options) {
      if (optionIds.has(opt.id)) {
        errors.push(`[QUESTÃO ${q.id}] option.id duplicado: "${opt.id}".`);
      }
      optionIds.add(opt.id);

      if (opt.id === q.correctOptionId) {
        correctMatches += 1;
        if (opt.wrongExplanation !== null) {
          errors.push(
            `[QUESTÃO ${q.id}] alternativa correta "${opt.id}" deve ter wrongExplanation = null.`
          );
        }
      } else if (opt.wrongExplanation === null || opt.wrongExplanation.trim().length === 0) {
        errors.push(
          `[QUESTÃO ${q.id}] alternativa incorreta "${opt.id}" exige wrongExplanation preenchido.`
        );
      }
    }

    if (correctMatches !== 1) {
      errors.push(
        `[QUESTÃO ${q.id}] correctOptionId "${q.correctOptionId}" deve corresponder a exatamente 1 alternativa (encontradas: ${correctMatches}).`
      );
    }
  }

  const seenQuoteIds = new Set<string>();
  for (const qt of pack.quotes) {
    if (seenQuoteIds.has(qt.id)) {
      errors.push(`[QUOTES] ID duplicado: "${qt.id}".`);
    }
    seenQuoteIds.add(qt.id);
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, pack };
}
