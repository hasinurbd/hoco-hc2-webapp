const STANDARD_SERVICES: Record<string, string> = {
  '00001800-0000-1000-8000-00805f9b34fb': 'Generic Access',
  '00001801-0000-1000-8000-00805f9b34fb': 'Generic Attribute',
  '0000180a-0000-1000-8000-00805f9b34fb': 'Device Information',
  '0000180f-0000-1000-8000-00805f9b34fb': 'Battery Service',
  '00001843-0000-1000-8000-00805f9b34fb': 'Audio Input Control',
  '00001844-0000-1000-8000-00805f9b34fb': 'Volume Control Service',
  '00001848-0000-1000-8000-00805f9b34fb': 'Media Control Service',
  '00001849-0000-1000-8000-00805f9b34fb': 'Generic Media Control',
  '0000ae00-0000-1000-8000-00805f9b34fb': 'Vendor Control / UART (0xAE00)',
  '0000ae30-0000-1000-8000-00805f9b34fb': 'Vendor Control / UART (0xAE30)',
  '0000ae3a-0000-1000-8000-00805f9b34fb': 'Vendor Control (0xAE3A)',
  '0000ffe0-0000-1000-8000-00805f9b34fb': 'Vendor Serial / UART (0xFFE0)',
  '0000ffe5-0000-1000-8000-00805f9b34fb': 'Vendor Control (0xFFE5)',
  '0000fff0-0000-1000-8000-00805f9b34fb': 'Vendor Service (0xFFF0)',
  '0000ffb0-0000-1000-8000-00805f9b34fb': 'Vendor Control (0xFFB0)',
  '0000ffc0-0000-1000-8000-00805f9b34fb': 'Vendor Control (0xFFC0)',
  '0000ffd0-0000-1000-8000-00805f9b34fb': 'Vendor Control (0xFFD0)',
  '0000fee0-0000-1000-8000-00805f9b34fb': 'Vendor Service (0xFEE0)',
  '0000fee7-0000-1000-8000-00805f9b34fb': 'Vendor Service (0xFEE7)',
  '0000feea-0000-1000-8000-00805f9b34fb': 'Vendor Service (0xFEEA)',
  '0000fd00-0000-1000-8000-00805f9b34fb': 'Vendor Service (0xFD00)',
  '0000fe59-0000-1000-8000-00805f9b34fb': 'Nordic Secure DFU (Firmware)',
  '00001530-1212-efde-1523-785feabcd123': 'Legacy DFU Service (Firmware)',
  '0000fe15-0000-1000-8000-00805f9b34fb': 'OTA Firmware Update (0xFE15)',
  '0000ae00-0000-1000-8000-00805f9b34fc': 'Vendor Control (0xAE00 alt)',
};

