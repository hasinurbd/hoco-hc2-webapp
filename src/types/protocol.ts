export type CommandCategory =
  | 'playback'
  | 'volume'
  | 'eq'
  | 'mode'
  | 'lighting'
  | 'system'
  | 'telemetry'
  | 'custom';

export type CommandOperation = 'write' | 'writeWithoutResponse' | 'read';

export type CommandStatus = 'standard' | 'verified' | 'template';

export type ChecksumType = 'none' | 'sum8' | 'xor' | 'invsum8' | 'crc8';

export type DashboardBinding =
  | ''
  | 'playback.playPause'
  | 'playback.play'
  | 'playback.pause'
  | 'playback.next'
  | 'playback.previous'
  | 'volume.set'
  | 'volume.up'
  | 'volume.down'
  | 'volume.mute'
  | 'eq.flat'
  | 'eq.bass'
  | 'eq.vocal'
  | 'eq.pop'
  | 'eq.rock'
  | 'eq.jazz'
  | 'mode.bluetooth'
  | 'mode.aux'
  | 'mode.tf'
  | 'mode.usb'
  | 'mode.fm'
  | 'lighting.cycle'
  | 'lighting.on'
  | 'lighting.off'
  | 'lighting.rgb'
  | 'lighting.brightness'
  | 'lighting.effect'
  | 'system.powerOff'
  | 'system.twsPair'
  | 'telemetry.battery'
  | 'telemetry.manufacturer'
  | 'telemetry.model'
  | 'telemetry.firmware';

export type LightingEffect = 'solid' | 'breathing' | 'rainbow' | 'pulse' | 'off';

export interface RgbSettings {
  enabled: boolean;
  hex: string;
  brightness: number;
  effect: LightingEffect;
}

export interface ProtocolCommand {
  id: string;
  name: string;
  category: CommandCategory;
  binding: DashboardBinding;
  serviceUuid: string;
  characteristicUuid: string;
  operation: CommandOperation;
  /** Space-separated hex bytes or tokens like {value}, {r}, {g}, {b}, {brightness}, and {checksum:sum8} */
  payloadTemplate: string;
  checksum: ChecksumType;
  /** Byte offset (0-based) where checksum calculation begins */
  checksumStartOffset?: number;
  minValue?: number;
  maxValue?: number;
  defaultValue?: number;
  status: CommandStatus;
  notes: string;
}

export interface SpeakerProfile {
  schemaVersion: number;
  profileName: string;
  manufacturer: string;
  modelHint: string;
  chipsetNotes: string;
  namePrefixes: string[];
  primaryServiceUuid: string;
  writeCharacteristicUuid: string;
  notifyCharacteristicUuid: string;
  optionalServices: string[];
  updatedAt: string;
  commands: ProtocolCommand[];
}

export type TransportKind = 'web-bluetooth' | 'android-bridge';

export interface DiscoveredCharacteristic {
  uuid: string;
  serviceUuid: string;
  name: string;
  properties: {
    broadcast: boolean;
    read: boolean;
    writeWithoutResponse: boolean;
    write: boolean;
    notify: boolean;
    indicate: boolean;
    authenticatedSignedWrites: boolean;
  };
  subscribed: boolean;
  lastValueHex?: string;
  lastUpdated?: string;
  isRestrictedDfu?: boolean;
}

export interface DiscoveredService {
  uuid: string;
  name: string;
  isPrimary: boolean;
  isRestrictedDfu?: boolean;
  characteristics: DiscoveredCharacteristic[];
}

export interface BleDeviceSummary {
  id: string;
  name: string;
  rssi?: number;
  transport: TransportKind;
}

export interface BleTrafficEntry {
  id: string;
  timestamp: string;
  direction: 'tx' | 'rx' | 'notify' | 'info' | 'error';
  serviceUuid?: string;
  characteristicUuid?: string;
  label: string;
  hex: string;
  ascii: string;
  byteLength: number;
  detail?: string;
}

export interface BridgeConfig {
  baseUrl: string;
  token: string;
  selectedDeviceId: string;
}

export interface ActiveWriteChannel {
  serviceUuid: string;
  characteristicUuid: string;
  label: string;
  writeWithoutResponse: boolean;
}

export interface CommandFeedback {
  kind: 'ok' | 'error';
  text: string;
  hex?: string;
  timestamp: string;
}
