import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DomainPack, Quote, UserStats } from '../../../orchestrator/CONTRACTS';
import {
  commitSessionCompletionAtomic,
  createStudyEngineDB,
  deleteCustomPack,
  getActivePackId,
  getOrInitUserPreferences,
  getOrInitUserStats,
  getPackLogs,
  getSeenTopicIds,
  importCustomPackJson,
  listAvailablePacks,
  loadPackById,
  recordQuestionLog,
  setActivePackId,
  updateIncludeCalculations,
  validateDomainPack,
  type StudyEngineDB,
} from './index';

function loadTemplateMockPack(): DomainPack {
  const dir = path.resolve('public/packs/_template_mock');
  return {
    config: JSON.parse(fs.readFileSync(path.join(dir, 'domain_config.json'), 'utf-8')),
    primers: JSON.parse(fs.readFileSync(path.join(dir, 'topic_primers.json'), 'utf-8')),
    formulas: JSON.parse(fs.readFileSync(path.join(dir, 'topic_formulas.json'), 'utf-8')),
    questions: JSON.parse(fs.readFileSync(path.join(dir, 'questions.json'), 'utf-8')),
    quotes: JSON.parse(fs.readFileSync(path.join(dir, 'quotes.json'), 'utf-8')),
  };
}

let dbCounter = 0;
const createdDbs: StudyEngineDB[] = [];

function createTestDb(): StudyEngineDB {
  dbCounter += 1;
  const testDb = createStudyEngineDB(`test-study-engine-${dbCounter}-${Date.now()}`);
  createdDbs.push(testDb);
  return testDb;
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (createdDbs.length > 0) {
    const instance = createdDbs.pop();
    if (instance) {
      await instance.delete();
    }
  }
});

describe('validateDomainPack', () => {
  it('validates the _template_mock domain pack', () => {
    const raw = loadTemplateMockPack();
    const res = validateDomainPack(raw);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.pack.config.packId).toBe('_template_mock');
      expect(res.pack.questions.length).toBeGreaterThan(0);
    }
  });

  it('rejects macroInterval <= microInterval, missing formulas on calc, and spoiler/missing wrongExplanation', () => {
    const broken = loadTemplateMockPack();
    broken.config.reviewRules.macroInterval = broken.config.reviewRules.microInterval;
    const calcQ = broken.questions.find((q) => q.requiresCalculation);
    expect(calcQ).toBeDefined();
    if (calcQ) {
      delete broken.formulas[calcQ.topicId];
      const wrongOpt = calcQ.options.find((o) => o.id !== calcQ.correctOptionId);
      if (wrongOpt) {
        wrongOpt.wrongExplanation = '   ';
      }
      const rightOpt = calcQ.options.find((o) => o.id === calcQ.correctOptionId);
      if (rightOpt) {
        rightOpt.wrongExplanation = 'should be null';
      }
    }

    const res = validateDomainPack(broken);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes('macroInterval'))).toBe(true);
      expect(res.errors.some((e) => e.includes('requiresCalculation=true'))).toBe(true);
      expect(res.errors.some((e) => e.includes('wrongExplanation = null'))).toBe(true);
      expect(res.errors.some((e) => e.includes('wrongExplanation preenchido'))).toBe(true);
    }
  });
});

describe('packLoader & appMeta', () => {
  it('imports, lists, loads, activates, and deletes custom packs via IndexedDB', async () => {
    const testDb = createTestDb();
    const mockPack = loadTemplateMockPack();
    const customPack: DomainPack = {
      ...mockPack,
      config: {
        ...mockPack.config,
        packId: 'custom_test_pack',
        title: 'Custom Pack Test',
      },
    };

    expect(await getActivePackId(testDb)).toBeNull();

    const imported = await importCustomPackJson(JSON.stringify(customPack), testDb);
    expect(imported.config.packId).toBe('custom_test_pack');

    await setActivePackId('custom_test_pack', testDb);
    expect(await getActivePackId(testDb)).toBe('custom_test_pack');

    const embedded = [{ packId: '_template_mock', title: 'Mock', version: '1.0.0' }];
    const listing = await listAvailablePacks(embedded, testDb);
    expect(listing).toEqual([
      { packId: '_template_mock', title: 'Mock', version: '1.0.0', source: 'embedded' },
      { packId: 'custom_test_pack', title: 'Custom Pack Test', version: '1.0.0', source: 'custom' },
    ]);

    const loaded = await loadPackById('custom_test_pack', embedded, testDb);
    expect(loaded.config.title).toBe('Custom Pack Test');

    await deleteCustomPack('custom_test_pack', testDb);
    const listingAfterDelete = await listAvailablePacks(embedded, testDb);
    expect(listingAfterDelete).toHaveLength(1);
  });

  it('loads embedded pack via fetch and validates it', async () => {
    const mockPack = loadTemplateMockPack();
    const fileMap: Record<string, unknown> = {
      'domain_config.json': mockPack.config,
      'topic_primers.json': mockPack.primers,
      'topic_formulas.json': mockPack.formulas,
      'questions.json': mockPack.questions,
      'quotes.json': mockPack.quotes,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const filename = url.split('/').pop() ?? '';
        const body = fileMap[filename];
        if (!body) {
          return new Response(null, { status: 404, statusText: 'Not Found' });
        }
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );

    const testDb = createTestDb();
    const loaded = await loadPackById(
      '_template_mock',
      [{ packId: '_template_mock', title: 'Study Engine (Mock)', version: '1.0.0' }],
      testDb
    );
    expect(loaded.config.packId).toBe('_template_mock');
  });
});

