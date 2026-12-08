import type { DomainPack } from '../../../orchestrator/CONTRACTS';
import { validateDomainPack } from './packValidator';
import { db, type StudyEngineDB } from './schema';

export interface PackListingItem {
  packId: string;
  title: string;
  version: string;
  source: 'embedded' | 'custom';
}

export interface EmbeddedPackDescriptor {
  packId: string;
  title: string;
  version: string;
}

const ACTIVE_PACK_META_KEY = 'activePackId';

async function fetchPackJsonFile(basePath: string, filename: string, packId: string): Promise<unknown> {
  const url = `${basePath}${filename}`;
  let response: Response;
  try {
    response = await fetch(url);
  } catch (err) {
    throw new Error(
      `Falha de rede ao carregar "${filename}" do pacote "${packId}" em ${url}: ${(err as Error).message}`
    );
  }

  if (!response.ok) {
    throw new Error(
      `Erro HTTP ${response.status} ao carregar "${filename}" do pacote "${packId}" (${url}).`
    );
  }

  try {
    return (await response.json()) as unknown;
  } catch (err) {
    throw new Error(
      `JSON inválido em "${filename}" do pacote "${packId}": ${(err as Error).message}`
    );
  }
}

export async function loadEmbeddedPack(packId: string): Promise<DomainPack> {
  const rawBase = import.meta.env.BASE_URL || '/';
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const basePath = `${normalizedBase}packs/${encodeURIComponent(packId)}/`;

  const [config, primers, formulas, questions, quotes] = await Promise.all([
    fetchPackJsonFile(basePath, 'domain_config.json', packId),
    fetchPackJsonFile(basePath, 'topic_primers.json', packId),
    fetchPackJsonFile(basePath, 'topic_formulas.json', packId),
    fetchPackJsonFile(basePath, 'questions.json', packId),
    fetchPackJsonFile(basePath, 'quotes.json', packId),
  ]);

  const validation = validateDomainPack({
    config,
    primers,
    formulas,
    questions,
    quotes,
  });

  if (!validation.ok) {
    throw new Error(
      `Pacote embutido "${packId}" inválido:\n- ${validation.errors.join('\n- ')}`
    );
  }

  return validation.pack;
}

export async function importCustomPackJson(
  rawJsonText: string,
  database: StudyEngineDB = db
): Promise<DomainPack> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText) as unknown;
  } catch (err) {
    throw new Error(`Arquivo JSON inválido: ${(err as Error).message}`);
  }

  const validation = validateDomainPack(parsed);
  if (!validation.ok) {
    throw new Error(`Pacote customizado inválido:\n- ${validation.errors.join('\n- ')}`);
  }

  const pack = validation.pack;
  await database.customPacks.put({
    packId: pack.config.packId,
    importedAt: Date.now(),
    pack,
  });

  return pack;
}

export async function deleteCustomPack(
  packId: string,
  database: StudyEngineDB = db
): Promise<void> {
  await database.customPacks.delete(packId);
}

export async function listAvailablePacks(
  embedded: EmbeddedPackDescriptor[],
  database: StudyEngineDB = db
): Promise<PackListingItem[]> {
  const customRecords = await database.customPacks.toArray();
  const itemsById = new Map<string, PackListingItem>();

  for (const item of embedded) {
    itemsById.set(item.packId, {
      packId: item.packId,
      title: item.title,
      version: item.version,
      source: 'embedded',
    });
  }

  for (const record of customRecords) {
    itemsById.set(record.packId, {
      packId: record.packId,
      title: record.pack.config.title,
      version: record.pack.config.version,
      source: 'custom',
    });
  }

  return Array.from(itemsById.values());
}

export async function getActivePackId(
  database: StudyEngineDB = db
): Promise<string | null> {
  const record = await database.appMeta.get(ACTIVE_PACK_META_KEY);
  return record ? record.value : null;
}

export async function setActivePackId(
  packId: string,
  database: StudyEngineDB = db
): Promise<void> {
  await database.appMeta.put({
    key: ACTIVE_PACK_META_KEY,
    value: packId,
  });
}

export async function loadPackById(
  packId: string,
  embedded: EmbeddedPackDescriptor[],
  database: StudyEngineDB = db
): Promise<DomainPack> {
  const customRecord = await database.customPacks.get(packId);
  if (customRecord) {
    return customRecord.pack;
  }

  if (embedded.length > 0 && !embedded.some((item) => item.packId === packId)) {
    throw new Error(`Pacote "${packId}" não encontrado entre pacotes locais ou embutidos.`);
  }

  return loadEmbeddedPack(packId);
}
