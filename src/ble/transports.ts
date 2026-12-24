import type {
  BleDeviceSummary,
  BridgeConfig,
  DiscoveredCharacteristic,
  DiscoveredService,
  TransportKind,
} from '../types/protocol';
import { bytesToHex, dataViewToBytes, parseHexString } from './bytes';
import {
  getCharacteristicDisplayName,
  getServiceDisplayName,
  isRestrictedDfuUuid,
  normalizeBleUuid,
} from './uuids';
import {
  getWebBluetooth,
  type WebBleDevice,
  type WebBleRemoteGATTCharacteristic,
  type WebBleRequestDeviceOptions,
} from './webBluetoothTypes';

export interface NotificationPayload {
  serviceUuid: string;
  characteristicUuid: string;
  bytes: Uint8Array;
}

export interface ConnectOptions {
  namePrefixes?: string[];
  optionalServices?: string[];
  acceptAllDevices?: boolean;
  bridgeConfig?: BridgeConfig;
}

export interface BleTransport {
  readonly kind: TransportKind;
  connect(
    options: ConnectOptions,
    onNotification: (payload: NotificationPayload) => void,
    onDisconnect: (reason?: string) => void,
  ): Promise<BleDeviceSummary>;
  disconnect(): Promise<void>;
  discoverServices(): Promise<DiscoveredService[]>;
  read(serviceUuid: string, characteristicUuid: string): Promise<Uint8Array>;
  write(
    serviceUuid: string,
    characteristicUuid: string,
    bytes: Uint8Array,
    withoutResponse: boolean,
  ): Promise<void>;
  subscribe(serviceUuid: string, characteristicUuid: string): Promise<void>;
  unsubscribe(serviceUuid: string, characteristicUuid: string): Promise<void>;
}

export const COMMON_VENDOR_SERVICES: string[] = [
  '00001800-0000-1000-8000-00805f9b34fb',
  '00001801-0000-1000-8000-00805f9b34fb',
  '0000180a-0000-1000-8000-00805f9b34fb',
  '0000180f-0000-1000-8000-00805f9b34fb',
  '00001812-0000-1000-8000-00805f9b34fb',
  '00001843-0000-1000-8000-00805f9b34fb',
  '00001844-0000-1000-8000-00805f9b34fb',
  '00001848-0000-1000-8000-00805f9b34fb',
  '00001849-0000-1000-8000-00805f9b34fb',
  '0000ae00-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ae3a-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ffe5-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ffb0-0000-1000-8000-00805f9b34fb',
  '0000ffc0-0000-1000-8000-00805f9b34fb',
  '0000ffd0-0000-1000-8000-00805f9b34fb',
  '0000fee0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000feea-0000-1000-8000-00805f9b34fb',
  '0000fd00-0000-1000-8000-00805f9b34fb',
];

export class WebBluetoothTransport implements BleTransport {
  readonly kind: TransportKind = 'web-bluetooth';
  private device: WebBleDevice | null = null;
  private charMap = new Map<string, WebBleRemoteGATTCharacteristic>();
  private listeners = new Map<string, (event: Event) => void>();
  private onNotification: ((payload: NotificationPayload) => void) | null = null;
  private disconnectHandler: (() => void) | null = null;
  private optionalServices: string[] = [];
  private gattQueue: Promise<unknown> = Promise.resolve();

  private keyOf(serviceUuid: string, charUuid: string): string {
    return `${normalizeBleUuid(serviceUuid)}::${normalizeBleUuid(charUuid)}`;
  }

