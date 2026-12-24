import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from 'react';
import {
  Battery,
  Bluetooth,
  BluetoothOff,
  Link2,
  Pause,
  Play,
  Power,
  RefreshCw,
  SkipBack,
  SkipForward,
  Speaker,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { hexToRgb, type PayloadParams } from '../ble/bytes';
import { getWebBluetooth } from '../ble/webBluetoothTypes';
import type {
  ActiveWriteChannel,
  BleDeviceSummary,
  BridgeConfig,
  CommandFeedback,
  DashboardBinding,
  LightingEffect,
  ProtocolCommand,
  RgbSettings,
  SpeakerProfile,
  TransportKind,
} from '../types/protocol';
import { RgbLightingPanel } from './RgbLightingPanel';

const SPEAKER_IMAGE_URL = '/src/assets/images/speaker_hero_unit_1798116533009.jpg';

const EQ_OPTIONS: Array<{ label: string; binding: DashboardBinding }> = [
  { label: 'Flat', binding: 'eq.flat' },
  { label: 'Bass', binding: 'eq.bass' },
  { label: 'Vocal', binding: 'eq.vocal' },
  { label: 'Pop', binding: 'eq.pop' },
  { label: 'Rock', binding: 'eq.rock' },
  { label: 'Jazz', binding: 'eq.jazz' },
];

const MODE_OPTIONS: Array<{ label: string; binding: DashboardBinding }> = [
  { label: 'Bluetooth', binding: 'mode.bluetooth' },
  { label: 'AUX In', binding: 'mode.aux' },
  { label: 'TF Card', binding: 'mode.tf' },
  { label: 'USB', binding: 'mode.usb' },
  { label: 'FM Radio', binding: 'mode.fm' },
];

interface ControllerViewProps {
  profile: SpeakerProfile;
  transportKind: TransportKind;
  onChangeTransport: (kind: TransportKind) => void;
  connectedDevice: BleDeviceSummary | null;
  connecting: boolean;
  acceptAllDevices: boolean;
  onToggleAcceptAll: (value: boolean) => void;
  bridgeConfig: BridgeConfig;
  onChangeBridgeConfig: (next: BridgeConfig) => void;
  bridgeDevices: BleDeviceSummary[];
  scanningBridge: boolean;
  onScanBridge: () => Promise<void>;
  onConnect: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRunCommand: (
    command: ProtocolCommand,
    valueOrParams?: number | PayloadParams,
  ) => Promise<boolean>;
  onRefreshDeviceInfo: () => Promise<void>;
  batteryLevel: number | null;
  deviceInfo: { manufacturer?: string; model?: string; firmware?: string };
  errorMessage: string | null;
  availableWriteChannels: ActiveWriteChannel[];
  activeWriteChannel: ActiveWriteChannel | null;
  onSelectWriteChannel: (channel: ActiveWriteChannel) => void;
  commandFeedback: CommandFeedback | null;
  onOpenGatt: () => void;
  rgbSettings: RgbSettings;
  onChangeRgbSettings: Dispatch<SetStateAction<RgbSettings>>;
}

export function ControllerView({
  profile,
  transportKind,
  onChangeTransport,
  connectedDevice,
  connecting,
  acceptAllDevices,
  onToggleAcceptAll,
  bridgeConfig,
  onChangeBridgeConfig,
  bridgeDevices,
  scanningBridge,
  onScanBridge,
  onConnect,
  onDisconnect,
  onRunCommand,
  onRefreshDeviceInfo,
  batteryLevel,
  deviceInfo,
  errorMessage,
  availableWriteChannels,
  activeWriteChannel,
  onSelectWriteChannel,
  commandFeedback,
  onOpenGatt,
  rgbSettings,
  onChangeRgbSettings,
}: ControllerViewProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [volume, setVolume] = useState<number>(() => {
    const cmd = profile.commands.find((c) => c.binding === 'volume.set');
    return cmd?.defaultValue ?? 16;
  });
  const [muted, setMuted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeEq, setActiveEq] = useState<DashboardBinding>('eq.flat');
  const [activeMode, setActiveMode] = useState<DashboardBinding>('mode.bluetooth');
  const [confirmPower, setConfirmPower] = useState(false);
  const volumeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (volumeTimerRef.current) window.clearTimeout(volumeTimerRef.current);
    };
  }, []);

  const webBtSupported = useMemo(() => Boolean(getWebBluetooth()), []);

  const byBinding = useMemo(() => {
    const map = new Map<DashboardBinding, ProtocolCommand>();
    for (const cmd of profile.commands) {
      if (cmd.binding) {
        map.set(cmd.binding, cmd);
      }
    }
    return map;
  }, [profile.commands]);

  const customCommands = useMemo(
    () =>
      profile.commands.filter(
        (c) => c.category === 'custom' || (!c.binding && c.category !== 'telemetry'),
      ),
    [profile.commands],
  );

  const volSetCmd = byBinding.get('volume.set');
  const volMin = volSetCmd?.minValue ?? 0;
  const volMax = volSetCmd?.maxValue ?? 31;
  const volPct = Math.round(((volume - volMin) / Math.max(1, volMax - volMin)) * 100);

  const isConnected = Boolean(connectedDevice);
  const canPlayToggle =
    byBinding.has('playback.playPause') ||
    byBinding.has('playback.play') ||
    byBinding.has('playback.pause');

  const triggerBinding = async (
    binding: DashboardBinding,
    params?: number | PayloadParams,
  ): Promise<boolean> => {
    const cmd = byBinding.get(binding);
    if (!cmd) return false;
    return onRunCommand(cmd, params);
  };

  const handlePlayToggle = async () => {
    if (byBinding.has('playback.playPause')) {
      const ok = await triggerBinding('playback.playPause');
      if (ok) setIsPlaying((prev) => !prev);
      return;
    }
    const targetBinding: DashboardBinding = isPlaying ? 'playback.pause' : 'playback.play';
    const fallbackBinding: DashboardBinding = isPlaying ? 'playback.play' : 'playback.pause';
    const ok = await triggerBinding(byBinding.has(targetBinding) ? targetBinding : fallbackBinding);
    if (ok) setIsPlaying((prev) => !prev);
  };

  const handleVolumeSlide = (nextVal: number) => {
    const clamped = Math.max(volMin, Math.min(volMax, nextVal));
    setMuted(clamped === 0);
    setVolume(clamped);
    if (!isConnected) return;
    if (volumeTimerRef.current) window.clearTimeout(volumeTimerRef.current);
    volumeTimerRef.current = window.setTimeout(() => {
      void triggerBinding('volume.set', clamped);
    }, 65);
  };

  const handleVolumeStep = async (delta: number) => {
    if (volumeTimerRef.current) {
      window.clearTimeout(volumeTimerRef.current);
      volumeTimerRef.current = null;
    }
    const clamped = Math.max(volMin, Math.min(volMax, volume + delta));
    setMuted(clamped === 0);
    setVolume(clamped);
    if (!isConnected) return;
    if (volSetCmd) {
      await triggerBinding('volume.set', clamped);
    } else if (delta > 0 && byBinding.has('volume.up')) {
      await triggerBinding('volume.up');
    } else if (delta < 0 && byBinding.has('volume.down')) {
      await triggerBinding('volume.down');
    }
  };

  const ambientRgb = useMemo(() => hexToRgb(rgbSettings.hex), [rgbSettings.hex]);
  const ambientActive = rgbSettings.enabled && rgbSettings.brightness > 0 && rgbSettings.effect !== 'off';
  const ambientIntensity = ambientActive ? Math.max(0.14, rgbSettings.brightness / 100) : 0;
  const ambientAnimClass = !ambientActive
    ? ''
    : rgbSettings.effect === 'breathing'
      ? 'ambient-glow-breathing'
      : rgbSettings.effect === 'rainbow'
        ? 'ambient-glow-rainbow'
        : rgbSettings.effect === 'pulse'
          ? 'ambient-glow-pulse'
          : 'ambient-glow-solid';

  return (
    <div className="space-y-6 animate-view-enter">
      {/* Connection Header with Ambient RGB Glow */}
      <section
        className="relative overflow-hidden bg-surface border border-line rounded-xl p-5 space-y-4 transition-colors duration-300"
        style={
          ambientActive
            ? {
                borderColor: `rgba(${ambientRgb.r}, ${ambientRgb.g}, ${ambientRgb.b}, ${Math.min(0.45, ambientIntensity * 0.42)})`,
              }
            : undefined
        }
      >
        {/* Pulsing ambient background aura */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-300"
          style={{ opacity: ambientIntensity }}
        >
          <div
            className={`absolute left-1/4 top-1/2 w-[110%] h-[220%] blur-3xl ${ambientAnimClass}`}
            style={{
              background: `radial-gradient(ellipse at center, rgba(${ambientRgb.r}, ${ambientRgb.g}, ${ambientRgb.b}, 0.34) 0%, rgba(${ambientRgb.r}, ${ambientRgb.g}, ${ambientRgb.b}, 0.1) 46%, transparent 74%)`,
            }}
          />
        </div>

        {/* Crisp bottom accent line matching RGB selection */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-[2px] transition-opacity duration-300 ${
            ambientActive && rgbSettings.effect === 'rainbow' ? 'rgb-effect-rainbow' : ''
          }`}
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${rgbSettings.hex} 50%, transparent 100%)`,
            opacity: ambientActive ? Math.min(0.85, ambientIntensity * 0.85) : 0,
          }}
        />

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-base font-semibold text-ink">{profile.profileName}</h2>
            <p className="text-xs text-ink-muted">
              {transportKind === 'web-bluetooth' && !webBtSupported
                ? 'Open in Chrome or Edge on HTTPS/localhost, or switch to Android Bridge.'
                : profile.modelHint}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              className="inline-flex items-center p-1 bg-canvas border border-line rounded-lg"
              role="tablist"
              aria-label="Bluetooth connection method"
            >
              {(
                [
                  { id: 'web-bluetooth', label: 'Web Bluetooth' },
                  { id: 'android-bridge', label: 'Android Bridge' },
                ] as const
              ).map((tab) => {
                const active = transportKind === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    disabled={isConnected}
                    onClick={() => onChangeTransport(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-accent text-white'
                        : 'text-ink-muted hover:text-ink disabled:opacity-50'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {transportKind === 'web-bluetooth' && (
              <label className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={acceptAllDevices}
                  onChange={(e) => onToggleAcceptAll(e.target.checked)}
                  disabled={isConnected}
                  className="accent-accent"
                />
                <span>Show all</span>
              </label>
            )}
          </div>
        </div>

        {transportKind === 'android-bridge' && (
          <div className="relative z-10 pt-3 border-t border-line grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <label className="md:col-span-4 space-y-1">
              <span className="text-xs text-ink-muted">Bridge URL</span>
              <input
                type="url"
                value={bridgeConfig.baseUrl}
                disabled={isConnected}
                onChange={(e) =>
                  onChangeBridgeConfig({ ...bridgeConfig, baseUrl: e.target.value })
                }
                placeholder="http://192.168.1.42:8765"
                className="w-full px-3 py-2 text-sm font-mono bg-canvas border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent"
              />
            </label>
            <label className="md:col-span-3 space-y-1">
              <span className="text-xs text-ink-muted">Session Token</span>
              <input
                type="password"
                value={bridgeConfig.token}
                disabled={isConnected}
                onChange={(e) =>
                  onChangeBridgeConfig({ ...bridgeConfig, token: e.target.value })
                }
                placeholder="Bearer token"
                className="w-full px-3 py-2 text-sm font-mono bg-canvas border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent"
              />
            </label>
            <label className="md:col-span-3 space-y-1">
              <span className="text-xs text-ink-muted">Speaker</span>
              <select
                value={bridgeConfig.selectedDeviceId}
                disabled={isConnected}
                onChange={(e) =>
                  onChangeBridgeConfig({ ...bridgeConfig, selectedDeviceId: e.target.value })
                }
                className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              >
                <option value="">
                  {bridgeDevices.length > 0 ? 'Select speaker…' : 'Scan first'}
                </option>
                {bridgeDevices.map((dev) => (
                  <option key={dev.id} value={dev.id}>
                    {dev.name}
                    {dev.rssi !== undefined ? ` (${dev.rssi} dBm)` : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="md:col-span-2">
              <button
                type="button"
                disabled={isConnected || scanningBridge || !bridgeConfig.baseUrl.trim()}
                onClick={onScanBridge}
                className="w-full px-3 py-2 text-sm font-medium bg-surface-raised hover:bg-surface-hover border border-line rounded-lg text-ink disabled:opacity-50 whitespace-nowrap"
              >
                {scanningBridge ? 'Scanning…' : 'Scan BLE'}
              </button>
            </div>
          </div>
        )}

        {isConnected && (
          <div className="relative z-10 pt-3 border-t border-line flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <span className="text-ink-muted whitespace-nowrap">Control Channel</span>
              {availableWriteChannels.length > 0 ? (
                <select
                  aria-label="Active BLE control channel"
                  value={
                    activeWriteChannel
                      ? `${activeWriteChannel.serviceUuid}::${activeWriteChannel.characteristicUuid}`
                      : ''
                  }
                  onChange={(e) => {
                    const match = availableWriteChannels.find(
                      (c) => `${c.serviceUuid}::${c.characteristicUuid}` === e.target.value,
                    );
                    if (match) onSelectWriteChannel(match);
                  }}
                  className="px-2.5 py-1.5 text-xs font-mono bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                >
                  {availableWriteChannels.map((ch) => (
                    <option
                      key={`${ch.serviceUuid}::${ch.characteristicUuid}`}
                      value={`${ch.serviceUuid}::${ch.characteristicUuid}`}
                    >
                      {ch.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-signal-warn">No writable channel detected</span>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenGatt}
              className="text-xs text-ink-muted hover:text-ink underline underline-offset-4 whitespace-nowrap"
            >
              Inspect GATT
            </button>
          </div>
        )}

        {errorMessage && (
          <div role="alert" className="relative z-10 text-xs text-signal-err pt-2 border-t border-line">
            {errorMessage}
          </div>
        )}

        {commandFeedback && !errorMessage && (
          <div
            role="status"
            aria-live="polite"
            className={`relative z-10 pt-2 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs ${
              commandFeedback.kind === 'error' ? 'text-signal-err' : 'text-signal-ok'
            }`}
          >
            <span className="truncate">{commandFeedback.text}</span>
            {commandFeedback.hex && (
              <span className="font-mono tabular-nums text-ink-subtle shrink-0">
                {commandFeedback.hex}
              </span>
            )}
          </div>
        )}
      </section>

      {/* Main 2-column controller grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Hardware Unit + Playback */}
        <section className="lg:col-span-5 bg-surface border border-line rounded-xl overflow-hidden flex flex-col">
          <div className="relative aspect-[4/3] w-full bg-canvas border-b border-line overflow-hidden">
            {!imgFailed ? (
              <img
                src={SPEAKER_IMAGE_URL}
                alt="Portable Bluetooth speaker"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-ink-subtle bg-gradient-to-br from-surface-raised to-canvas">
                <Speaker className="w-10 h-10" strokeWidth={1.5} />
                <span className="text-sm">{profile.manufacturer} Speaker</span>
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
            <div className="absolute inset-x-5 bottom-4 flex items-end justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-lg font-bold text-white truncate">
                  {connectedDevice ? connectedDevice.name : profile.profileName}
                </h1>
                <p className="text-xs text-slate-300 flex items-center gap-2">
                  <span
                    className={`inline-block w-1.5 h-1.5 rounded-full ${
                      isConnected ? 'bg-signal-ok' : 'bg-slate-400'
                    }`}
                  />
                  <span>{isConnected ? 'Connected' : 'Disconnected'}</span>
                </p>
              </div>
              {batteryLevel !== null && (
                <div className="flex items-center gap-1.5 text-sm font-mono tabular-nums text-white shrink-0">
                  <Battery className="w-4 h-4 text-signal-ok" />
                  <span>{batteryLevel}%</span>
                </div>
              )}
            </div>
          </div>

          <div className="p-6 flex-1 flex flex-col justify-between gap-6">
            <div className="flex items-center justify-between gap-3 text-xs text-ink-muted">
              <span className="truncate">
                {[deviceInfo.manufacturer, deviceInfo.model, deviceInfo.firmware]
                  .filter(Boolean)
                  .join(' · ') || profile.chipsetNotes}
              </span>
              {isConnected && (
                <button
                  type="button"
                  onClick={onRefreshDeviceInfo}
                  className="inline-flex items-center gap-1.5 text-ink-muted hover:text-ink whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
                </button>
              )}
            </div>

            <div className="space-y-3">
              <div className="text-xs font-medium text-ink-muted">Playback</div>
              <div className="grid grid-cols-3 gap-3">
                <button
                  type="button"
                  disabled={!isConnected || !byBinding.has('playback.previous')}
                  onClick={() => triggerBinding('playback.previous')}
                  aria-label="Previous track"
                  className="h-12 flex items-center justify-center bg-surface-raised hover:bg-surface-hover border border-line rounded-lg text-ink disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <SkipBack className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  disabled={!isConnected || !canPlayToggle}
                  onClick={handlePlayToggle}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="h-12 flex items-center justify-center bg-accent hover:bg-accent-hover rounded-lg text-white disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
                </button>
                <button
                  type="button"
                  disabled={!isConnected || !byBinding.has('playback.next')}
                  onClick={() => triggerBinding('playback.next')}
                  aria-label="Next track"
                  className="h-12 flex items-center justify-center bg-surface-raised hover:bg-surface-hover border border-line rounded-lg text-ink disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <SkipForward className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-line flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!isConnected || !byBinding.has('system.twsPair')}
                onClick={() => triggerBinding('system.twsPair')}
                className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium bg-surface-raised hover:bg-surface-hover border border-line rounded-lg text-ink disabled:opacity-40 whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>TWS Pair</span>
              </button>
              {!confirmPower ? (
                <button
                  type="button"
                  disabled={!isConnected || !byBinding.has('system.powerOff')}
                  onClick={() => setConfirmPower(true)}
                  className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium bg-surface-raised hover:bg-surface-hover border border-line rounded-lg text-ink disabled:opacity-40 whitespace-nowrap"
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>Standby</span>
                </button>
              ) : (
                <div className="flex-1 min-w-[160px] flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      setConfirmPower(false);
                      await triggerBinding('system.powerOff');
                    }}
                    className="flex-1 px-2.5 py-2 text-xs font-medium bg-signal-err text-white rounded-lg hover:opacity-90 whitespace-nowrap"
                  >
                    Confirm Off
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmPower(false)}
                    className="px-2.5 py-2 text-xs text-ink-muted hover:text-ink border border-line rounded-lg whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {!isConnected ? (
              <button
                type="button"
                disabled={connecting}
                onClick={onConnect}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-accent hover:bg-accent-hover text-white rounded-lg disabled:opacity-50"
              >
                <Bluetooth className="w-4 h-4" />
                <span>{connecting ? 'Connecting…' : 'Connect Speaker'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onDisconnect}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-surface-raised hover:bg-surface-hover border border-line text-ink rounded-lg"
              >
                <BluetoothOff className="w-4 h-4" />
                <span>Disconnect</span>
              </button>
            )}
          </div>
        </section>

        {/* Right: Volume, EQ, Source, Custom */}
        <section className="lg:col-span-7 bg-surface border border-line rounded-xl p-6 flex flex-col justify-between gap-7">
          <div className="space-y-4">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="text-base font-semibold text-ink">Master Volume</h2>
              <div className="text-3xl font-bold font-mono tabular-nums text-ink">
                {muted ? '0%' : `${volPct}%`}
              </div>
            </div>

            <div className="flex items-center gap-4">
              <button
                type="button"
                disabled={!isConnected || (!byBinding.has('volume.mute') && !volSetCmd)}
                onClick={async () => {
                  if (volumeTimerRef.current) {
                    window.clearTimeout(volumeTimerRef.current);
                    volumeTimerRef.current = null;
                  }
                  const next = !muted;
                  if (byBinding.has('volume.mute')) {
                    const ok = await triggerBinding('volume.mute');
                    if (ok) setMuted(next);
                  } else if (volSetCmd) {
                    const ok = await triggerBinding('volume.set', next ? 0 : Math.max(1, volume));
                    if (ok) setMuted(next);
                  }
                }}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className={`p-2.5 rounded-lg border disabled:opacity-40 ${
                  muted
                    ? 'bg-accent border-accent text-white'
                    : 'bg-surface-raised border-line text-ink hover:bg-surface-hover'
                }`}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <input
                type="range"
                min={volMin}
                max={volMax}
                value={muted ? volMin : volume}
                disabled={!isConnected || !volSetCmd}
                onChange={(e) => handleVolumeSlide(Number(e.target.value))}
                aria-label="Master volume"
                className="studio-slider flex-1"
              />

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={!isConnected || (!volSetCmd && !byBinding.has('volume.down'))}
                  onClick={() => handleVolumeStep(-1)}
                  className="w-9 h-9 text-sm font-mono bg-surface-raised hover:bg-surface-hover border border-line rounded-lg text-ink disabled:opacity-40"
                >
                  −
                </button>
                <button
                  type="button"
                  disabled={!isConnected || (!volSetCmd && !byBinding.has('volume.up'))}
                  onClick={() => handleVolumeStep(1)}
                  className="w-9 h-9 text-sm font-mono bg-surface-raised hover:bg-surface-hover border border-line rounded-lg text-ink disabled:opacity-40"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-line space-y-3">
            <h2 className="text-base font-semibold text-ink">Equalizer Presets</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {EQ_OPTIONS.map((opt) => {
                const cmd = byBinding.get(opt.binding);
                const selected = activeEq === opt.binding;
                return (
                  <button
                    key={opt.binding}
                    type="button"
                    disabled={!isConnected || !cmd}
                    onClick={async () => {
                      const ok = await triggerBinding(opt.binding);
                      if (ok) setActiveEq(opt.binding);
                    }}
                    className={`px-4 py-2.5 text-sm font-medium rounded-lg border text-left disabled:opacity-40 whitespace-nowrap ${
                      selected
                        ? 'bg-accent border-accent text-white'
                        : 'bg-surface-raised border-line text-ink hover:bg-surface-hover'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-6 border-t border-line space-y-3">
            <h2 className="text-base font-semibold text-ink">Input Source</h2>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {MODE_OPTIONS.map((opt) => {
                const cmd = byBinding.get(opt.binding);
                const selected = activeMode === opt.binding;
                return (
                  <button
                    key={opt.binding}
                    type="button"
                    disabled={!isConnected || !cmd}
                    onClick={async () => {
                      const ok = await triggerBinding(opt.binding);
                      if (ok) setActiveMode(opt.binding);
                    }}
                    className={`px-3 py-2 text-xs font-medium rounded-lg border text-center disabled:opacity-40 whitespace-nowrap ${
                      selected
                        ? 'bg-ink text-canvas border-ink'
                        : 'bg-surface-raised border-line text-ink hover:bg-surface-hover'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {customCommands.length > 0 && (
            <div className="pt-6 border-t border-line space-y-3">
              <h2 className="text-base font-semibold text-ink">Custom Controls</h2>
              <div className="flex flex-wrap gap-2">
                {customCommands.map((cmd) => (
                  <button
                    key={cmd.id}
                    type="button"
                    disabled={!isConnected}
                    onClick={() => onRunCommand(cmd, cmd.defaultValue)}
                    className="px-3.5 py-2 text-xs font-medium bg-surface-raised hover:bg-surface-hover border border-line rounded-lg text-ink disabled:opacity-40 whitespace-nowrap"
                  >
                    {cmd.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Customizable RGB Lighting Studio */}
      <RgbLightingPanel
        settings={rgbSettings}
        onChangeSettings={onChangeRgbSettings}
        isConnected={isConnected}
        hasPowerOn={byBinding.has('lighting.on')}
        hasPowerOff={byBinding.has('lighting.off')}
        hasRgb={byBinding.has('lighting.rgb')}
        hasBrightness={byBinding.has('lighting.brightness')}
        hasEffect={byBinding.has('lighting.effect')}
        hasCycle={byBinding.has('lighting.cycle')}
        onTogglePower={async (enabled) => {
          await triggerBinding(enabled ? 'lighting.on' : 'lighting.off');
        }}
        onApplyColor={async (_hex, r, g, b) => {
          await triggerBinding('lighting.rgb', { r, g, b });
        }}
        onApplyBrightness={async (brightness) => {
          await triggerBinding('lighting.brightness', { brightness, value: brightness });
        }}
        onApplyEffect={async (_effect: LightingEffect, code: number) => {
          await triggerBinding('lighting.effect', { value: code });
        }}
        onCycleMode={async () => {
          await triggerBinding('lighting.cycle');
        }}
      />
    </div>
  );
}
