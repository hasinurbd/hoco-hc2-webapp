import type { ProtocolCommand, SpeakerProfile } from '../types/protocol';
import { createDefaultProtocol } from './defaultProtocol';

const PROTOCOL_STORAGE_KEY = 'hocolink.protocol.v1';
const MAX_COMMANDS = 200;

let useLocalStore = false;

function hasForbiddenKeys(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some(hasForbiddenKeys);
  }
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return true;
    }
    if (hasForbiddenKeys((value as Record<string, unknown>)[key])) {
      return true;
    }
  }
  return false;
}

function extractErrorMessage(data: unknown, status: number): string {
  if (typeof data === 'string' && data.trim()) {
    return data.trim();
  }
  if (typeof data === 'object' && data !== null) {
    const record = data as Record<string, unknown>;
    const err = record.error;
    if (typeof err === 'string' && err.trim()) {
      return err.trim();
    }
    if (typeof err === 'object' && err !== null) {
      const nested = err as Record<string, unknown>;
      if (typeof nested.message === 'string' && nested.message.trim()) {
        return nested.message.trim();
      }
      if (typeof nested.code === 'string' && nested.code.trim()) {
        return `${nested.code.trim()} (HTTP ${status})`;
      }
    }
    if (typeof record.message === 'string' && record.message.trim()) {
      return record.message.trim();
    }
  }
  return `Request failed with HTTP ${status}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidLocalProfile(value: unknown): value is SpeakerProfile {
  if (!isPlainObject(value) || hasForbiddenKeys(value)) {
    return false;
  }
  return (
    typeof value.profileName === 'string' &&
    value.profileName.trim().length > 0 &&
    typeof value.primaryServiceUuid === 'string' &&
    typeof value.writeCharacteristicUuid === 'string' &&
    typeof value.notifyCharacteristicUuid === 'string' &&
    Array.isArray(value.namePrefixes) &&
    Array.isArray(value.optionalServices) &&
    Array.isArray(value.commands)
  );
}

function readLocalProtocol(): SpeakerProfile {
  try {
    const raw = localStorage.getItem(PROTOCOL_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidLocalProfile(parsed)) {
        return parsed;
      }
    }
  } catch {
    // Fall back to default profile if storage is unavailable or corrupted
  }
  const seeded = createDefaultProtocol();
  writeLocalProtocol(seeded);
  return seeded;
}

function writeLocalProtocol(profile: SpeakerProfile): SpeakerProfile {
  const next: SpeakerProfile = {
    ...profile,
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(PROTOCOL_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private browsing errors
  }
  return next;
}

function generateCommandId(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `cmd-${hex}`;
}

function isUnavailableApiResponse(res: Response): boolean {
  return res.status === 404 || res.status === 405 || res.status === 501;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  if (useLocalStore) {
    return null;
  }

  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    // Network unreachable (offline or static deployment without API routes)
    useLocalStore = true;
    return null;
  }

  if (isUnavailableApiResponse(res)) {
    useLocalStore = true;
    return null;
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    // Static SPA hosts may serve index.html (200 text/html) for /api/* paths
    useLocalStore = true;
    return null;
  }

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(extractErrorMessage(data, res.status));
  }
  if (data === null) {
    useLocalStore = true;
    return null;
  }
  return data as T;
}

export async function fetchProtocol(): Promise<SpeakerProfile> {
  const remote = await requestJson<SpeakerProfile>('/api/protocol', {
    headers: { Accept: 'application/json' },
  });
  if (remote && isValidLocalProfile(remote)) {
    return remote;
  }
  useLocalStore = true;
  return readLocalProtocol();
}

export async function updateProtocolMetadata(
  patch: Partial<Omit<SpeakerProfile, 'commands' | 'schemaVersion' | 'updatedAt'>>,
): Promise<SpeakerProfile> {
  const remote = await requestJson<SpeakerProfile>('/api/protocol/metadata', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (remote) {
    return remote;
  }
  const current = readLocalProtocol();
  return writeLocalProtocol({
    ...current,
    ...patch,
    commands: current.commands,
  });
}

export async function createProtocolCommand(
  command: Omit<ProtocolCommand, 'id'> & { id?: string },
): Promise<{ profile: SpeakerProfile; command: ProtocolCommand }> {
  const remote = await requestJson<{ profile: SpeakerProfile; command: ProtocolCommand }>(
    '/api/protocol/commands',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    },
  );
  if (remote) {
    return remote;
  }
  const current = readLocalProtocol();
  if (current.commands.length >= MAX_COMMANDS) {
    throw new Error(`Maximum of ${MAX_COMMANDS} commands reached.`);
  }
  const nextCommand: ProtocolCommand = {
    ...command,
    id: command.id?.trim() || generateCommandId(),
  };
  const existingIdx = current.commands.findIndex((c) => c.id === nextCommand.id);
  const commands =
    existingIdx >= 0
      ? current.commands.map((c, i) => (i === existingIdx ? nextCommand : c))
      : [...current.commands, nextCommand];
  const profile = writeLocalProtocol({ ...current, commands });
  return { profile, command: nextCommand };
}

export async function updateProtocolCommand(
  id: string,
  command: Omit<ProtocolCommand, 'id'>,
): Promise<{ profile: SpeakerProfile; command: ProtocolCommand }> {
  const remote = await requestJson<{ profile: SpeakerProfile; command: ProtocolCommand }>(
    `/api/protocol/commands/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    },
  );
  if (remote) {
    return remote;
  }
  const current = readLocalProtocol();
  const nextCommand: ProtocolCommand = { ...command, id };
  const idx = current.commands.findIndex((c) => c.id === id);
  const commands =
    idx >= 0
      ? current.commands.map((c, i) => (i === idx ? nextCommand : c))
      : [...current.commands, nextCommand];
  const profile = writeLocalProtocol({ ...current, commands });
  return { profile, command: nextCommand };
}

export async function deleteProtocolCommand(id: string): Promise<SpeakerProfile> {
  const remote = await requestJson<SpeakerProfile>(
    `/api/protocol/commands/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  if (remote) {
    return remote;
  }
  const current = readLocalProtocol();
  const commands = current.commands.filter((c) => c.id !== id);
  if (commands.length === current.commands.length) {
    throw new Error(`Command "${id}" not found.`);
  }
  return writeLocalProtocol({ ...current, commands });
}

export async function importProtocolJson(profile: unknown): Promise<SpeakerProfile> {
  const remote = await requestJson<SpeakerProfile>('/api/protocol/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  if (remote) {
    return remote;
  }
  if (!isValidLocalProfile(profile)) {
    throw new Error('Invalid protocol JSON structure.');
  }
  return writeLocalProtocol(profile);
}

export async function resetProtocolJson(): Promise<SpeakerProfile> {
  const remote = await requestJson<SpeakerProfile>('/api/protocol/reset', {
    method: 'POST',
  });
  if (remote) {
    return remote;
  }
  return writeLocalProtocol(createDefaultProtocol());
}