  /**
   * Serializes Web Bluetooth GATT requests so rapid slider drags or concurrent
   * reads never collide with "GATT operation already in progress".
   */
  private runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.gattQueue.then(task, task);
    this.gattQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async connect(
    options: ConnectOptions,
    onNotification: (payload: NotificationPayload) => void,
    onDisconnect: (reason?: string) => void,
  ): Promise<BleDeviceSummary> {
    const bt = getWebBluetooth();
    if (!bt) {
      throw new Error(
        'Web Bluetooth is not available in this browser. Open this app directly in Chrome or Edge on HTTPS or localhost, or switch to Android Bridge.',
      );
    }

    this.onNotification = onNotification;
    const optionalServices = Array.from(
      new Set([
        ...COMMON_VENDOR_SERVICES,
        ...(options.optionalServices ?? []).map((u) => normalizeBleUuid(u)),
      ]),
    );
    this.optionalServices = optionalServices;

    const prefixes = (options.namePrefixes ?? []).map((p) => p.trim()).filter(Boolean);
    const requestOptions: WebBleRequestDeviceOptions =
      !options.acceptAllDevices && prefixes.length > 0
        ? {
            filters: prefixes.map((namePrefix) => ({ namePrefix })),
            optionalServices,
          }
        : {
            acceptAllDevices: true,
            optionalServices,
          };

    // Call requestDevice() synchronously with no prior await so Chromium preserves
    // the transient user-gesture requirement for the Bluetooth permission picker.
    let device: WebBleDevice;
    try {
      device = await bt.requestDevice(requestOptions);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'SecurityError') {
        throw new Error(
          'Bluetooth access was blocked by the browser or preview frame. Open this app in its own Chrome or Edge tab and click Connect Speaker again.',
        );
      }
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        throw new Error(
          'No BLE speaker selected. Confirm Bluetooth is enabled in Windows, disconnect the speaker from other apps/phones, or try Android Bridge if the speaker only uses Classic Bluetooth audio.',
        );
      }
      throw err;
    }

    if (!device.gatt) {
      throw new Error('Selected device does not expose a BLE GATT server.');
    }

    this.cleanup();
    await device.gatt.connect();
    this.device = device;
    this.disconnectHandler = () => {
      this.cleanup();
      onDisconnect('Device disconnected.');
    };
    device.addEventListener('gattserverdisconnected', this.disconnectHandler);

    return {
      id: device.id,
      name: device.name || 'Unnamed BLE Device',
      transport: this.kind,
    };
  }

  private cleanup(): void {
    for (const [key, listener] of this.listeners.entries()) {
      const ch = this.charMap.get(key);
      ch?.removeEventListener('characteristicvaluechanged', listener);
    }
    this.listeners.clear();
    this.charMap.clear();
    if (this.device && this.disconnectHandler) {
      this.device.removeEventListener('gattserverdisconnected', this.disconnectHandler);
    }
    this.disconnectHandler = null;
    this.device = null;
  }

  async disconnect(): Promise<void> {
    const server = this.device?.gatt;
    this.cleanup();
    if (server?.connected) {
      server.disconnect();
    }
  }

  async discoverServices(): Promise<DiscoveredService[]> {
    return this.runExclusive(async () => {
      const server = this.device?.gatt;
      if (!server || !server.connected) {
        throw new Error('Not connected to a Bluetooth device.');
      }

      const serviceMap = new Map<
        string,
        Awaited<ReturnType<typeof server.getPrimaryService>>
      >();

      try {
        const list = await server.getPrimaryServices();
        for (const svc of list) {
          serviceMap.set(normalizeBleUuid(svc.uuid), svc);
        }
      } catch {
        // Fallback to querying individual optional services below
      }

      if (serviceMap.size === 0) {
        for (const uuid of this.optionalServices) {
          try {
            const svc = await server.getPrimaryService(uuid);
            serviceMap.set(normalizeBleUuid(svc.uuid), svc);
          } catch {
            // Service not exposed by this speaker
          }
        }
      }

      const discovered: DiscoveredService[] = [];

      for (const [serviceUuid, svc] of serviceMap.entries()) {
        let rawChars: WebBleRemoteGATTCharacteristic[] = [];
        try {
          rawChars = await svc.getCharacteristics();
        } catch {
          rawChars = [];
        }

        const characteristics: DiscoveredCharacteristic[] = rawChars.map((ch) => {
          const charUuid = normalizeBleUuid(ch.uuid);
          const key = this.keyOf(serviceUuid, charUuid);
          this.charMap.set(key, ch);
          return {
            uuid: charUuid,
            serviceUuid,
            name: getCharacteristicDisplayName(charUuid),
            properties: {
              broadcast: ch.properties.broadcast,
              read: ch.properties.read,
              writeWithoutResponse: ch.properties.writeWithoutResponse,
              write: ch.properties.write,
              notify: ch.properties.notify,
              indicate: ch.properties.indicate,
              authenticatedSignedWrites: ch.properties.authenticatedSignedWrites,
            },
            subscribed: this.listeners.has(key),
            isRestrictedDfu: isRestrictedDfuUuid(charUuid) || isRestrictedDfuUuid(serviceUuid),
          };
        });

        discovered.push({
          uuid: serviceUuid,
          name: getServiceDisplayName(serviceUuid),
          isPrimary: svc.isPrimary,
          isRestrictedDfu: isRestrictedDfuUuid(serviceUuid),
          characteristics,
        });
      }

      return discovered;
    });
  }

  private async resolveCharacteristic(
    serviceUuid: string,
    charUuid: string,
  ): Promise<WebBleRemoteGATTCharacteristic> {
    const key = this.keyOf(serviceUuid, charUuid);
    const cached = this.charMap.get(key);
    if (cached) {
      return cached;
    }
    const server = this.device?.gatt;
    if (!server || !server.connected) {
      throw new Error('Not connected to a Bluetooth device.');
    }
    const svc = await server.getPrimaryService(normalizeBleUuid(serviceUuid));
    const ch = await svc.getCharacteristic(normalizeBleUuid(charUuid));
    this.charMap.set(key, ch);
    return ch;
  }

  async read(serviceUuid: string, characteristicUuid: string): Promise<Uint8Array> {
    return this.runExclusive(async () => {
      const ch = await this.resolveCharacteristic(serviceUuid, characteristicUuid);
      const view = await ch.readValue();
      return dataViewToBytes(view);
    });
  }

  async write(
    serviceUuid: string,
    characteristicUuid: string,
    bytes: Uint8Array,
    withoutResponse: boolean,
  ): Promise<void> {
    if (isRestrictedDfuUuid(serviceUuid) || isRestrictedDfuUuid(characteristicUuid)) {
      throw new Error('Writes to firmware update (DFU/OTA) characteristics are blocked.');
    }
    return this.runExclusive(async () => {
      const ch = await this.resolveCharacteristic(serviceUuid, characteristicUuid);
      const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      if (withoutResponse && ch.properties.writeWithoutResponse) {
        if (typeof ch.writeValueWithoutResponse === 'function') {
          await ch.writeValueWithoutResponse(buffer);
          return;
        }
      }
      if (ch.properties.write && typeof ch.writeValueWithResponse === 'function') {
        await ch.writeValueWithResponse(buffer);
        return;
      }
      if (ch.properties.writeWithoutResponse && typeof ch.writeValueWithoutResponse === 'function') {
        await ch.writeValueWithoutResponse(buffer);
        return;
      }
      if (typeof ch.writeValue === 'function') {
        await ch.writeValue(buffer);
        return;
      }
      throw new Error('Characteristic does not support writing.');
    });
  }

  async subscribe(serviceUuid: string, characteristicUuid: string): Promise<void> {
    return this.runExclusive(async () => {
      const key = this.keyOf(serviceUuid, characteristicUuid);
      if (this.listeners.has(key)) return;
      const ch = await this.resolveCharacteristic(serviceUuid, characteristicUuid);
      const listener = (event: Event) => {
        const target = event.target as WebBleRemoteGATTCharacteristic | null;
        if (!target?.value || !this.onNotification) return;
        this.onNotification({
          serviceUuid: normalizeBleUuid(serviceUuid),
          characteristicUuid: normalizeBleUuid(characteristicUuid),
          bytes: dataViewToBytes(target.value),
        });
      };
      ch.addEventListener('characteristicvaluechanged', listener);
      try {
        await ch.startNotifications();
        this.listeners.set(key, listener);
      } catch (err) {
        ch.removeEventListener('characteristicvaluechanged', listener);
        throw err;
      }
    });
  }

  async unsubscribe(serviceUuid: string, characteristicUuid: string): Promise<void> {
    return this.runExclusive(async () => {
      const key = this.keyOf(serviceUuid, characteristicUuid);
      const listener = this.listeners.get(key);
      if (!listener) return;
      const ch = await this.resolveCharacteristic(serviceUuid, characteristicUuid);
      await ch.stopNotifications();
      ch.removeEventListener('characteristicvaluechanged', listener);
      this.listeners.delete(key);
    });
  }
}

