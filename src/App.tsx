import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  BluetoothOff,
  Cpu,
  FileJson,
  Menu,
  Sliders,
  X,
} from 'lucide-react';
import {
  bytesToAscii,
  bytesToHex,
  bytesToUtf8,
  compileCommandPayload,
  formatTimestamp,
  hexToRgb,
  type PayloadParams,
} from './ble/bytes';
import {
  bridgeScanDevices,
  createTransport,
  type BleTransport,
} from './ble/transports';
import { formatShortUuid, normalizeBleUuid } from './ble/uuids';
import { CommandModal } from './components/CommandModal';
import { ControllerView } from './components/ControllerView';
import { GattExplorerView } from './components/GattExplorerView';
import { ProtocolRegistryView } from './components/ProtocolRegistryView';
import {
  createProtocolCommand,
  deleteProtocolCommand,
  fetchProtocol,
  importProtocolJson,
  resetProtocolJson,
  updateProtocolCommand,
  updateProtocolMetadata,
} from './lib/protocolApi';
import type {
  ActiveWriteChannel,
  BleDeviceSummary,
  BleTrafficEntry,
  BridgeConfig,
  CommandFeedback,
  DiscoveredService,
  ProtocolCommand,
  RgbSettings,
  SpeakerProfile,
  TransportKind,
} from './types/protocol';

type NavSection = 'controller' | 'gatt' | 'protocol';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof Sliders;
}> = [
  { id: 'controller', label: 'Controller', icon: Sliders },
  { id: 'gatt', label: 'GATT Explorer', icon: Cpu },
  { id: 'protocol', label: 'Protocol', icon: FileJson },
];

const MAX_TRAFFIC_ENTRIES = 120;
const RGB_STORAGE_KEY = 'hocolink.rgb.v1';

const PREFERRED_VENDOR_SERVICE_ORDER = [
  '0000ae00-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ae3a-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ffe5-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000fee0-0000-1000-8000-00805f9b34fb',
];

function collectWritableChannels(services: DiscoveredService[]): ActiveWriteChannel[] {
  const list: ActiveWriteChannel[] = [];
  for (const svc of services) {
    if (svc.isRestrictedDfu) continue;
    for (const ch of svc.characteristics) {
      if (ch.isRestrictedDfu) continue;
      if (!ch.properties.write && !ch.properties.writeWithoutResponse) continue;
      list.push({
        serviceUuid: svc.uuid,
        characteristicUuid: ch.uuid,
        label: `${formatShortUuid(svc.uuid)} / ${formatShortUuid(ch.uuid)}`,
        writeWithoutResponse: ch.properties.writeWithoutResponse,
      });
    }
  }
  return list;
}

function pickPreferredWriteChannel(
  channels: ActiveWriteChannel[],
  profile: SpeakerProfile,
): ActiveWriteChannel | null {
  if (channels.length === 0) return null;
  const targetSvc = normalizeBleUuid(profile.primaryServiceUuid);
  const targetCh = normalizeBleUuid(profile.writeCharacteristicUuid);
  const exact = channels.find(
    (c) =>
      normalizeBleUuid(c.serviceUuid) === targetSvc &&
      normalizeBleUuid(c.characteristicUuid) === targetCh,
  );
  if (exact) return exact;

  for (const preferredSvc of PREFERRED_VENDOR_SERVICE_ORDER) {
    const match = channels.find((c) => normalizeBleUuid(c.serviceUuid) === preferredSvc);
    if (match) return match;
  }

  return channels[0];
}

