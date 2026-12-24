export interface WebBleCharacteristicProperties {
  readonly broadcast: boolean;
  readonly read: boolean;
  readonly writeWithoutResponse: boolean;
  readonly write: boolean;
  readonly notify: boolean;
  readonly indicate: boolean;
  readonly authenticatedSignedWrites: boolean;
}

export interface WebBleRemoteGATTCharacteristic extends EventTarget {
  readonly service: WebBleRemoteGATTService;
  readonly uuid: string;
  readonly properties: WebBleCharacteristicProperties;
  readonly value?: DataView;
  readValue(): Promise<DataView>;
  writeValueWithResponse(value: BufferSource): Promise<void>;
  writeValueWithoutResponse(value: BufferSource): Promise<void>;
  writeValue?(value: BufferSource): Promise<void>;
  startNotifications(): Promise<WebBleRemoteGATTCharacteristic>;
  stopNotifications(): Promise<WebBleRemoteGATTCharacteristic>;
}

export interface WebBleRemoteGATTService {
  readonly device: WebBleDevice;
  readonly uuid: string;
  readonly isPrimary: boolean;
  getCharacteristics(characteristic?: string): Promise<WebBleRemoteGATTCharacteristic[]>;
  getCharacteristic(characteristic: string): Promise<WebBleRemoteGATTCharacteristic>;
}

export interface WebBleRemoteGATTServer {
  readonly device: WebBleDevice;
  readonly connected: boolean;
  connect(): Promise<WebBleRemoteGATTServer>;
  disconnect(): void;
  getPrimaryServices(service?: string): Promise<WebBleRemoteGATTService[]>;
  getPrimaryService(service: string): Promise<WebBleRemoteGATTService>;
}

export interface WebBleDevice extends EventTarget {
  readonly id: string;
  readonly name?: string;
  readonly gatt?: WebBleRemoteGATTServer;
}

export interface WebBleRequestDeviceFilter {
  services?: Array<string | number>;
  name?: string;
  namePrefix?: string;
}

export interface WebBleRequestDeviceOptions {
  filters?: WebBleRequestDeviceFilter[];
  acceptAllDevices?: boolean;
  optionalServices?: Array<string | number>;
}

export interface WebBluetoothApi {
  getAvailability?(): Promise<boolean>;
  requestDevice(options: WebBleRequestDeviceOptions): Promise<WebBleDevice>;
}

export function getWebBluetooth(): WebBluetoothApi | null {
  if (typeof navigator === 'undefined') {
    return null;
  }
  const nav = navigator as Navigator & { bluetooth?: WebBluetoothApi };
  return nav.bluetooth ?? null;
}
