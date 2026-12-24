import type { ProtocolCommand, SpeakerProfile } from '../types/protocol';

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed with HTTP ${res.status}`);
  }
  return data;
}

export async function fetchProtocol(): Promise<SpeakerProfile> {
  const res = await fetch('/api/protocol', { headers: { Accept: 'application/json' } });
  return parseJson<SpeakerProfile>(res);
}

export async function updateProtocolMetadata(
  patch: Partial<Omit<SpeakerProfile, 'commands' | 'schemaVersion' | 'updatedAt'>>,
): Promise<SpeakerProfile> {
  const res = await fetch('/api/protocol/metadata', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJson<SpeakerProfile>(res);
}

export async function createProtocolCommand(
  command: Omit<ProtocolCommand, 'id'> & { id?: string },
): Promise<{ profile: SpeakerProfile; command: ProtocolCommand }> {
  const res = await fetch('/api/protocol/commands', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  return parseJson<{ profile: SpeakerProfile; command: ProtocolCommand }>(res);
}

export async function updateProtocolCommand(
  id: string,
  command: Omit<ProtocolCommand, 'id'>,
): Promise<{ profile: SpeakerProfile; command: ProtocolCommand }> {
  const res = await fetch(`/api/protocol/commands/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  return parseJson<{ profile: SpeakerProfile; command: ProtocolCommand }>(res);
}

export async function deleteProtocolCommand(id: string): Promise<SpeakerProfile> {
  const res = await fetch(`/api/protocol/commands/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return parseJson<SpeakerProfile>(res);
}

export async function importProtocolJson(profile: unknown): Promise<SpeakerProfile> {
  const res = await fetch('/api/protocol/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  return parseJson<SpeakerProfile>(res);
}

export async function resetProtocolJson(): Promise<SpeakerProfile> {
  const res = await fetch('/api/protocol/reset', { method: 'POST' });
  return parseJson<SpeakerProfile>(res);
}