const STANDARD_CHARACTERISTICS: Record<string, string> = {
  '00002a00-0000-1000-8000-00805f9b34fb': 'Device Name',
  '00002a01-0000-1000-8000-00805f9b34fb': 'Appearance',
  '00002a04-0000-1000-8000-00805f9b34fb': 'Preferred Connection Parameters',
  '00002a05-0000-1000-8000-00805f9b34fb': 'Service Changed',
  '00002a19-0000-1000-8000-00805f9b34fb': 'Battery Level',
  '00002a23-0000-1000-8000-00805f9b34fb': 'System ID',
  '00002a24-0000-1000-8000-00805f9b34fb': 'Model Number String',
  '00002a25-0000-1000-8000-00805f9b34fb': 'Serial Number String',
  '00002a26-0000-1000-8000-00805f9b34fb': 'Firmware Revision String',
  '00002a27-0000-1000-8000-00805f9b34fb': 'Hardware Revision String',
  '00002a28-0000-1000-8000-00805f9b34fb': 'Software Revision String',
  '00002a29-0000-1000-8000-00805f9b34fb': 'Manufacturer Name String',
  '00002b7d-0000-1000-8000-00805f9b34fb': 'Volume State',
  '00002b7e-0000-1000-8000-00805f9b34fb': 'Volume Control Point',
  '0000ae01-0000-1000-8000-00805f9b34fb': 'Vendor Write (0xAE01)',
  '0000ae02-0000-1000-8000-00805f9b34fb': 'Vendor Notify (0xAE02)',
  '0000ae3b-0000-1000-8000-00805f9b34fb': 'Vendor Write (0xAE3B)',
  '0000ae3c-0000-1000-8000-00805f9b34fb': 'Vendor Notify (0xAE3C)',
  '0000ffe1-0000-1000-8000-00805f9b34fb': 'Vendor Serial TX/RX (0xFFE1)',
  '0000ffe2-0000-1000-8000-00805f9b34fb': 'Vendor Serial (0xFFE2)',
  '0000ffe9-0000-1000-8000-00805f9b34fb': 'Vendor Write (0xFFE9)',
  '0000fff1-0000-1000-8000-00805f9b34fb': 'Vendor Notify (0xFFF1)',
  '0000fff2-0000-1000-8000-00805f9b34fb': 'Vendor Write (0xFFF2)',
  '8ec90001-f315-4f60-9fb8-838830daea50': 'DFU Control Point (Locked)',
  '8ec90002-f315-4f60-9fb8-838830daea50': 'DFU Packet (Locked)',
  '8ec90003-f315-4f60-9fb8-838830daea50': 'DFU Buttonless (Locked)',
};

/**
 * Known OTA / DFU bootloader UUIDs that are write-locked
 * because unintended commands can corrupt speaker firmware.
 */
const RESTRICTED_DFU_UUIDS = new Set<string>([
  '0000fe59-0000-1000-8000-00805f9b34fb',
  '0000fe15-0000-1000-8000-00805f9b34fb',
  '00001530-1212-efde-1523-785feabcd123',
  '00001531-1212-efde-1523-785feabcd123',
  '00001532-1212-efde-1523-785feabcd123',
  '8ec90001-f315-4f60-9fb8-838830daea50',
  '8ec90002-f315-4f60-9fb8-838830daea50',
  '8ec90003-f315-4f60-9fb8-838830daea50',
  '8d53dc1d-1db7-4cd3-868b-8a527460aa84', // MCUmgr SMP OTA
  'da2e7828-fbce-4e01-ae9e-261174997c48', // MCUmgr characteristic
  'f7bf3564-fb6d-4e53-88a4-5e37e0326063', // Silicon Labs OTA
  '0000ae03-0000-1000-8000-00805f9b34fb', // Common vendor OTA channel
  '0000ae04-0000-1000-8000-00805f9b34fb',
  '0000ae05-0000-1000-8000-00805f9b34fb',
]);

export function normalizeBleUuid(uuid: string): string {
  const clean = uuid.trim().toLowerCase().replace(/^0x/, '');
  if (/^[0-9a-f]{4}$/.test(clean)) {
    return `0000${clean}-0000-1000-8000-00805f9b34fb`;
  }
  return clean;
}

export function isValidBleUuid(uuid: string): boolean {
  const clean = uuid.trim().toLowerCase().replace(/^0x/, '');
  return (
    /^[0-9a-f]{4}$/.test(clean) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(clean)
  );
}

export function formatShortUuid(uuid: string): string {
  const normalized = normalizeBleUuid(uuid);
  const sigMatch = /^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/.exec(normalized);
  if (sigMatch) {
    return `0x${sigMatch[1].toUpperCase()}`;
  }
  return normalized.toUpperCase();
}

export function getServiceDisplayName(uuid: string): string {
  const normalized = normalizeBleUuid(uuid);
  return STANDARD_SERVICES[normalized] ?? 'Unknown Service';
}

export function getCharacteristicDisplayName(uuid: string): string {
  const normalized = normalizeBleUuid(uuid);
  return STANDARD_CHARACTERISTICS[normalized] ?? 'Unknown Characteristic';
}

export function isRestrictedDfuUuid(uuid: string): boolean {
  return RESTRICTED_DFU_UUIDS.has(normalizeBleUuid(uuid));
}
