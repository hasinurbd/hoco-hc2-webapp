import type { ChecksumType, ProtocolCommand } from '../types/protocol';

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}

export function dataViewToBytes(view: DataView): Uint8Array {
  return new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength));
}

export function bytesToAscii(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
    .join('');
}

export function bytesToUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\0+$/, '');
  } catch {
    return bytesToAscii(bytes);
  }
}

export function parseHexString(input: string): Uint8Array {
  const cleaned = input.replace(/0x/gi, '').replace(/[,:\-_]/g, ' ').trim();
  if (!cleaned) {
    return new Uint8Array(0);
  }
  const hasSpaces = /\s/.test(cleaned);
  let pairs: string[];
  if (hasSpaces) {
    pairs = cleaned.split(/\s+/).filter(Boolean);
    for (const token of pairs) {
      if (!/^[0-9a-fA-F]{1,2}$/.test(token)) {
        throw new Error(`Invalid hex byte "${token}".`);
      }
    }
  } else {
    if (cleaned.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(cleaned)) {
      throw new Error('Continuous hex string must contain an even number of hex digits.');
    }
    pairs = cleaned.match(/.{2}/g) ?? [];
  }
  return new Uint8Array(pairs.map((p) => Number.parseInt(p, 16)));
}

export function parseInputBytes(
  input: string,
  encoding: 'hex' | 'utf8' | 'dec',
): Uint8Array {
  if (encoding === 'utf8') {
    return new TextEncoder().encode(input);
  }
  if (encoding === 'dec') {
    const trimmed = input.trim();
    if (!trimmed) return new Uint8Array(0);
    const parts = trimmed.split(/[\s,]+/).filter(Boolean);
    const values = parts.map((part) => {
      if (!/^\d+$/.test(part)) {
        throw new Error(`Invalid decimal byte "${part}".`);
      }
      const n = Number(part);
      if (n < 0 || n > 255) {
        throw new Error(`Decimal byte "${part}" must be between 0 and 255.`);
      }
      return n;
    });
    return new Uint8Array(values);
  }
  return parseHexString(input);
}

export function computeChecksum(
  bytes: number[] | Uint8Array,
  type: ChecksumType,
  startOffset = 0,
): number {
  const slice = Array.from(bytes).slice(Math.max(0, startOffset));
  switch (type) {
    case 'sum8':
      return slice.reduce((acc, b) => (acc + b) & 0xff, 0);
    case 'invsum8':
      return (~slice.reduce((acc, b) => (acc + b) & 0xff, 0)) & 0xff;
    case 'xor':
      return slice.reduce((acc, b) => acc ^ (b & 0xff), 0);
    case 'crc8': {
      // CRC-8/MAXIM (poly 0x31, init 0x00, reflected 0x8C)
      let crc = 0x00;
      for (const byte of slice) {
        crc ^= byte & 0xff;
        for (let i = 0; i < 8; i++) {
          crc = crc & 1 ? (crc >>> 1) ^ 0x8c : crc >>> 1;
        }
      }
      return crc & 0xff;
    }
    case 'none':
    default:
      return 0;
  }
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return { r: 59, g: 130, b: 246 };
  }
  return {
    r: Number.parseInt(clean.slice(0, 2), 16),
    g: Number.parseInt(clean.slice(2, 4), 16),
    b: Number.parseInt(clean.slice(4, 6), 16),
  };
}

export interface PayloadParams {
  value?: number;
  r?: number;
  g?: number;
  b?: number;
  brightness?: number;
}

export function compileCommandPayload(
  command: Pick<
    ProtocolCommand,
    'payloadTemplate' | 'checksum' | 'checksumStartOffset' | 'minValue' | 'maxValue' | 'defaultValue'
  >,
  valueOrParams?: number | PayloadParams,
): Uint8Array {
  const template = command.payloadTemplate.trim();
  if (!template) {
    return new Uint8Array(0);
  }
  const params: PayloadParams =
    typeof valueOrParams === 'number' ? { value: valueOrParams } : (valueOrParams ?? {});
  const tokens = template.split(/\s+/).filter(Boolean);
  const out: number[] = [];
  const startOffset = command.checksumStartOffset ?? 0;

  const clampByte = (val: number, min = 0, max = 255) =>
    Math.max(min, Math.min(max, Math.round(val))) & 0xff;

  for (const token of tokens) {
    if (token === '{value}' || token === '{value:hex}') {
      const raw = params.value ?? command.defaultValue ?? command.minValue ?? 0;
      out.push(clampByte(raw, command.minValue ?? 0, command.maxValue ?? 255));
      continue;
    }
    if (token === '{r}') {
      out.push(clampByte(params.r ?? 0));
      continue;
    }
    if (token === '{g}') {
      out.push(clampByte(params.g ?? 0));
      continue;
    }
    if (token === '{b}') {
      out.push(clampByte(params.b ?? 0));
      continue;
    }
    if (token === '{brightness}') {
      const raw = params.brightness ?? params.value ?? command.defaultValue ?? 80;
      out.push(clampByte(raw, command.minValue ?? 0, command.maxValue ?? 100));
      continue;
    }

    const csMatch = /^\{checksum:(sum8|xor|invsum8|crc8)\}$/.exec(token);
    if (csMatch) {
      const csType = csMatch[1] as ChecksumType;
      out.push(computeChecksum(out, csType, startOffset));
      continue;
    }

    if (!/^[0-9a-fA-F]{2}$/.test(token)) {
      throw new Error(`Invalid template token "${token}".`);
    }
    out.push(Number.parseInt(token, 16));
  }

  return new Uint8Array(out);
}

export function formatTimestamp(date = new Date()): string {
  return date.toTimeString().slice(0, 8) + '.' + String(date.getMilliseconds()).padStart(3, '0');
}