function loadInitialRgbSettings(): RgbSettings {
  try {
    const raw = localStorage.getItem(RGB_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<RgbSettings>;
      return {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
        hex:
          typeof parsed.hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.hex)
            ? parsed.hex.toUpperCase()
            : '#3B82F6',
        brightness:
          typeof parsed.brightness === 'number'
            ? Math.max(0, Math.min(100, parsed.brightness))
            : 80,
        effect:
          parsed.effect === 'solid' ||
          parsed.effect === 'breathing' ||
          parsed.effect === 'rainbow' ||
          parsed.effect === 'pulse' ||
          parsed.effect === 'off'
            ? parsed.effect
            : 'solid',
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    enabled: true,
    hex: '#3B82F6',
    brightness: 80,
    effect: 'solid',
  };
}

export function App() {
  const [section, setSection] = useState<NavSection>('controller');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [profile, setProfile] = useState<SpeakerProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [transportKind, setTransportKind] = useState<TransportKind>('web-bluetooth');
  const [acceptAllDevices, setAcceptAllDevices] = useState(true);
  const [bridgeConfig, setBridgeConfig] = useState<BridgeConfig>({
    baseUrl: 'http://192.168.1.42:8765',
    token: '',
    selectedDeviceId: '',
  });
  const [bridgeDevices, setBridgeDevices] = useState<BleDeviceSummary[]>([]);
  const [scanningBridge, setScanningBridge] = useState(false);

  const transportRef = useRef<BleTransport | null>(null);
  const [connectedDevice, setConnectedDevice] = useState<BleDeviceSummary | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [services, setServices] = useState<DiscoveredService[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [activeWriteChannel, setActiveWriteChannel] = useState<ActiveWriteChannel | null>(null);
  const [traffic, setTraffic] = useState<BleTrafficEntry[]>([]);
  const [commandFeedback, setCommandFeedback] = useState<CommandFeedback | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [deviceInfo, setDeviceInfo] = useState<{
    manufacturer?: string;
    model?: string;
    firmware?: string;
  }>({});

  const [commandModalDraft, setCommandModalDraft] = useState<
    (Partial<ProtocolCommand> & { id?: string }) | null
  >(null);
  const [rgbSettings, setRgbSettings] = useState<RgbSettings>(loadInitialRgbSettings);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  const showFeedback = useCallback((kind: 'ok' | 'error', text: string, hex?: string) => {
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    setCommandFeedback({ kind, text, hex, timestamp: formatTimestamp() });
    if (kind === 'ok') {
      feedbackTimerRef.current = window.setTimeout(() => {
        setCommandFeedback(null);
      }, 3500);
    }
  }, []);

  const availableWriteChannels = collectWritableChannels(services);

  useEffect(() => {
    try {
      localStorage.setItem(RGB_STORAGE_KEY, JSON.stringify(rgbSettings));
    } catch {
      // Ignore storage write errors
    }
  }, [rgbSettings]);

  const headerRgb = hexToRgb(rgbSettings.hex);
  const headerGlowActive =
    section === 'controller' &&
    rgbSettings.enabled &&
    rgbSettings.brightness > 0 &&
    rgbSettings.effect !== 'off';
  const headerGlowOpacity = headerGlowActive
    ? Math.max(0.12, (rgbSettings.brightness / 100) * 0.65)
    : 0;
  const headerGlowAnimClass = !headerGlowActive
    ? ''
    : rgbSettings.effect === 'breathing'
      ? 'ambient-glow-breathing'
      : rgbSettings.effect === 'rainbow'
        ? 'ambient-glow-rainbow'
        : rgbSettings.effect === 'pulse'
          ? 'ambient-glow-pulse'
          : 'ambient-glow-solid';

  const appendTraffic = useCallback((entry: Omit<BleTrafficEntry, 'id' | 'timestamp'>) => {
    const next: BleTrafficEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: formatTimestamp(),
    };
    setTraffic((prev) => [next, ...prev].slice(0, MAX_TRAFFIC_ENTRIES));
  }, []);

  const loadProfileFromServer = useCallback(async () => {
    setLoadingProfile(true);
    setProfileError(null);
    try {
      const data = await fetchProtocol();
      setProfile(data);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Failed to load protocol.');
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    void loadProfileFromServer();
  }, [loadProfileFromServer]);

  const discoverGatt = useCallback(
    async (activeTransport: BleTransport) => {
      setDiscovering(true);
      try {
        const list = await activeTransport.discoverServices();
        setServices(list);
        return list;
      } finally {
        setDiscovering(false);
      }
    },
    [],
  );

  const refreshStandardDeviceInfo = useCallback(
    async (activeTransport?: BleTransport, discoveredOverride?: DiscoveredService[]) => {
      const t = activeTransport ?? transportRef.current;
      if (!t) return;
      const serviceList = discoveredOverride ?? services;

      const hasReadableChar = (svcShort: string, chShort: string): boolean => {
        if (serviceList.length === 0) return true;
        const svcNorm = normalizeBleUuid(svcShort);
        const chNorm = normalizeBleUuid(chShort);
        const svc = serviceList.find((s) => normalizeBleUuid(s.uuid) === svcNorm);
        return Boolean(
          svc?.characteristics.some(
            (c) => normalizeBleUuid(c.uuid) === chNorm && c.properties.read,
          ),
        );
      };

      const tryRead = async (svc: string, ch: string): Promise<Uint8Array | null> => {
        if (!hasReadableChar(svc, ch)) return null;
        try {
          return await t.read(svc, ch);
        } catch {
          return null;
        }
      };

      // Sequential reads prevent overlapping Web Bluetooth GATT operations.
      const batt = await tryRead('180f', '2a19');
      if (batt && batt.length > 0) {
        setBatteryLevel(Math.min(100, batt[0]));
      }

      const mfg = await tryRead('180a', '2a29');
      const model = await tryRead('180a', '2a24');
      const fw = await tryRead('180a', '2a26');

      setDeviceInfo({
        manufacturer: mfg ? bytesToUtf8(mfg) : undefined,
        model: model ? bytesToUtf8(model) : undefined,
        firmware: fw ? bytesToUtf8(fw) : undefined,
      });
    },
    [services],
  );

  const handleConnect = async () => {
    if (!profile) return;
    setConnecting(true);
    setConnectionError(null);
    const transport = createTransport(transportKind);

    try {
      const summary = await transport.connect(
        {
          namePrefixes: profile.namePrefixes,
          optionalServices: profile.optionalServices,
          acceptAllDevices,
          bridgeConfig,
        },
        (payload) => {
          const hex = bytesToHex(payload.bytes);
          appendTraffic({
            direction: 'notify',
            serviceUuid: payload.serviceUuid,
            characteristicUuid: payload.characteristicUuid,
            label: `Notify ${formatShortUuid(payload.characteristicUuid)}`,
            hex,
            ascii: bytesToAscii(payload.bytes),
            byteLength: payload.bytes.length,
          });
          setServices((prev) =>
            prev.map((svc) => ({
              ...svc,
              characteristics: svc.characteristics.map((ch) =>
                normalizeBleUuid(ch.uuid) === normalizeBleUuid(payload.characteristicUuid)
                  ? { ...ch, lastValueHex: hex, lastUpdated: formatTimestamp() }
                  : ch,
              ),
            })),
          );
          if (
            normalizeBleUuid(payload.characteristicUuid) === normalizeBleUuid('2a19') &&
            payload.bytes.length > 0
          ) {
            setBatteryLevel(Math.min(100, payload.bytes[0]));
          }
        },
        (reason) => {
          transportRef.current = null;
          setConnectedDevice(null);
          setServices([]);
          setActiveWriteChannel(null);
          setCommandFeedback(null);
          appendTraffic({
            direction: 'info',
            label: 'Disconnected',
            hex: '',
            ascii: '',
            byteLength: 0,
            detail: reason,
          });
        },
      );

      transportRef.current = transport;
      setConnectedDevice(summary);
      setCommandFeedback(null);

      const discovered = await discoverGatt(transport);
      const channels = collectWritableChannels(discovered);
      const preferred = pickPreferredWriteChannel(channels, profile);
      setActiveWriteChannel(preferred);

      const notifyCandidates: Array<{ serviceUuid: string; charUuid: string }> = [];
      const configuredNotifySvc = normalizeBleUuid(profile.primaryServiceUuid);
      const configuredNotifyCh = normalizeBleUuid(profile.notifyCharacteristicUuid);
      for (const svc of discovered) {
        if (svc.isRestrictedDfu) continue;
        for (const ch of svc.characteristics) {
          if (ch.isRestrictedDfu) continue;
          if (!ch.properties.notify && !ch.properties.indicate) continue;
          if (
            normalizeBleUuid(svc.uuid) === configuredNotifySvc &&
            normalizeBleUuid(ch.uuid) === configuredNotifyCh
          ) {
            notifyCandidates.unshift({ serviceUuid: svc.uuid, charUuid: ch.uuid });
          } else if (
            (preferred && normalizeBleUuid(svc.uuid) === normalizeBleUuid(preferred.serviceUuid)) ||
            normalizeBleUuid(ch.uuid) === normalizeBleUuid('2a19')
          ) {
            notifyCandidates.push({ serviceUuid: svc.uuid, charUuid: ch.uuid });
          }
        }
      }

      const subscribedKeys = new Set<string>();
      for (const candidate of notifyCandidates.slice(0, 2)) {
        const key = `${normalizeBleUuid(candidate.serviceUuid)}::${normalizeBleUuid(candidate.charUuid)}`;
        if (subscribedKeys.has(key)) continue;
        try {
          await transport.subscribe(candidate.serviceUuid, candidate.charUuid);
          subscribedKeys.add(key);
          setServices((prev) =>
            prev.map((svc) => ({
              ...svc,
              characteristics: svc.characteristics.map((ch) =>
                normalizeBleUuid(svc.uuid) === normalizeBleUuid(candidate.serviceUuid) &&
                normalizeBleUuid(ch.uuid) === normalizeBleUuid(candidate.charUuid)
                  ? { ...ch, subscribed: true }
                  : ch,
              ),
            })),
          );
        } catch {
          // Optional notify UUID may reject subscription on some revisions
        }
      }

      await refreshStandardDeviceInfo(transport, discovered);

      if (channels.length === 0) {
        showFeedback(
          'error',
          'Connected, but no writable control characteristic was found on this speaker.',
        );
      } else if (preferred) {
        showFeedback('ok', `Ready on channel ${preferred.label}`);
      }
    } catch (err) {
      setConnectionError(err instanceof Error ? err.message : 'Connection failed.');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    const t = transportRef.current;
    transportRef.current = null;
    if (t) {
      await t.disconnect();
    }
    setConnectedDevice(null);
    setServices([]);
    setActiveWriteChannel(null);
    setCommandFeedback(null);
    setBatteryLevel(null);
    setDeviceInfo({});
  };

  const handleScanBridge = async () => {
    setScanningBridge(true);
    setConnectionError(null);
    try {
      const devices = await bridgeScanDevices(bridgeConfig);
      setBridgeDevices(devices);
      if (devices.length > 0 && !bridgeConfig.selectedDeviceId) {
        setBridgeConfig((prev) => ({ ...prev, selectedDeviceId: devices[0].id }));
      }
      if (devices.length === 0) {
        setConnectionError('No BLE devices found during scan.');
      }
    } catch (err) {
      setConnectionError(err instanceof Error ? err.message : 'Bridge scan failed.');
    } finally {
      setScanningBridge(false);
    }
  };

  const handleRead = async (serviceUuid: string, charUuid: string) => {
    const t = transportRef.current;
    if (!t) return;
    try {
      const bytes = await t.read(serviceUuid, charUuid);
      const hex = bytesToHex(bytes);
      appendTraffic({
        direction: 'rx',
        serviceUuid,
        characteristicUuid: charUuid,
        label: `Read ${formatShortUuid(charUuid)}`,
        hex,
        ascii: bytesToAscii(bytes),
        byteLength: bytes.length,
      });
      setServices((prev) =>
        prev.map((svc) => ({
          ...svc,
          characteristics: svc.characteristics.map((ch) =>
            normalizeBleUuid(ch.uuid) === normalizeBleUuid(charUuid)
              ? { ...ch, lastValueHex: hex, lastUpdated: formatTimestamp() }
              : ch,
          ),
        })),
      );
      if (normalizeBleUuid(charUuid) === normalizeBleUuid('2a19') && bytes.length > 0) {
        setBatteryLevel(Math.min(100, bytes[0]));
      }
    } catch (err) {
      appendTraffic({
        direction: 'error',
        serviceUuid,
        characteristicUuid: charUuid,
        label: `Read ${formatShortUuid(charUuid)}`,
        hex: '',
        ascii: '',
        byteLength: 0,
        detail: err instanceof Error ? err.message : 'Read failed',
      });
    }
  };

  const handleWrite = async (
    serviceUuid: string,
    charUuid: string,
    bytes: Uint8Array,
    withoutResponse: boolean,
    customLabel?: string,
  ) => {
    const t = transportRef.current;
    if (!t) return;
    const hex = bytesToHex(bytes);
    try {
      await t.write(serviceUuid, charUuid, bytes, withoutResponse);
      appendTraffic({
        direction: 'tx',
        serviceUuid,
        characteristicUuid: charUuid,
        label: customLabel || `Write ${formatShortUuid(charUuid)}`,
        hex,
        ascii: bytesToAscii(bytes),
        byteLength: bytes.length,
      });
    } catch (err) {
      appendTraffic({
        direction: 'error',
        serviceUuid,
        characteristicUuid: charUuid,
        label: customLabel || `Write ${formatShortUuid(charUuid)}`,
        hex,
        ascii: bytesToAscii(bytes),
        byteLength: bytes.length,
        detail: err instanceof Error ? err.message : 'Write failed',
      });
      throw err;
    }
  };

  const handleToggleSubscribe = async (
    serviceUuid: string,
    charUuid: string,
    enable: boolean,
  ) => {
    const t = transportRef.current;
    if (!t) return;
    try {
      if (enable) {
        await t.subscribe(serviceUuid, charUuid);
      } else {
        await t.unsubscribe(serviceUuid, charUuid);
      }
      setServices((prev) =>
        prev.map((svc) => ({
          ...svc,
          characteristics: svc.characteristics.map((ch) =>
            normalizeBleUuid(ch.uuid) === normalizeBleUuid(charUuid)
              ? { ...ch, subscribed: enable }
              : ch,
          ),
        })),
      );
    } catch (err) {
      appendTraffic({
        direction: 'error',
        serviceUuid,
        characteristicUuid: charUuid,
        label: enable ? 'Subscribe failed' : 'Unsubscribe failed',
        hex: '',
        ascii: '',
        byteLength: 0,
        detail: err instanceof Error ? err.message : 'Subscription error',
      });
    }
  };

  const handleRunCommand = async (
    command: ProtocolCommand,
    valueOrParams?: number | PayloadParams,
  ): Promise<boolean> => {
    if (!transportRef.current) {
      showFeedback('error', 'Connect the speaker first.');
      return false;
    }

    if (command.operation === 'read') {
      try {
        await handleRead(command.serviceUuid, command.characteristicUuid);
        showFeedback('ok', `Read ${command.name}`);
        return true;
      } catch (err) {
        showFeedback(
          'error',
          err instanceof Error ? err.message : `Failed to read ${command.name}.`,
        );
        return false;
      }
    }

    let bytes: Uint8Array;
    try {
      bytes = compileCommandPayload(command, valueOrParams);
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : `Invalid payload for ${command.name}.`,
      );
      return false;
    }

    // Route through the active discovered writable channel when the user selects one
    // or when the profile's default UUID is absent on this speaker revision.
    const cmdSvcNorm = normalizeBleUuid(command.serviceUuid);
    const cmdChNorm = normalizeBleUuid(command.characteristicUuid);
    const commandExistsOnDevice = availableWriteChannels.some(
      (c) =>
        normalizeBleUuid(c.serviceUuid) === cmdSvcNorm &&
        normalizeBleUuid(c.characteristicUuid) === cmdChNorm,
    );
    const target =
      command.category !== 'telemetry' && activeWriteChannel
        ? activeWriteChannel
        : commandExistsOnDevice
          ? {
              serviceUuid: command.serviceUuid,
              characteristicUuid: command.characteristicUuid,
              writeWithoutResponse: command.operation === 'writeWithoutResponse',
              label: `${formatShortUuid(command.serviceUuid)} / ${formatShortUuid(command.characteristicUuid)}`,
            }
          : activeWriteChannel ?? {
              serviceUuid: command.serviceUuid,
              characteristicUuid: command.characteristicUuid,
              writeWithoutResponse: command.operation === 'writeWithoutResponse',
              label: `${formatShortUuid(command.serviceUuid)} / ${formatShortUuid(command.characteristicUuid)}`,
            };

    const hex = bytesToHex(bytes);
    try {
      await handleWrite(
        target.serviceUuid,
        target.characteristicUuid,
        bytes,
        command.operation === 'writeWithoutResponse' ? target.writeWithoutResponse : false,
        command.name,
      );
      showFeedback('ok', `Sent ${command.name} via ${target.label}`, hex);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Failed to send ${command.name}.`;
      showFeedback('error', `${command.name}: ${msg}`, hex);
      return false;
    }
  };

  const handleSaveCommand = async (
    cmd: Omit<ProtocolCommand, 'id'>,
    existingId?: string,
  ) => {
    if (existingId) {
      const res = await updateProtocolCommand(existingId, cmd);
      setProfile(res.profile);
    } else {
      const res = await createProtocolCommand(cmd);
      setProfile(res.profile);
    }
  };

  const activeNavLabel = NAV_ITEMS.find((item) => item.id === section)?.label ?? 'Controller';

  return (
    <div className="min-h-screen bg-canvas text-ink flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-56 shrink-0 border-r border-line bg-surface">
        <div className="h-16 px-6 flex items-center border-b border-line">
          <span className="text-base font-bold tracking-tight text-ink font-display whitespace-nowrap">
            HocoLink
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Workspace sections">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg whitespace-nowrap ${
                  active
                    ? 'bg-surface-raised text-ink'
                    : 'text-ink-muted hover:text-ink hover:bg-surface-raised/50'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-accent' : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-line text-xs space-y-1">
          <div className="flex items-center gap-2 text-ink">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                connectedDevice ? 'bg-signal-ok' : 'bg-ink-subtle'
              }`}
            />
            <span className="truncate font-medium">
              {connectedDevice ? connectedDevice.name : 'Disconnected'}
            </span>
          </div>
          <p className="text-ink-subtle pl-4">
            {transportKind === 'web-bluetooth' ? 'Web Bluetooth' : 'Android Bridge'}
          </p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/65"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-surface border-r border-line flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-line">
              <span className="text-base font-bold text-ink font-display">HocoLink</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 text-ink-muted hover:text-ink"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      active ? 'bg-surface-raised text-ink' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-accent' : ''}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          className="sticky top-0 z-20 overflow-hidden h-16 px-4 sm:px-8 border-b border-line bg-surface/85 backdrop-blur flex items-center justify-between gap-4 transition-colors duration-300"
          style={
            headerGlowActive
              ? {
                  borderBottomColor: `rgba(${headerRgb.r}, ${headerRgb.g}, ${headerRgb.b}, ${Math.min(0.45, headerGlowOpacity * 0.7)})`,
                }
              : undefined
          }
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-300"
            style={{ opacity: headerGlowOpacity }}
          >
            <div
              className={`absolute left-1/3 top-1/2 w-[90%] h-[280%] blur-2xl ${headerGlowAnimClass}`}
              style={{
                background: `radial-gradient(ellipse at center, rgba(${headerRgb.r}, ${headerRgb.g}, ${headerRgb.b}, 0.28) 0%, transparent 70%)`,
              }}
            />
          </div>

          <div className="relative z-10 flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-ink-muted hover:text-ink"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="lg:hidden font-display font-bold text-ink">HocoLink</span>
              <span className="text-ink-muted hidden lg:inline">HocoLink</span>
              <span className="text-ink-subtle">/</span>
              <span className="font-medium text-ink truncate">{activeNavLabel}</span>
            </div>
          </div>

          <div className="relative z-10 shrink-0">
            {!connectedDevice ? (
              <button
                type="button"
                disabled={connecting || !profile}
                onClick={handleConnect}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-accent hover:bg-accent-hover text-white rounded-lg disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Bluetooth className="w-3.5 h-3.5" />
                <span>{connecting ? 'Connecting…' : 'Connect Speaker'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleDisconnect}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-surface-raised hover:bg-surface-hover border border-line text-ink rounded-lg whitespace-nowrap shrink-0"
              >
                <BluetoothOff className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-6 sm:py-8 max-w-6xl w-full mx-auto">
          {loadingProfile ? (
            <div className="space-y-4">
              <div className="h-20 bg-surface border border-line rounded-xl animate-pulse" />
              <div className="h-80 bg-surface border border-line rounded-xl animate-pulse" />
            </div>
          ) : profileError || !profile ? (
            <div className="bg-surface border border-line rounded-xl p-8 text-center space-y-3">
              <p className="text-sm text-signal-err">
                {profileError || 'Protocol could not be loaded.'}
              </p>
              <button
                type="button"
                onClick={loadProfileFromServer}
                className="px-4 py-2 text-xs font-medium bg-accent text-white rounded-lg"
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              {section === 'controller' && (
                <ControllerView
                  profile={profile}
                  transportKind={transportKind}
                  onChangeTransport={(kind) => {
                    setTransportKind(kind);
                    setConnectionError(null);
                  }}
                  connectedDevice={connectedDevice}
                  connecting={connecting}
                  acceptAllDevices={acceptAllDevices}
                  onToggleAcceptAll={setAcceptAllDevices}
                  bridgeConfig={bridgeConfig}
                  onChangeBridgeConfig={setBridgeConfig}
                  bridgeDevices={bridgeDevices}
                  scanningBridge={scanningBridge}
                  onScanBridge={handleScanBridge}
                  onConnect={handleConnect}
                  onDisconnect={handleDisconnect}
                  onRunCommand={handleRunCommand}
                  onRefreshDeviceInfo={() => refreshStandardDeviceInfo()}
                  batteryLevel={batteryLevel}
                  deviceInfo={deviceInfo}
                  errorMessage={connectionError}
                  availableWriteChannels={availableWriteChannels}
                  activeWriteChannel={activeWriteChannel}
                  onSelectWriteChannel={(channel) => {
                    setActiveWriteChannel(channel);
                    showFeedback('ok', `Control channel set to ${channel.label}`);
                  }}
                  commandFeedback={commandFeedback}
                  onOpenGatt={() => setSection('gatt')}
                  rgbSettings={rgbSettings}
                  onChangeRgbSettings={setRgbSettings}
                />
              )}

              {section === 'gatt' && (
                <GattExplorerView
                  connectedDevice={connectedDevice}
                  services={services}
                  discovering={discovering}
                  activeWriteChannel={activeWriteChannel}
                  onUseForControls={(channel) => {
                    setActiveWriteChannel(channel);
                    showFeedback('ok', `Control channel set to ${channel.label}`);
                    setSection('controller');
                  }}
                  onDiscover={async () => {
                    if (transportRef.current) {
                      const discovered = await discoverGatt(transportRef.current);
                      const channels = collectWritableChannels(discovered);
                      setActiveWriteChannel((prev) =>
                        prev &&
                        channels.some(
                          (c) =>
                            normalizeBleUuid(c.serviceUuid) === normalizeBleUuid(prev.serviceUuid) &&
                            normalizeBleUuid(c.characteristicUuid) ===
                              normalizeBleUuid(prev.characteristicUuid),
                        )
                          ? prev
                          : pickPreferredWriteChannel(channels, profile),
                      );
                    }
                  }}
                  onConnect={handleConnect}
                  onRead={handleRead}
                  onWrite={handleWrite}
                  onToggleSubscribe={handleToggleSubscribe}
                  traffic={traffic}
                  onClearTraffic={() => setTraffic([])}
                  onSaveAsCommand={(draft) => {
                    setCommandModalDraft({
                      ...draft,
                      category: 'custom',
                      status: 'verified',
                    });
                  }}
                />
              )}

              {section === 'protocol' && (
                <ProtocolRegistryView
                  profile={profile}
                  isConnected={Boolean(connectedDevice)}
                  onSaveMetadata={async (patch) => {
                    const updated = await updateProtocolMetadata(patch);
                    setProfile(updated);
                  }}
                  onOpenNewCommand={() =>
                    setCommandModalDraft({
                      serviceUuid: activeWriteChannel?.serviceUuid ?? profile.primaryServiceUuid,
                      characteristicUuid:
                        activeWriteChannel?.characteristicUuid ?? profile.writeCharacteristicUuid,
                      operation: activeWriteChannel?.writeWithoutResponse
                        ? 'writeWithoutResponse'
                        : 'write',
                      category: 'custom',
                      status: 'template',
                    })
                  }
                  onEditCommand={(cmd) => setCommandModalDraft(cmd)}
                  onDeleteCommand={async (id) => {
                    const updated = await deleteProtocolCommand(id);
                    setProfile(updated);
                  }}
                  onSendCommand={async (cmd) => {
                    await handleRunCommand(cmd, cmd.defaultValue);
                  }}
                  onImportJson={async (parsed) => {
                    const updated = await importProtocolJson(parsed);
                    setProfile(updated);
                  }}
                  onResetDefaults={async () => {
                    const updated = await resetProtocolJson();
                    setProfile(updated);
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>

      {commandModalDraft && profile && (
        <CommandModal
          initial={commandModalDraft}
          defaultServiceUuid={profile.primaryServiceUuid}
          defaultWriteUuid={profile.writeCharacteristicUuid}
          onClose={() => setCommandModalDraft(null)}
          onSave={handleSaveCommand}
        />
      )}
    </div>
  );
}

export default App;
