import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { bytesToHex, compileCommandPayload } from '../ble/bytes';
import type {
  ChecksumType,
  CommandCategory,
  CommandOperation,
  CommandStatus,
  DashboardBinding,
  ProtocolCommand,
} from '../types/protocol';

const CATEGORIES: CommandCategory[] = [
  'playback',
  'volume',
  'eq',
  'mode',
  'lighting',
  'system',
  'telemetry',
  'custom',
];

const BINDINGS: Array<{ value: DashboardBinding; label: string }> = [
  { value: '', label: 'None (appears in Custom Controls)' },
  { value: 'playback.playPause', label: 'Playback: Play / Pause' },
  { value: 'playback.previous', label: 'Playback: Previous Track' },
  { value: 'playback.next', label: 'Playback: Next Track' },
  { value: 'volume.set', label: 'Volume: Set Level (slider)' },
  { value: 'volume.up', label: 'Volume: Step Up' },
  { value: 'volume.down', label: 'Volume: Step Down' },
  { value: 'volume.mute', label: 'Volume: Mute Toggle' },
  { value: 'eq.flat', label: 'EQ: Flat' },
  { value: 'eq.bass', label: 'EQ: Bass' },
  { value: 'eq.vocal', label: 'EQ: Vocal' },
  { value: 'eq.pop', label: 'EQ: Pop' },
  { value: 'eq.rock', label: 'EQ: Rock' },
  { value: 'eq.jazz', label: 'EQ: Jazz' },
  { value: 'mode.bluetooth', label: 'Mode: Bluetooth' },
  { value: 'mode.aux', label: 'Mode: AUX In' },
  { value: 'mode.tf', label: 'Mode: TF Card' },
  { value: 'mode.usb', label: 'Mode: USB' },
  { value: 'mode.fm', label: 'Mode: FM Radio' },
  { value: 'lighting.cycle', label: 'Lighting: Cycle Mode' },
  { value: 'lighting.on', label: 'Lighting: Turn On' },
  { value: 'lighting.off', label: 'Lighting: Turn Off' },
  { value: 'lighting.rgb', label: 'Lighting: Custom RGB Color ({r} {g} {b})' },
  { value: 'lighting.brightness', label: 'Lighting: Brightness ({brightness})' },
  { value: 'lighting.effect', label: 'Lighting: Effect Preset ({value})' },
  { value: 'system.twsPair', label: 'System: TWS Pair' },
  { value: 'system.powerOff', label: 'System: Power Off' },
  { value: 'telemetry.battery', label: 'Telemetry: Battery Level' },
  { value: 'telemetry.manufacturer', label: 'Telemetry: Manufacturer' },
  { value: 'telemetry.model', label: 'Telemetry: Model' },
  { value: 'telemetry.firmware', label: 'Telemetry: Firmware' },
];

interface CommandModalProps {
  initial?: Partial<ProtocolCommand> & { id?: string };
  defaultServiceUuid: string;
  defaultWriteUuid: string;
  onClose: () => void;
  onSave: (command: Omit<ProtocolCommand, 'id'>, existingId?: string) => Promise<void>;
}