describe('repositories', () => {
  it('isolates stats, preferences, logs, seen topics, and performs atomic session commits', async () => {
    const testDb = createTestDb();

    const statsA = await getOrInitUserStats('pack_a', testDb);
    expect(statsA).toEqual({
      packId: 'pack_a',
      sessionNumber: 0,
      currentStreak: 0,
      longestStreak: 0,
      lastCompletedDate: null,
      homeQuoteIndex: 0,
      endQuoteIndex: 0,
    });

    const prefsA = await getOrInitUserPreferences('pack_a', false, testDb);
    expect(prefsA.includeCalculations).toBe(false);
    const updatedPrefsA = await updateIncludeCalculations('pack_a', true, testDb);
    expect(updatedPrefsA.includeCalculations).toBe(true);

    const logId = await recordQuestionLog(
      {
        packId: 'pack_a',
        questionId: 'q1',
        topicId: 'topic_1',
        sessionNumber: 1,
        sessionMode: 'daily',
        wasCorrect: false,
        timestamp: 1000,
      },
      testDb
    );
    expect(logId).toBeGreaterThan(0);

    await recordQuestionLog(
      {
        packId: 'pack_b',
        questionId: 'q99',
        topicId: 'topic_99',
        sessionNumber: 1,
        sessionMode: 'daily',
        wasCorrect: true,
        timestamp: 2000,
      },
      testDb
    );

    const logsA = await getPackLogs('pack_a', testDb);
    expect(logsA).toHaveLength(1);
    expect(logsA[0]?.questionId).toBe('q1');

    const seenA = await getSeenTopicIds('pack_a', testDb);
    expect(seenA.has('topic_1')).toBe(true);
    expect(seenA.has('topic_99')).toBe(false);

    const quote: Quote = {
      id: 'q-end',
      order: 0,
      placement: 'end_session',
      text: 'Concluído!',
    };

    const commitRes = await commitSessionCompletionAtomic(
      {
        packId: 'pack_a',
        mode: 'daily',
        todayLocal: '2026-12-07',
        quotes: [quote],
        fallbackEndQuote: 'Fallback',
        computeNextStats: (current: UserStats) => ({
          stats: {
            ...current,
            sessionNumber: current.sessionNumber + 1,
            currentStreak: 1,
            longestStreak: 1,
            lastCompletedDate: '2026-12-07',
            endQuoteIndex: current.endQuoteIndex + 1,
            homeQuoteIndex: current.homeQuoteIndex + 1,
          },
          completedQuote: quote,
        }),
      },
      testDb
    );

    expect(commitRes.stats.sessionNumber).toBe(1);
    expect(commitRes.completedQuote.id).toBe('q-end');

    const reloadedStatsA = await getOrInitUserStats('pack_a', testDb);
    expect(reloadedStatsA.sessionNumber).toBe(1);
    expect(reloadedStatsA.currentStreak).toBe(1);
  });

  it('validates curriculum DAGs and optional homeAppearance theme colors, rejecting cycles and missing nodes', () => {
    const validPack = loadTemplateMockPack();
    const firstTopic = validPack.questions[0]?.topicId ?? 'topic_alpha';
    const distinctTopics = Array.from(new Set(validPack.questions.map((q) => q.topicId)));

    validPack.config.homeAppearance.backgroundHex = '#FFF1F2';
    validPack.config.homeAppearance.accentHex = '#BE123C';
    validPack.config.homeAppearance.surfaceBorderHex = '#FECDD3';
    validPack.config.curriculum = {
      unlockThreshold: 0.75,
      focusSingleTopic: false,
      topics: distinctTopics.map((topicId, idx) => ({
        topicId,
        order: idx + 1,
        stage: 'Fase 1',
        prerequisites: idx === 0 ? [] : [firstTopic],
      })),
    };

    const validRes = validateDomainPack(validPack);
    expect(validRes.ok).toBe(true);
    if (validRes.ok) {
      expect(validRes.pack.config.homeAppearance.backgroundHex).toBe('#FFF1F2');
      expect(validRes.pack.config.curriculum?.topics.length).toBe(distinctTopics.length);
    }

    // Rejects cyclic prerequisite graph (A -> B -> A)
    const cyclicPack = structuredClone(validPack);
    cyclicPack.config.curriculum = {
      topics: distinctTopics.map((topicId, idx) => ({
        topicId,
        order: idx + 1,
        prerequisites:
          distinctTopics.length >= 2 && idx === 0
            ? [distinctTopics[1]!]
            : idx === 1
              ? [firstTopic]
              : [],
      })),
    };
    if (distinctTopics.length === 1) {
      cyclicPack.config.curriculum.topics[0]!.prerequisites = [firstTopic];
    }
    const cyclicRes = validateDomainPack(cyclicPack);
    expect(cyclicRes.ok).toBe(false);
    if (!cyclicRes.ok) {
      expect(cyclicRes.errors.some((e) => e.includes('[CURRICULUM]'))).toBe(true);
    }

    // Rejects nonexistent prerequisite and missing question topicId
    const brokenRefPack = structuredClone(validPack);
    brokenRefPack.config.curriculum = {
      topics: [
        {
          topicId: firstTopic,
          order: 1,
          prerequisites: ['nao-existe'],
        },
      ],
    };
    const brokenRes = validateDomainPack(brokenRefPack);
    expect(brokenRes.ok).toBe(false);
    if (!brokenRes.ok) {
      expect(brokenRes.errors.some((e) => e.includes('pré-requisito inexistente'))).toBe(true);
    }
  });
});
