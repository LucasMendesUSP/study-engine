export {
  db,
  createStudyEngineDB,
  StudyEngineDB,
  type StoredCustomPack,
  type AppMetaRecord,
} from './schema';

export { validateDomainPack } from './packValidator';

export {
  loadEmbeddedPack,
  importCustomPackJson,
  deleteCustomPack,
  listAvailablePacks,
  getActivePackId,
  setActivePackId,
  loadPackById,
  type PackListingItem,
  type EmbeddedPackDescriptor,
} from './packLoader';

export {
  getOrInitUserStats,
  getOrInitUserPreferences,
  updateIncludeCalculations,
  recordQuestionLog,
  getPackLogs,
  getSeenTopicIds,
  commitSessionCompletionAtomic,
  type AtomicSessionCommitInput,
} from './repositories';
