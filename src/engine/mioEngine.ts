export interface FsConfigEntry {
  path: string;
  uid: string;
  gid: string;
  mode: string;
  extra?: string;
}

export interface FileContextEntry {
  pattern: string;
  context: string;
}

export function parseFsConfig(content: string): FsConfigEntry[] {
  const entries: FsConfigEntry[] = [];
  if (!content) return entries;
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts.length >= 4) {
      entries.push({
        path: parts[0],
        uid: parts[1],
        gid: parts[2],
        mode: parts[3],
        extra: parts.slice(4).join(' ') || undefined,
      });
    }
  }
  return entries;
}

export function escapeSelinuxRegex(rawPath: string): string {
  return rawPath.replace(/[.+*?^${}()|[\]\\]/g, '\\$&');
}

export function upsertFsConfigEntry(
  existingContent: string,
  newEntry: FsConfigEntry
): { content: string; added: boolean; updated: boolean } {
  const entries = parseFsConfig(existingContent);
  const idx = entries.findIndex((e) => e.path === newEntry.path);
  let added = false;
  let updated = false;

  if (idx >= 0) {
    entries[idx] = newEntry;
    updated = true;
  } else {
    entries.push(newEntry);
    added = true;
  }

  entries.sort((a, b) => a.path.localeCompare(b.path));
  const content =
    entries
      .map((e) => [e.path, e.uid, e.gid, e.mode, e.extra].filter(Boolean).join(' '))
      .join('\n') + '\n';

  return { content, added, updated };
}

export function parseFileContexts(content: string): FileContextEntry[] {
  const entries: FileContextEntry[] = [];
  if (!content) return entries;
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(\S+)\s+(u:object_r:\S+)$/);
    if (match) {
      entries.push({ pattern: match[1], context: match[2] });
    }
  }
  return entries;
}

export function upsertFileContextEntry(
  existingContent: string,
  rawPath: string,
  context: string
): { content: string; added: boolean } {
  const pattern = escapeSelinuxRegex(rawPath);
  const entries = parseFileContexts(existingContent);
  const existingIdx = entries.findIndex((e) => e.pattern === pattern);
  let added = false;

  if (existingIdx >= 0) {
    entries[existingIdx] = { pattern, context };
  } else {
    entries.push({ pattern, context });
    added = true;
  }

  const content = entries.map((e) => `${e.pattern} ${e.context}`).join('\n') + '\n';
  return { content, added };
}

export function validateMioConfigIntegrity(
  fsConfigContent: string,
  fileContextsContent: string
): { valid: boolean; errors: string[]; entryCount: number; contextCount: number } {
  const fsEntries = parseFsConfig(fsConfigContent);
  const ctxEntries = parseFileContexts(fileContextsContent);
  const errors: string[] = [];

  const seenPaths = new Set<string>();
  for (const e of fsEntries) {
    if (seenPaths.has(e.path)) {
      errors.push(`Entrée fs_config en doublon : ${e.path}`);
    }
    seenPaths.add(e.path);
    if (!/^[0-7]{3,4}$/.test(e.mode)) {
      errors.push(`Mode octal invalide (${e.mode}) pour ${e.path}`);
    }
  }

  for (const c of ctxEntries) {
    if (!c.context.startsWith('u:object_r:')) {
      errors.push(`Contexte SELinux invalide : ${c.context}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    entryCount: fsEntries.length,
    contextCount: ctxEntries.length,
  };
}

export function isPathConfinedToRoot(baseDir: string, candidatePath: string): boolean {
  const normBase = baseDir.replace(/\/+$/, '');
  const normCandidate = candidatePath.replace(/\/+$/, '');
  if (normCandidate === normBase) return true;
  if (normCandidate.includes('..')) return false;
  return normCandidate.startsWith(normBase + '/');
}
