import type {
  CurriculumTopicNode,
  DomainPack,
  Question,
  QuestionLog,
} from '../../../orchestrator/CONTRACTS.ts';

export const DEFAULT_UNLOCK_THRESHOLD = 0.75;

export type TopicUnlockState = 'completed' | 'in_progress' | 'locked';

export interface CurriculumTopicStatus {
  topicId: string;
  order: number;
  stage?: string;
  subjectId: string | null;
  title: string;
  prerequisites: string[];
  missingPrerequisites: string[];
  totalInPool: number;
  masteredInPool: number;
  requiredCount: number;
  hasQuestionsInPool: boolean;
  status: TopicUnlockState;
}

/**
 * Returns a `topicId -> order` lookup map when `pack.config.curriculum` is configured.
 */
export function getTopicOrderIndex(pack: DomainPack): Map<string, number> {
  const orderMap = new Map<string, number>();
  const topics = pack.config.curriculum?.topics;
  if (topics === undefined) {
    return orderMap;
  }

  for (const node of topics) {
    orderMap.set(node.topicId, node.order);
  }
  return orderMap;
}

function resolveTopicMetadata(
  pack: DomainPack,
  topicId: string,
): { subjectId: string | null; title: string } {
  const primer = pack.primers[topicId];
  const formula = pack.formulas[topicId];
  const question = pack.questions.find((q) => q.topicId === topicId);

  const subjectId =
    primer?.subjectId ?? formula?.subjectId ?? question?.subjectId ?? null;
  const title = primer?.title ?? formula?.topicTitle ?? topicId;

  return { subjectId, title };
}

/**
 * Computes the completion and unlock state of every curriculum topic against
 * the current mode's `pool` and historical `logs`.
 */
export function getCurriculumStatus(
  pack: DomainPack,
  logs: QuestionLog[],
  pool: Question[],
): CurriculumTopicStatus[] {
  const curriculum = pack.config.curriculum;
  if (curriculum === undefined || curriculum.topics.length === 0) {
    return [];
  }

  const rawThreshold = curriculum.unlockThreshold ?? DEFAULT_UNLOCK_THRESHOLD;
  const threshold =
    rawThreshold > 0 && rawThreshold <= 1
      ? rawThreshold
      : DEFAULT_UNLOCK_THRESHOLD;

  const sortedNodes: CurriculumTopicNode[] = [...curriculum.topics].sort(
    (a, b) => a.order - b.order || a.topicId.localeCompare(b.topicId),
  );

  const masteredQuestionIds = new Set<string>();
  for (const log of logs) {
    if (log.packId === pack.config.packId && log.wasCorrect) {
      masteredQuestionIds.add(log.questionId);
    }
  }

  const countsByTopic = new Map<
    string,
    { totalInPool: number; masteredInPool: number; requiredCount: number }
  >();
  for (const node of sortedNodes) {
    countsByTopic.set(node.topicId, {
      totalInPool: 0,
      masteredInPool: 0,
      requiredCount: 0,
    });
  }

  for (const q of pool) {
    const counts = countsByTopic.get(q.topicId);
    if (counts === undefined) {
      continue;
    }
    counts.totalInPool += 1;
    if (masteredQuestionIds.has(q.id)) {
      counts.masteredInPool += 1;
    }
  }

  for (const counts of countsByTopic.values()) {
    counts.requiredCount =
      counts.totalInPool === 0 ? 0 : Math.ceil(counts.totalInPool * threshold);
  }

  const nodeMap = new Map(sortedNodes.map((node) => [node.topicId, node]));
  const satisfiedMemo = new Map<string, boolean>();
  const visiting = new Set<string>();

  const isTopicSatisfied = (topicId: string): boolean => {
    const cached = satisfiedMemo.get(topicId);
    if (cached !== undefined) {
      return cached;
    }
    if (visiting.has(topicId)) {
      return false;
    }

    const node = nodeMap.get(topicId);
    if (node === undefined) {
      return true;
    }

    visiting.add(topicId);
    let prereqsSatisfied = true;
    for (const prereq of node.prerequisites) {
      if (!isTopicSatisfied(prereq)) {
        prereqsSatisfied = false;
        break;
      }
    }
    visiting.delete(topicId);

    const counts = countsByTopic.get(topicId);
    const localCompleted =
      counts === undefined ||
      counts.totalInPool === 0 ||
      counts.masteredInPool >= counts.requiredCount;

    const result = prereqsSatisfied && localCompleted;
    satisfiedMemo.set(topicId, result);
    return result;
  };

  return sortedNodes.map((node) => {
    const counts = countsByTopic.get(node.topicId) ?? {
      totalInPool: 0,
      masteredInPool: 0,
      requiredCount: 0,
    };
    const missingPrerequisites = node.prerequisites.filter(
      (prereqId) => !isTopicSatisfied(prereqId),
    );

    let status: TopicUnlockState;
    if (missingPrerequisites.length > 0) {
      status = 'locked';
    } else if (
      counts.totalInPool === 0 ||
      counts.masteredInPool >= counts.requiredCount
    ) {
      status = 'completed';
    } else {
      status = 'in_progress';
    }

    const { subjectId, title } = resolveTopicMetadata(pack, node.topicId);

    return {
      topicId: node.topicId,
      order: node.order,
      ...(node.stage !== undefined ? { stage: node.stage } : {}),
      subjectId,
      title,
      prerequisites: [...node.prerequisites],
      missingPrerequisites,
      totalInPool: counts.totalInPool,
      masteredInPool: counts.masteredInPool,
      requiredCount: counts.requiredCount,
      hasQuestionsInPool: counts.totalInPool > 0,
      status,
    };
  });
}