export function normalizeBridgeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Bridge URL must start with http:// or https://');
  }
  return parsed.origin;
}

export async function bridgeScanDevices(
  config: Pick<BridgeConfig, 'baseUrl' | 'token'>,
): Promise<BleDeviceSummary[]> {
  const origin = normalizeBridgeBaseUrl(config.baseUrl);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (config.token.trim()) {
    headers.Authorization = `Bearer ${config.token.trim()}`;
  }
  const res = await fetch(`${origin}/api/ble/scan`, { headers });
  if (!res.ok) {
    throw new Error(`Bridge scan failed (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as {
    devices?: Array<{ id: string; name?: string; rssi?: number }>;
  };
  return (data.devices ?? []).map((d) => ({
    id: String(d.id),
    name: d.name || 'Unnamed BLE Device',
    rssi: typeof d.rssi === 'number' ? d.rssi : undefined,
    transport: 'android-bridge',
  }));
}

export async function bridgePing(
  config: Pick<BridgeConfig, 'baseUrl' | 'token'>,
): Promise<{ status: string; device?: string; connected?: boolean }> {
  const origin = normalizeBridgeBaseUrl(config.baseUrl);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (config.token.trim()) {
    headers.Authorization = `Bearer ${config.token.trim()}`;
  }
  const res = await fetch(`${origin}/api/health`, { headers });
  if (!res.ok) {
    throw new Error(`Bridge health check failed (HTTP ${res.status}).`);
  }
  return (await res.json()) as { status: string; device?: string; connected?: boolean };
}

export class AndroidBridgeTransport implements BleTransport {
  readonly kind: TransportKind = 'android-bridge';
  private origin = '';
  private token = '';
  private deviceId = '';
  private ws: WebSocket | null = null;

  private headers(): Record<string, string> {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (this.token) {
      h.Authorization = `Bearer ${this.token}`;
    }
    return h;
  }

  async connect(
    options: ConnectOptions,
    onNotification: (payload: NotificationPayload) => void,
    onDisconnect: (reason?: string) => void,
  ): Promise<BleDeviceSummary> {
    const cfg = options.bridgeConfig;
    if (!cfg || !cfg.baseUrl.trim()) {
      throw new Error('Enter the Android Bridge URL (for example http://192.168.1.42:8765).');
    }
    if (!cfg.selectedDeviceId.trim()) {
      throw new Error('Scan and select a BLE device from the Android Bridge first.');
    }

    this.origin = normalizeBridgeBaseUrl(cfg.baseUrl);
    this.token = cfg.token.trim();
    this.deviceId = cfg.selectedDeviceId.trim();

    const res = await fetch(`${this.origin}/api/ble/connect`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ deviceId: this.deviceId }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Bridge connect failed (HTTP ${res.status})${body ? `: ${body}` : ''}`);
    }

    const payload = (await res.json()) as { id?: string; name?: string };

    const wsUrl = new URL(this.origin.replace(/^http/, 'ws') + '/ws/ble');
    if (this.token) {
      wsUrl.searchParams.set('token', this.token);
    }

    try {
      const ws = new WebSocket(wsUrl.toString());
      this.ws = ws;
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as {
            type?: string;
            serviceUuid?: string;
            characteristicUuid?: string;
            hex?: string;
            reason?: string;
          };
          if (msg.type === 'notification' && msg.characteristicUuid && msg.hex) {
            onNotification({
              serviceUuid: normalizeBleUuid(msg.serviceUuid || ''),
              characteristicUuid: normalizeBleUuid(msg.characteristicUuid),
              bytes: parseHexString(msg.hex),
            });
          } else if (msg.type === 'disconnected') {
            onDisconnect(msg.reason || 'Bridge reported device disconnect.');
          }
        } catch {
          // Ignore malformed frames
        }
      };
    } catch {
      // REST commands still work if WebSocket notifications are blocked
    }

    return {
      id: payload.id || this.deviceId,
      name: payload.name || this.deviceId,
      transport: this.kind,
    };
  }

  async disconnect(): Promise<void> {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    if (this.origin && this.deviceId) {
      await fetch(`${this.origin}/api/ble/disconnect`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ deviceId: this.deviceId }),
      }).catch(() => {});
    }
    this.deviceId = '';
  }

  async discoverServices(): Promise<DiscoveredService[]> {
    const res = await fetch(`${this.origin}/api/ble/services`, {
      headers: this.headers(),
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch GATT services (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as { services?: DiscoveredService[] };
    return (data.services ?? []).map((svc) => {
      const serviceUuid = normalizeBleUuid(svc.uuid);
      return {
        ...svc,
        uuid: serviceUuid,
        name: svc.name || getServiceDisplayName(serviceUuid),
        isRestrictedDfu: isRestrictedDfuUuid(serviceUuid),
        characteristics: (svc.characteristics ?? []).map((ch) => {
          const charUuid = normalizeBleUuid(ch.uuid);
          return {
            ...ch,
            uuid: charUuid,
            serviceUuid,
            name: ch.name || getCharacteristicDisplayName(charUuid),
            isRestrictedDfu: isRestrictedDfuUuid(charUuid) || isRestrictedDfuUuid(serviceUuid),
          };
        }),
      };
    });
  }

  async read(serviceUuid: string, characteristicUuid: string): Promise<Uint8Array> {
    const params = new URLSearchParams({
      serviceUuid: normalizeBleUuid(serviceUuid),
      characteristicUuid: normalizeBleUuid(characteristicUuid),
    });
    const res = await fetch(`${this.origin}/api/ble/read?${params.toString()}`, {
      headers: this.headers(),
    });
    if (!res.ok) {
      throw new Error(`Bridge read failed (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as { hex: string };
    return parseHexString(data.hex || '');
  }

  async write(
    serviceUuid: string,
    characteristicUuid: string,
    bytes: Uint8Array,
    withoutResponse: boolean,
  ): Promise<void> {
    const res = await fetch(`${this.origin}/api/ble/write`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        serviceUuid: normalizeBleUuid(serviceUuid),
        characteristicUuid: normalizeBleUuid(characteristicUuid),
        hex: bytesToHex(bytes),
        withoutResponse,
      }),
    });
    if (!res.ok) {
      throw new Error(`Bridge write failed (HTTP ${res.status}).`);
    }
  }

  async subscribe(serviceUuid: string, characteristicUuid: string): Promise<void> {
    const res = await fetch(`${this.origin}/api/ble/subscribe`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        serviceUuid: normalizeBleUuid(serviceUuid),
        characteristicUuid: normalizeBleUuid(characteristicUuid),
        enabled: true,
      }),
    });
    if (!res.ok) {
      throw new Error(`Bridge subscribe failed (HTTP ${res.status}).`);
    }
  }

  async unsubscribe(serviceUuid: string, characteristicUuid: string): Promise<void> {
    const res = await fetch(`${this.origin}/api/ble/subscribe`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        serviceUuid: normalizeBleUuid(serviceUuid),
        characteristicUuid: normalizeBleUuid(characteristicUuid),
        enabled: false,
      }),
    });
    if (!res.ok) {
      throw new Error(`Bridge unsubscribe failed (HTTP ${res.status}).`);
    }
  }
}

export function createTransport(kind: TransportKind): BleTransport {
  if (kind === 'android-bridge') {
    return new AndroidBridgeTransport();
  }
  return new WebBluetoothTransport();
}
