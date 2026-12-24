import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ChecksumType,
  CommandCategory,
  CommandOperation,
  CommandStatus,
  DashboardBinding,
  ProtocolCommand,
  SpeakerProfile,
} from '../src/types/protocol.ts';
import { createDefaultProtocol } from './defaultProtocol.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const PROTOCOL_FILE = path.resolve(DATA_DIR, 'hoco-protocol.json');
const MAX_COMMANDS = 200;

const UUID_REGEX =
  /^([0-9a-fA-F]{4}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
const PAYLOAD_TOKEN_REGEX =
  /^([0-9a-fA-F]{2}|\{(?:value(?::hex)?|r|g|b|brightness)\}|\{checksum:(?:sum8|xor|crc8|invsum8)\})$/;
const ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

const VALID_CATEGORIES = new Set<CommandCategory>([
  'playback',
  'volume',
  'eq',
  'mode',
  'lighting',
  'system',
  'telemetry',
  'custom',
]);

const VALID_OPERATIONS = new Set<CommandOperation>([
  'write',
  'writeWithoutResponse',
  'read',
]);

const VALID_STATUSES = new Set<CommandStatus>(['standard', 'verified', 'template']);

const VALID_CHECKSUMS = new Set<ChecksumType>([
  'none',
  'sum8',
  'xor',
  'invsum8',
  'crc8',
]);

const VALID_BINDINGS = new Set<DashboardBinding>([
  '',
  'playback.playPause',
  'playback.play',
  'playback.pause',
  'playback.next',
  'playback.previous',
  'volume.set',
  'volume.up',
  'volume.down',
  'volume.mute',
  'eq.flat',
  'eq.bass',
  'eq.vocal',
  'eq.pop',
  'eq.rock',
  'eq.jazz',
  'mode.bluetooth',
  'mode.aux',
  'mode.tf',
  'mode.usb',
  'mode.fm',
  'lighting.cycle',
  'lighting.on',
  'lighting.off',
  'lighting.rgb',
  'lighting.brightness',
  'lighting.effect',
  'system.powerOff',
  'system.twsPair',
  'telemetry.battery',
  'telemetry.manufacturer',
  'telemetry.model',
  'telemetry.firmware',
]);

function assertSafeDataPath(targetPath: string): void {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Resolved path escapes protocol storage directory.');
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function readString(
  obj: Record<string, unknown>,
  key: string,
  maxLength: number,
  fallback = '',
): string {
  const raw = obj[key];
  if (raw === undefined || raw === null) {
    return fallback;
  }
  if (typeof raw !== 'string') {
    throw new Error(`Field "${key}" must be a string.`);
  }
  const trimmed = raw.trim();
  if (trimmed.length > maxLength) {
    throw new Error(`Field "${key}" exceeds maximum length of ${maxLength}.`);
  }
  return trimmed;
}

function normalizeUuid(value: string, fieldName: string): string {
  const cleaned = value.trim().toLowerCase();
  if (!UUID_REGEX.test(cleaned)) {
    throw new Error(`Field "${fieldName}" must be a valid 16-bit or 128-bit BLE UUID.`);
  }
  if (cleaned.length === 4) {
    return `0000${cleaned}-0000-1000-8000-00805f9b34fb`;
  }
  return cleaned;
}

function normalizePayloadTemplate(value: string, operation: CommandOperation): string {
  const collapsed = value.trim().replace(/\s+/g, ' ');
  if (operation === 'read' && collapsed === '') {
    return '';
  }
  if (collapsed === '') {
    throw new Error('Write commands require at least one hex byte in payloadTemplate.');
  }
  const tokens = collapsed.split(' ');
  if (tokens.length > 128) {
    throw new Error('payloadTemplate cannot exceed 128 bytes/tokens.');
  }
  for (const token of tokens) {
    if (!PAYLOAD_TOKEN_REGEX.test(token)) {
      throw new Error(
        `Invalid payload token "${token}". Use 2-digit hex bytes or {value}, {r}, {g}, {b}, {brightness}, {checksum:sum8|xor|invsum8|crc8}.`,
      );
    }
  }
  return tokens
    .map((token) => (token.startsWith('{') ? token : token.toUpperCase()))
    .join(' ');
}

function readOptionalInt(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | undefined {
  const raw = obj[key];
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw)) {
    throw new Error(`Field "${key}" must be an integer.`);
  }
  if (raw < min || raw > max) {
    throw new Error(`Field "${key}" must be between ${min} and ${max}.`);
  }
  return raw;
}

export function validateCommandInput(
  input: unknown,
  existingId?: string,
): ProtocolCommand {
  if (!isPlainObject(input)) {
    throw new Error('Command payload must be a JSON object.');
  }

  const rawId = existingId ?? readString(input, 'id', 64, '');
  const id = rawId || `cmd-${crypto.randomBytes(6).toString('hex')}`;
  if (!ID_REGEX.test(id)) {
    throw new Error('Command id may only contain letters, numbers, hyphens, and underscores.');
  }

  const name = readString(input, 'name', 80);
  if (!name) {
    throw new Error('Command name is required.');
  }

  const category = readString(input, 'category', 24) as CommandCategory;
  if (!VALID_CATEGORIES.has(category)) {
    throw new Error(`Unsupported command category "${category}".`);
  }

  const binding = readString(input, 'binding', 40, '') as DashboardBinding;
  if (!VALID_BINDINGS.has(binding)) {
    throw new Error(`Unsupported dashboard binding "${binding}".`);
  }

  const operation = readString(input, 'operation', 32) as CommandOperation;
  if (!VALID_OPERATIONS.has(operation)) {
    throw new Error(`Unsupported operation "${operation}".`);
  }

  const serviceUuid = normalizeUuid(readString(input, 'serviceUuid', 64), 'serviceUuid');
  const characteristicUuid = normalizeUuid(
    readString(input, 'characteristicUuid', 64),
    'characteristicUuid',
  );

  const payloadTemplate = normalizePayloadTemplate(
    readString(input, 'payloadTemplate', 512, ''),
    operation,
  );

  const checksum = readString(input, 'checksum', 16, 'none') as ChecksumType;
  if (!VALID_CHECKSUMS.has(checksum)) {
    throw new Error(`Unsupported checksum type "${checksum}".`);
  }

  const checksumStartOffset = readOptionalInt(input, 'checksumStartOffset', 0, 64);
  const minValue = readOptionalInt(input, 'minValue', 0, 255);
  const maxValue = readOptionalInt(input, 'maxValue', 0, 255);
  const defaultValue = readOptionalInt(input, 'defaultValue', 0, 255);

  if (minValue !== undefined && maxValue !== undefined && minValue > maxValue) {
    throw new Error('minValue cannot be greater than maxValue.');
  }

  const status = readString(input, 'status', 20, 'template') as CommandStatus;
  if (!VALID_STATUSES.has(status)) {
    throw new Error(`Unsupported command status "${status}".`);
  }

  const notes = readString(input, 'notes', 400, '');

  const command: ProtocolCommand = {
    id,
    name,
    category,
    binding,
    serviceUuid,
    characteristicUuid,
    operation,
    payloadTemplate,
    checksum,
    status,
    notes,
  };

  if (checksumStartOffset !== undefined) {
    command.checksumStartOffset = checksumStartOffset;
  }
  if (minValue !== undefined) {
    command.minValue = minValue;
  }
  if (maxValue !== undefined) {
    command.maxValue = maxValue;
  }
  if (defaultValue !== undefined) {
    command.defaultValue = defaultValue;
  }

  return command;
}

export function validateProfileInput(input: unknown): SpeakerProfile {
  if (!isPlainObject(input)) {
    throw new Error('Protocol profile must be a JSON object.');
  }

  const profileName = readString(input, 'profileName', 100);
  if (!profileName) {
    throw new Error('profileName is required.');
  }

  const manufacturer = readString(input, 'manufacturer', 60, 'Hoco');
  const modelHint = readString(input, 'modelHint', 100, '');
  const chipsetNotes = readString(input, 'chipsetNotes', 600, '');

  const rawPrefixes = input.namePrefixes;
  if (!Array.isArray(rawPrefixes) || rawPrefixes.length > 20) {
    throw new Error('namePrefixes must be an array of up to 20 strings.');
  }
  const namePrefixes = rawPrefixes
    .map((item) => {
      if (typeof item !== 'string') {
        throw new Error('Each name prefix must be a string.');
      }
      return item.trim().slice(0, 32);
    })
    .filter(Boolean);

  const primaryServiceUuid = normalizeUuid(
    readString(input, 'primaryServiceUuid', 64),
    'primaryServiceUuid',
  );
  const writeCharacteristicUuid = normalizeUuid(
    readString(input, 'writeCharacteristicUuid', 64),
    'writeCharacteristicUuid',
  );
  const notifyCharacteristicUuid = normalizeUuid(
    readString(input, 'notifyCharacteristicUuid', 64),
    'notifyCharacteristicUuid',
  );

  const rawOptional = input.optionalServices;
  if (!Array.isArray(rawOptional) || rawOptional.length > 40) {
    throw new Error('optionalServices must be an array of up to 40 UUIDs.');
  }
  const optionalServices = Array.from(
    new Set(
      rawOptional.map((uuid, idx) => {
        if (typeof uuid !== 'string') {
          throw new Error(`optionalServices[${idx}] must be a string.`);
        }
        return normalizeUuid(uuid, `optionalServices[${idx}]`);
      }),
    ),
  );

  const rawCommands = input.commands;
  if (!Array.isArray(rawCommands) || rawCommands.length > MAX_COMMANDS) {
    throw new Error(`commands must be an array of up to ${MAX_COMMANDS} items.`);
  }

  const seenIds = new Set<string>();
  const commands = rawCommands.map((entry) => {
    const cmd = validateCommandInput(entry);
    if (seenIds.has(cmd.id)) {
      throw new Error(`Duplicate command id "${cmd.id}".`);
    }
    seenIds.add(cmd.id);
    return cmd;
  });

  return {
    schemaVersion: 1,
    profileName,
    manufacturer,
    modelHint,
    chipsetNotes,
    namePrefixes,
    primaryServiceUuid,
    writeCharacteristicUuid,
    notifyCharacteristicUuid,
    optionalServices,
    updatedAt: new Date().toISOString(),
    commands,
  };
}

function writeProtocolAtomic(profile: SpeakerProfile): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  assertSafeDataPath(PROTOCOL_FILE);
  const tempFile = path.resolve(
    DATA_DIR,
    `.hoco-protocol.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );
  assertSafeDataPath(tempFile);
  fs.writeFileSync(tempFile, JSON.stringify(profile, null, 2) + '\n', 'utf8');
  fs.renameSync(tempFile, PROTOCOL_FILE);
}

export function loadProtocol(): SpeakerProfile {
  assertSafeDataPath(PROTOCOL_FILE);
  if (!fs.existsSync(PROTOCOL_FILE)) {
    const seeded = createDefaultProtocol();
    writeProtocolAtomic(seeded);
    return seeded;
  }

  try {
    const raw = fs.readFileSync(PROTOCOL_FILE, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    return validateProfileInput(parsed);
  } catch {
    const seeded = createDefaultProtocol();
    writeProtocolAtomic(seeded);
    return seeded;
  }
}

export function saveProtocol(profile: SpeakerProfile): SpeakerProfile {
  const validated = validateProfileInput(profile);
  writeProtocolAtomic(validated);
  return validated;
}

export function updateProfileMetadata(patch: unknown): SpeakerProfile {
  if (!isPlainObject(patch)) {
    throw new Error('Metadata update must be a JSON object.');
  }
  const current = loadProtocol();
  return saveProtocol({
    ...current,
    profileName: patch.profileName !== undefined ? (patch.profileName as string) : current.profileName,
    manufacturer: patch.manufacturer !== undefined ? (patch.manufacturer as string) : current.manufacturer,
    modelHint: patch.modelHint !== undefined ? (patch.modelHint as string) : current.modelHint,
    chipsetNotes: patch.chipsetNotes !== undefined ? (patch.chipsetNotes as string) : current.chipsetNotes,
    namePrefixes: patch.namePrefixes !== undefined ? (patch.namePrefixes as string[]) : current.namePrefixes,
    primaryServiceUuid:
      patch.primaryServiceUuid !== undefined
        ? (patch.primaryServiceUuid as string)
        : current.primaryServiceUuid,
    writeCharacteristicUuid:
      patch.writeCharacteristicUuid !== undefined
        ? (patch.writeCharacteristicUuid as string)
        : current.writeCharacteristicUuid,
    notifyCharacteristicUuid:
      patch.notifyCharacteristicUuid !== undefined
        ? (patch.notifyCharacteristicUuid as string)
        : current.notifyCharacteristicUuid,
    optionalServices:
      patch.optionalServices !== undefined
        ? (patch.optionalServices as string[])
        : current.optionalServices,
  });
}

export function upsertCommand(input: unknown, existingId?: string): {
  profile: SpeakerProfile;
  command: ProtocolCommand;
} {
  const current = loadProtocol();
  const command = validateCommandInput(input, existingId);
  const idx = current.commands.findIndex((item) => item.id === command.id);

  let nextCommands: ProtocolCommand[];
  if (idx >= 0) {
    nextCommands = current.commands.map((item, i) => (i === idx ? command : item));
  } else {
    if (current.commands.length >= MAX_COMMANDS) {
      throw new Error(`Maximum of ${MAX_COMMANDS} commands reached.`);
    }
    nextCommands = [...current.commands, command];
  }

  const profile = saveProtocol({
    ...current,
    commands: nextCommands,
  });

  return { profile, command };
}

export function deleteCommand(id: string): SpeakerProfile {
  if (!ID_REGEX.test(id)) {
    throw new Error('Invalid command identifier.');
  }
  const current = loadProtocol();
  const nextCommands = current.commands.filter((item) => item.id !== id);
  if (nextCommands.length === current.commands.length) {
    throw new Error(`Command "${id}" not found.`);
  }
  return saveProtocol({
    ...current,
    commands: nextCommands,
  });
}

export function resetProtocol(): SpeakerProfile {
  const seeded = createDefaultProtocol();
  writeProtocolAtomic(seeded);
  return seeded;
}

export function getProtocolFilePath(): string {
  return path.relative(process.cwd(), PROTOCOL_FILE);
}