export function CommandModal({
  initial,
  defaultServiceUuid,
  defaultWriteUuid,
  onClose,
  onSave,
}: CommandModalProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState<CommandCategory>(initial?.category ?? 'custom');
  const [binding, setBinding] = useState<DashboardBinding>(initial?.binding ?? '');
  const [serviceUuid, setServiceUuid] = useState(initial?.serviceUuid ?? defaultServiceUuid);
  const [characteristicUuid, setCharacteristicUuid] = useState(
    initial?.characteristicUuid ?? defaultWriteUuid,
  );
  const [operation, setOperation] = useState<CommandOperation>(
    initial?.operation ?? 'writeWithoutResponse',
  );
  const [payloadTemplate, setPayloadTemplate] = useState(initial?.payloadTemplate ?? '');
  const [checksum, setChecksum] = useState<ChecksumType>(initial?.checksum ?? 'none');
  const [checksumStartOffset, setChecksumStartOffset] = useState<string>(
    initial?.checksumStartOffset !== undefined ? String(initial.checksumStartOffset) : '0',
  );
  const [minValue, setMinValue] = useState<string>(
    initial?.minValue !== undefined ? String(initial.minValue) : '',
  );
  const [maxValue, setMaxValue] = useState<string>(
    initial?.maxValue !== undefined ? String(initial.maxValue) : '',
  );
  const [defaultValue, setDefaultValue] = useState<string>(
    initial?.defaultValue !== undefined ? String(initial.defaultValue) : '',
  );
  const [status, setStatus] = useState<CommandStatus>(initial?.status ?? 'template');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = useMemo(() => {
    if (operation === 'read') return { hex: 'Read operation (no payload)', error: null };
    try {
      const compiled = compileCommandPayload(
        {
          payloadTemplate,
          checksum,
          checksumStartOffset: Number(checksumStartOffset) || 0,
          minValue: minValue !== '' ? Number(minValue) : undefined,
          maxValue: maxValue !== '' ? Number(maxValue) : undefined,
          defaultValue: defaultValue !== '' ? Number(defaultValue) : undefined,
        },
        {
          value: defaultValue !== '' ? Number(defaultValue) : 10,
          r: 59,
          g: 130,
          b: 246,
          brightness: defaultValue !== '' ? Number(defaultValue) : 80,
        },
      );
      return { hex: bytesToHex(compiled) || '—', error: null };
    } catch (err) {
      return { hex: '', error: err instanceof Error ? err.message : 'Invalid template' };
    }
  }, [payloadTemplate, checksum, checksumStartOffset, minValue, maxValue, defaultValue, operation]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await onSave(
        {
          name: name.trim(),
          category,
          binding,
          serviceUuid: serviceUuid.trim(),
          characteristicUuid: characteristicUuid.trim(),
          operation,
          payloadTemplate: payloadTemplate.trim(),
          checksum,
          checksumStartOffset:
            checksumStartOffset.trim() !== '' ? Number(checksumStartOffset) : undefined,
          minValue: minValue.trim() !== '' ? Number(minValue) : undefined,
          maxValue: maxValue.trim() !== '' ? Number(maxValue) : undefined,
          defaultValue: defaultValue.trim() !== '' ? Number(defaultValue) : undefined,
          status,
          notes: notes.trim(),
        },
        initial?.id,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save command.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={initial?.id ? 'Edit protocol command' : 'Add protocol command'}
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-surface border border-line rounded-xl">
        <div className="px-6 py-4 border-b border-line flex items-center justify-between gap-4 sticky top-0 bg-surface">
          <h2 className="text-base font-semibold text-ink">
            {initial?.id ? 'Edit Protocol Command' : 'Add Protocol Command'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-ink-muted hover:text-ink rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1">
              <span className="text-xs text-ink-muted">Command Name</span>
              <input
                required
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Bass Boost On"
                className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-muted">Category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as CommandCategory)}
                className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.charAt(0).toUpperCase() + c.slice(1)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1">
              <span className="text-xs text-ink-muted">Dashboard Binding</span>
              <select
                value={binding}
                onChange={(e) => setBinding(e.target.value as DashboardBinding)}
                className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              >
                {BINDINGS.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-muted">Verification Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as CommandStatus)}
                className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              >
                <option value="template">Preset</option>
                <option value="verified">Verified</option>
                <option value="standard">Standard</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1">
              <span className="text-xs text-ink-muted">Service UUID (16-bit or 128-bit)</span>
              <input
                required
                type="text"
                value={serviceUuid}
                onChange={(e) => setServiceUuid(e.target.value)}
                placeholder="ae00"
                className="w-full px-3 py-2 text-xs font-mono bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-muted">Characteristic UUID</span>
              <input
                required
                type="text"
                value={characteristicUuid}
                onChange={(e) => setCharacteristicUuid(e.target.value)}
                placeholder="ae01"
                className="w-full px-3 py-2 text-xs font-mono bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="space-y-1">
              <span className="text-xs text-ink-muted">GATT Operation</span>
              <select
                value={operation}
                onChange={(e) => setOperation(e.target.value as CommandOperation)}
                className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              >
                <option value="writeWithoutResponse">Write Without Response</option>
                <option value="write">Write With Response</option>
                <option value="read">Read</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-muted">Checksum Type</span>
              <select
                value={checksum}
                onChange={(e) => setChecksum(e.target.value as ChecksumType)}
                className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              >
                <option value="none">None</option>
                <option value="sum8">SUM-8</option>
                <option value="xor">XOR-8</option>
                <option value="invsum8">Inverted SUM-8</option>
                <option value="crc8">CRC-8 / MAXIM</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-muted">Checksum Start Byte</span>
              <input
                type="number"
                min={0}
                max={64}
                value={checksumStartOffset}
                onChange={(e) => setChecksumStartOffset(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              />
            </label>
          </div>

          {operation !== 'read' && (
            <div className="space-y-1">
              <span className="text-xs text-ink-muted">
                Payload Template (hex bytes, optional{' '}
                <code className="font-mono text-ink">{'{value}'}</code>,{' '}
                <code className="font-mono text-ink">{'{r} {g} {b}'}</code>,{' '}
                <code className="font-mono text-ink">{'{brightness}'}</code>,{' '}
                <code className="font-mono text-ink">{'{checksum:sum8}'}</code>)
              </span>
              <input
                required
                type="text"
                value={payloadTemplate}
                onChange={(e) => setPayloadTemplate(e.target.value)}
                placeholder="AA 02 01 {value} {checksum:sum8}"
                className="w-full px-3 py-2 text-sm font-mono bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              />
              <div className="text-xs font-mono tabular-nums text-ink-muted">
                {preview.error ? (
                  <span className="text-signal-err">{preview.error}</span>
                ) : (
                  <span>Compiled sample: {preview.hex}</span>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-4">
            <label className="space-y-1">
              <span className="text-xs text-ink-muted">Min Value</span>
              <input
                type="number"
                min={0}
                max={255}
                value={minValue}
                onChange={(e) => setMinValue(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-muted">Max Value</span>
              <input
                type="number"
                min={0}
                max={255}
                value={maxValue}
                onChange={(e) => setMaxValue(e.target.value)}
                placeholder="31"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-muted">Default Value</span>
              <input
                type="number"
                min={0}
                max={255}
                value={defaultValue}
                onChange={(e) => setDefaultValue(e.target.value)}
                placeholder="16"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              />
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="text-xs text-ink-muted">Notes</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Document how this command was observed and whether the speaker sends an ACK."
              className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent resize-y"
            />
          </label>

          {error && <p className="text-xs text-signal-err">{error}</p>}

          <div className="pt-3 border-t border-line flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-ink-muted hover:text-ink"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || Boolean(preview.error)}
              className="px-4 py-2 text-xs font-medium bg-accent hover:bg-accent-hover text-white rounded-lg disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Command'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
