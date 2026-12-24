import { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  BookmarkPlus,
  Lock,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { bytesToHex, parseInputBytes } from '../ble/bytes';
import { formatShortUuid } from '../ble/uuids';
import type {
  ActiveWriteChannel,
  BleDeviceSummary,
  BleTrafficEntry,
  DiscoveredCharacteristic,
  DiscoveredService,
} from '../types/protocol';

interface GattExplorerViewProps {
  connectedDevice: BleDeviceSummary | null;
  services: DiscoveredService[];
  discovering: boolean;
  activeWriteChannel: ActiveWriteChannel | null;
  onUseForControls: (channel: ActiveWriteChannel) => void;
  onDiscover: () => Promise<void>;
  onConnect: () => Promise<void>;
  onRead: (serviceUuid: string, charUuid: string) => Promise<void>;
  onWrite: (
    serviceUuid: string,
    charUuid: string,
    bytes: Uint8Array,
    withoutResponse: boolean,
  ) => Promise<void>;
  onToggleSubscribe: (serviceUuid: string, charUuid: string, enable: boolean) => Promise<void>;
  traffic: BleTrafficEntry[];
  onClearTraffic: () => void;
  onSaveAsCommand: (draft: {
    serviceUuid: string;
    characteristicUuid: string;
    payloadTemplate: string;
    operation: 'write' | 'writeWithoutResponse' | 'read';
  }) => void;
}

function formatProperties(props: DiscoveredCharacteristic['properties']): string {
  const list: string[] = [];
  if (props.read) list.push('Read');
  if (props.write) list.push('Write');
  if (props.writeWithoutResponse) list.push('Write No Resp');
  if (props.notify) list.push('Notify');
  if (props.indicate) list.push('Indicate');
  if (props.broadcast) list.push('Broadcast');
  return list.join(' · ') || 'None';
}

export function GattExplorerView({
  connectedDevice,
  services,
  discovering,
  activeWriteChannel,
  onUseForControls,
  onDiscover,
  onConnect,
  onRead,
  onWrite,
  onToggleSubscribe,
  traffic,
  onClearTraffic,
  onSaveAsCommand,
}: GattExplorerViewProps) {
  const [search, setSearch] = useState('');
  const [selectedServiceUuid, setSelectedServiceUuid] = useState<string>('');
  const [selectedCharUuid, setSelectedCharUuid] = useState<string>('');
  const [inputEncoding, setInputEncoding] = useState<'hex' | 'utf8' | 'dec'>('hex');
  const [rawInput, setRawInput] = useState('');
  const [withoutResponse, setWithoutResponse] = useState(true);
  const [confirmWrite, setConfirmWrite] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return services;
    return services.filter(
      (svc) =>
        svc.uuid.toLowerCase().includes(q) ||
        svc.name.toLowerCase().includes(q) ||
        svc.characteristics.some(
          (c) => c.uuid.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
        ),
    );
  }, [services, search]);

  const activeService = useMemo(() => {
    return (
      filteredServices.find((s) => s.uuid === selectedServiceUuid) ??
      filteredServices[0] ??
      null
    );
  }, [filteredServices, selectedServiceUuid]);

  const activeChar = useMemo(() => {
    if (!activeService) return null;
    return (
      activeService.characteristics.find((c) => c.uuid === selectedCharUuid) ??
      activeService.characteristics[0] ??
      null
    );
  }, [activeService, selectedCharUuid]);

  const parsedPreview = useMemo(() => {
    try {
      const bytes = parseInputBytes(rawInput, inputEncoding);
      return { bytes, hex: bytesToHex(bytes), error: null as string | null };
    } catch (err) {
      return {
        bytes: new Uint8Array(0),
        hex: '',
        error: err instanceof Error ? err.message : 'Invalid payload',
      };
    }
  }, [rawInput, inputEncoding]);

  const handleSendWrite = async () => {
    if (!activeService || !activeChar) return;
    setWriteError(null);
    if (activeChar.isRestrictedDfu) {
      setWriteError('Writes to firmware update (DFU/OTA) characteristics are blocked.');
      return;
    }
    if (parsedPreview.error) {
      setWriteError(parsedPreview.error);
      return;
    }
    if (parsedPreview.bytes.length === 0) {
      setWriteError('Enter at least one byte to write.');
      return;
    }
    if (!confirmWrite) {
      setWriteError('Confirm the write to your speaker before sending.');
      return;
    }
    try {
      await onWrite(
        activeService.uuid,
        activeChar.uuid,
        parsedPreview.bytes,
        withoutResponse,
      );
    } catch (err) {
      setWriteError(err instanceof Error ? err.message : 'Write failed.');
    }
  };

  if (!connectedDevice) {
    return (
      <section className="bg-surface border border-line rounded-xl p-10 text-center space-y-4 animate-view-enter">
        <h1 className="text-xl font-bold text-ink">GATT Explorer</h1>
        <p className="text-sm text-ink-muted max-w-md mx-auto">
          Connect your Bluetooth speaker to browse its GATT services, read values, subscribe to
          notifications, and send commands.
        </p>
        <button
          type="button"
          onClick={onConnect}
          className="px-4 py-2 text-sm font-medium bg-accent hover:bg-accent-hover text-white rounded-lg"
        >
          Connect Speaker
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6 animate-view-enter">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter services or UUIDs…"
            className="w-full pl-9 pr-3 py-2 text-sm bg-surface border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent"
          />
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-ink-muted tabular-nums">
            {services.length} services
          </span>
          <button
            type="button"
            disabled={discovering}
            onClick={onDiscover}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-surface hover:bg-surface-hover border border-line rounded-lg text-ink disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${discovering ? 'animate-spin' : ''}`} />
            <span>{discovering ? 'Refreshing…' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-4 bg-surface border border-line rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-line text-xs font-medium text-ink-muted">
            Services
          </div>
          {filteredServices.length === 0 ? (
            <div className="p-5 text-sm text-ink-muted">No matching services found.</div>
          ) : (
            <div className="divide-y divide-line">
              {filteredServices.map((svc) => {
                const selected = activeService?.uuid === svc.uuid;
                return (
                  <button
                    key={svc.uuid}
                    type="button"
                    onClick={() => {
                      setSelectedServiceUuid(svc.uuid);
                      setSelectedCharUuid(svc.characteristics[0]?.uuid ?? '');
                      setWriteError(null);
                    }}
                    className={`w-full text-left px-4 py-3 space-y-1 ${
                      selected ? 'bg-surface-raised' : 'hover:bg-surface-raised/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-medium truncate ${
                          selected ? 'text-accent' : 'text-ink'
                        }`}
                      >
                        {svc.name}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-ink-muted shrink-0">
                        {svc.characteristics.length}
                      </span>
                    </div>
                    <div className="text-xs font-mono text-ink-subtle truncate">
                      {formatShortUuid(svc.uuid)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <div className="lg:col-span-8 space-y-6">
          <section className="bg-surface border border-line rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-line flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-ink truncate">
                  {activeService ? activeService.name : 'Select a service'}
                </h2>
                {activeService && (
                  <p className="text-xs font-mono text-ink-subtle truncate">{activeService.uuid}</p>
                )}
              </div>
              {activeService?.isRestrictedDfu && (
                <span className="inline-flex items-center gap-1.5 text-xs text-signal-warn shrink-0">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Locked</span>
                </span>
              )}
            </div>

            {!activeService || activeService.characteristics.length === 0 ? (
              <div className="p-5 text-sm text-ink-muted">No characteristics exposed.</div>
            ) : (
              <div className="divide-y divide-line">
                {activeService.characteristics.map((ch) => {
                  const selected = activeChar?.uuid === ch.uuid;
                  const canNotify = ch.properties.notify || ch.properties.indicate;
                  return (
                    <div
                      key={ch.uuid}
                      onClick={() => {
                        setSelectedCharUuid(ch.uuid);
                        setWriteError(null);
                      }}
                      className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 cursor-pointer ${
                        selected ? 'bg-surface-raised' : 'hover:bg-surface-raised/50'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-medium text-ink flex items-center gap-2">
                          <span className="truncate">{ch.name}</span>
                          {ch.isRestrictedDfu && (
                            <Lock className="w-3.5 h-3.5 text-signal-warn shrink-0" />
                          )}
                        </div>
                        <div className="text-xs font-mono text-ink-subtle truncate">
                          {formatShortUuid(ch.uuid)} · {formatProperties(ch.properties)}
                        </div>
                        {ch.lastValueHex && (
                          <div className="text-xs font-mono tabular-nums text-ink-muted pt-0.5">
                            Value: {ch.lastValueHex}
                          </div>
                        )}
                      </div>

                      <div
                        className="flex items-center gap-2 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!ch.isRestrictedDfu &&
                          (ch.properties.write || ch.properties.writeWithoutResponse) && (
                            <button
                              type="button"
                              onClick={() =>
                                onUseForControls({
                                  serviceUuid: activeService.uuid,
                                  characteristicUuid: ch.uuid,
                                  label: `${formatShortUuid(activeService.uuid)} / ${formatShortUuid(ch.uuid)}`,
                                  writeWithoutResponse: ch.properties.writeWithoutResponse,
                                })
                              }
                              className={`px-3 py-1.5 text-xs font-medium border rounded-lg whitespace-nowrap ${
                                activeWriteChannel?.serviceUuid === activeService.uuid &&
                                activeWriteChannel?.characteristicUuid === ch.uuid
                                  ? 'bg-accent border-accent text-white'
                                  : 'bg-canvas border-line text-ink hover:bg-surface-hover'
                              }`}
                            >
                              {activeWriteChannel?.serviceUuid === activeService.uuid &&
                              activeWriteChannel?.characteristicUuid === ch.uuid
                                ? 'Active Control'
                                : 'Use for Controls'}
                            </button>
                          )}
                        {ch.properties.read && (
                          <button
                            type="button"
                            onClick={() => onRead(activeService.uuid, ch.uuid)}
                            className="px-3 py-1.5 text-xs font-medium bg-canvas hover:bg-surface-hover border border-line rounded-lg text-ink whitespace-nowrap"
                          >
                            Read
                          </button>
                        )}
                        {canNotify && (
                          <button
                            type="button"
                            onClick={() =>
                              onToggleSubscribe(activeService.uuid, ch.uuid, !ch.subscribed)
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-lg whitespace-nowrap ${
                              ch.subscribed
                                ? 'bg-accent border-accent text-white'
                                : 'bg-canvas border-line text-ink hover:bg-surface-hover'
                            }`}
                          >
                            {ch.subscribed ? (
                              <>
                                <BellOff className="w-3.5 h-3.5" />
                                <span>Unsubscribe</span>
                              </>
                            ) : (
                              <>
                                <Bell className="w-3.5 h-3.5" />
                                <span>Subscribe</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {activeService && activeChar && (
            <section className="bg-surface border border-line rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold text-ink">
                  Write · {formatShortUuid(activeChar.uuid)}
                </h3>
                <div className="inline-flex p-0.5 bg-canvas border border-line rounded-lg">
                  {(['hex', 'utf8', 'dec'] as const).map((enc) => (
                    <button
                      key={enc}
                      type="button"
                      onClick={() => setInputEncoding(enc)}
                      className={`px-2.5 py-1 text-xs rounded-md ${
                        inputEncoding === enc
                          ? 'bg-surface-raised text-ink font-medium'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {enc.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              {activeChar.isRestrictedDfu ? (
                <div className="p-4 bg-canvas border border-line rounded-lg flex items-start gap-3 text-sm text-signal-warn">
                  <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
                  <span>
                    Writes to firmware update services are locked to prevent hardware damage.
                  </span>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={rawInput}
                      onChange={(e) => {
                        setRawInput(e.target.value);
                        setWriteError(null);
                      }}
                      placeholder={
                        inputEncoding === 'hex'
                          ? 'AA 05 04 10 3B 82 F6'
                          : inputEncoding === 'dec'
                            ? '170 5 4 16'
                            : 'Text payload'
                      }
                      className="w-full px-3 py-2 text-sm font-mono bg-canvas border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent"
                    />
                    <div className="text-xs font-mono tabular-nums text-ink-muted">
                      {parsedPreview.error ? (
                        <span className="text-signal-err">{parsedPreview.error}</span>
                      ) : (
                        <span>{parsedPreview.hex || 'Enter bytes to write'}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-5 text-xs text-ink-muted">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={withoutResponse}
                        onChange={(e) => setWithoutResponse(e.target.checked)}
                        className="accent-accent"
                      />
                      <span>Write without response</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer text-ink">
                      <input
                        type="checkbox"
                        checked={confirmWrite}
                        onChange={(e) => setConfirmWrite(e.target.checked)}
                        className="accent-accent"
                      />
                      <span>Confirm write to speaker</span>
                    </label>
                  </div>

                  {writeError && <p className="text-xs text-signal-err">{writeError}</p>}

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={
                        !activeChar.properties.write && !activeChar.properties.writeWithoutResponse
                      }
                      onClick={handleSendWrite}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-accent hover:bg-accent-hover text-white rounded-lg disabled:opacity-40 whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Send</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onSaveAsCommand({
                          serviceUuid: activeService.uuid,
                          characteristicUuid: activeChar.uuid,
                          payloadTemplate: parsedPreview.hex || '',
                          operation:
                            !activeChar.properties.write &&
                            !activeChar.properties.writeWithoutResponse
                              ? 'read'
                              : withoutResponse
                                ? 'writeWithoutResponse'
                                : 'write',
                        })
                      }
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-surface-raised hover:bg-surface-hover border border-line text-ink rounded-lg whitespace-nowrap"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      <span>Save Command</span>
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      </div>

      {traffic.length > 0 && (
        <section className="bg-surface border border-line rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-line flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-ink">Activity</h2>
            <button
              type="button"
              onClick={onClearTraffic}
              className="text-xs text-ink-muted hover:text-ink whitespace-nowrap"
            >
              Clear
            </button>
          </div>
          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <tbody className="divide-y divide-line">
                {traffic.slice(0, 60).map((entry) => (
                  <tr key={entry.id} className="hover:bg-surface-raised/60">
                    <td className="py-2 pl-5 pr-3 font-mono tabular-nums text-ink-subtle whitespace-nowrap w-28">
                      {entry.timestamp}
                    </td>
                    <td
                      className={`py-2 px-3 font-mono whitespace-nowrap w-20 ${
                        entry.direction === 'tx'
                          ? 'text-accent'
                          : entry.direction === 'notify'
                            ? 'text-signal-ok'
                            : entry.direction === 'error'
                              ? 'text-signal-err'
                              : 'text-ink-muted'
                      }`}
                    >
                      {entry.direction.toUpperCase()}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-ink">
                      {entry.hex || entry.detail || entry.label}
                    </td>
                    <td className="py-2 pr-5 pl-3 font-mono text-ink-subtle whitespace-nowrap text-right">
                      {entry.ascii || ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
