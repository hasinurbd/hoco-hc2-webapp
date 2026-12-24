import { useMemo, useRef, useState } from 'react';
import {
  Download,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatShortUuid } from '../ble/uuids';
import type { CommandCategory, ProtocolCommand, SpeakerProfile } from '../types/protocol';

const FILTER_TABS: Array<{ id: 'all' | CommandCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'playback', label: 'Playback' },
  { id: 'volume', label: 'Volume' },
  { id: 'eq', label: 'EQ' },
  { id: 'mode', label: 'Mode' },
  { id: 'lighting', label: 'RGB' },
  { id: 'system', label: 'System' },
  { id: 'telemetry', label: 'Info' },
  { id: 'custom', label: 'Custom' },
];

interface ProtocolRegistryViewProps {
  profile: SpeakerProfile;
  isConnected: boolean;
  onSaveMetadata: (
    patch: Partial<Omit<SpeakerProfile, 'commands' | 'schemaVersion' | 'updatedAt'>>,
  ) => Promise<void>;
  onOpenNewCommand: () => void;
  onEditCommand: (cmd: ProtocolCommand) => void;
  onDeleteCommand: (id: string) => Promise<void>;
  onSendCommand: (cmd: ProtocolCommand) => Promise<void>;
  onImportJson: (parsed: unknown) => Promise<void>;
  onResetDefaults: () => Promise<void>;
}

export function ProtocolRegistryView({
  profile,
  isConnected,
  onSaveMetadata,
  onOpenNewCommand,
  onEditCommand,
  onDeleteCommand,
  onSendCommand,
  onImportJson,
  onResetDefaults,
}: ProtocolRegistryViewProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | CommandCategory>('all');
  const [editingMeta, setEditingMeta] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [metaDraft, setMetaDraft] = useState({
    profileName: profile.profileName,
    modelHint: profile.modelHint,
    namePrefixes: profile.namePrefixes.join(', '),
    primaryServiceUuid: profile.primaryServiceUuid,
    writeCharacteristicUuid: profile.writeCharacteristicUuid,
    notifyCharacteristicUuid: profile.notifyCharacteristicUuid,
    optionalServices: profile.optionalServices.join(', '),
  });

  const filteredCommands = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profile.commands.filter((cmd) => {
      if (category !== 'all' && cmd.category !== category) return false;
      if (!q) return true;
      return (
        cmd.name.toLowerCase().includes(q) ||
        cmd.payloadTemplate.toLowerCase().includes(q) ||
        cmd.binding.toLowerCase().includes(q) ||
        cmd.characteristicUuid.toLowerCase().includes(q)
      );
    });
  }, [profile.commands, category, search]);

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(profile, null, 2) + '\n'], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hoco-protocol.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      await onImportJson(parsed);
      setFeedback({ kind: 'ok', text: `Imported ${file.name}.` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to import JSON file.',
      });
    }
  };

  const handleMetaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await onSaveMetadata({
        profileName: metaDraft.profileName,
        modelHint: metaDraft.modelHint,
        namePrefixes: metaDraft.namePrefixes
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        primaryServiceUuid: metaDraft.primaryServiceUuid.trim(),
        writeCharacteristicUuid: metaDraft.writeCharacteristicUuid.trim(),
        notifyCharacteristicUuid: metaDraft.notifyCharacteristicUuid.trim(),
        optionalServices: metaDraft.optionalServices
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setEditingMeta(false);
      setFeedback({ kind: 'ok', text: 'Profile saved.' });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to update profile.',
      });
    }
  };

  return (
    <div className="space-y-6 animate-view-enter">
      <section className="bg-surface border border-line rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-lg font-bold text-ink">{profile.profileName}</h1>
            <p className="text-xs text-ink-subtle font-mono">
              Service {formatShortUuid(profile.primaryServiceUuid)} · Write{' '}
              {formatShortUuid(profile.writeCharacteristicUuid)} · Notify{' '}
              {formatShortUuid(profile.notifyCharacteristicUuid)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMetaDraft({
                  profileName: profile.profileName,
                  modelHint: profile.modelHint,
                  namePrefixes: profile.namePrefixes.join(', '),
                  primaryServiceUuid: profile.primaryServiceUuid,
                  writeCharacteristicUuid: profile.writeCharacteristicUuid,
                  notifyCharacteristicUuid: profile.notifyCharacteristicUuid,
                  optionalServices: profile.optionalServices.join(', '),
                });
                setEditingMeta((prev) => !prev);
              }}
              className="px-3 py-2 text-xs font-medium bg-surface-raised hover:bg-surface-hover border border-line rounded-lg text-ink whitespace-nowrap"
            >
              {editingMeta ? 'Close Settings' : 'Profile Settings'}
            </button>
            <button
              type="button"
              onClick={onOpenNewCommand}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-accent hover:bg-accent-hover text-white rounded-lg whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Command</span>
            </button>
          </div>
        </div>

        {editingMeta && (
          <form onSubmit={handleMetaSubmit} className="pt-4 border-t border-line space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1">
                <span className="text-xs text-ink-muted">Profile Name</span>
                <input
                  required
                  type="text"
                  value={metaDraft.profileName}
                  onChange={(e) => setMetaDraft({ ...metaDraft, profileName: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-ink-muted">Model</span>
                <input
                  type="text"
                  value={metaDraft.modelHint}
                  onChange={(e) => setMetaDraft({ ...metaDraft, modelHint: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="space-y-1">
                <span className="text-xs text-ink-muted">Primary Service UUID</span>
                <input
                  required
                  type="text"
                  value={metaDraft.primaryServiceUuid}
                  onChange={(e) =>
                    setMetaDraft({ ...metaDraft, primaryServiceUuid: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs font-mono bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-ink-muted">Write UUID</span>
                <input
                  required
                  type="text"
                  value={metaDraft.writeCharacteristicUuid}
                  onChange={(e) =>
                    setMetaDraft({ ...metaDraft, writeCharacteristicUuid: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs font-mono bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-ink-muted">Notify UUID</span>
                <input
                  required
                  type="text"
                  value={metaDraft.notifyCharacteristicUuid}
                  onChange={(e) =>
                    setMetaDraft({ ...metaDraft, notifyCharacteristicUuid: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs font-mono bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1">
                <span className="text-xs text-ink-muted">Scan Name Prefixes</span>
                <input
                  type="text"
                  value={metaDraft.namePrefixes}
                  onChange={(e) => setMetaDraft({ ...metaDraft, namePrefixes: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-ink-muted">Optional Services</span>
                <input
                  type="text"
                  value={metaDraft.optionalServices}
                  onChange={(e) => setMetaDraft({ ...metaDraft, optionalServices: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingMeta(false)}
                className="px-3.5 py-2 text-xs text-ink-muted hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-accent hover:bg-accent-hover text-white rounded-lg"
              >
                Save Settings
              </button>
            </div>
          </form>
        )}

        <div className="pt-3 border-t border-line flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-canvas hover:bg-surface-hover border border-line rounded-lg text-ink whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-canvas hover:bg-surface-hover border border-line rounded-lg text-ink whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import JSON</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileImport}
            className="hidden"
          />

          <div className="ml-auto flex items-center gap-2">
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-ink-muted hover:text-signal-err whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Defaults</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    setConfirmReset(false);
                    await onResetDefaults();
                    setFeedback({ kind: 'ok', text: 'Reset to default commands.' });
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-signal-err text-white rounded-lg whitespace-nowrap"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2.5 py-1.5 text-xs text-ink-muted hover:text-ink whitespace-nowrap"
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>

        {feedback && (
          <p className={`text-xs ${feedback.kind === 'ok' ? 'text-signal-ok' : 'text-signal-err'}`}>
            {feedback.text}
          </p>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-surface border border-line rounded-lg overflow-x-auto max-w-full">
          {FILTER_TABS.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  active ? 'bg-accent text-white' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search commands…"
            className="w-full pl-9 pr-3 py-2 text-xs bg-surface border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent"
          />
        </div>
      </div>

      <section className="bg-surface border border-line rounded-xl overflow-hidden">
        {filteredCommands.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-muted">No matching commands.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-line text-ink-subtle">
                  <th className="py-3 pl-5 pr-3 font-medium">Command</th>
                  <th className="py-3 px-3 font-medium">UUID</th>
                  <th className="py-3 px-3 font-medium">Payload</th>
                  <th className="py-3 px-3 font-medium">Status</th>
                  <th className="py-3 pr-5 pl-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredCommands.map((cmd) => (
                  <tr key={cmd.id} className="hover:bg-surface-raised/60">
                    <td className="py-3 pl-5 pr-3">
                      <div className="font-medium text-ink">{cmd.name}</div>
                      <div className="text-ink-subtle capitalize">{cmd.category}</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-ink-muted whitespace-nowrap">
                      {formatShortUuid(cmd.characteristicUuid)}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-ink whitespace-nowrap">
                      {cmd.operation === 'read' ? 'READ' : cmd.payloadTemplate}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={
                          cmd.status === 'verified'
                            ? 'text-signal-ok'
                            : cmd.status === 'standard'
                              ? 'text-accent'
                              : 'text-ink-muted'
                        }
                      >
                        {cmd.status === 'verified'
                          ? 'Verified'
                          : cmd.status === 'standard'
                            ? 'Standard'
                            : 'Preset'}
                      </span>
                    </td>
                    <td className="py-3 pr-5 pl-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!isConnected}
                          onClick={() => onSendCommand(cmd)}
                          title={isConnected ? 'Send command' : 'Connect speaker first'}
                          className="p-1.5 text-ink-muted hover:text-accent disabled:opacity-35 rounded"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditCommand(cmd)}
                          title="Edit command"
                          className="p-1.5 text-ink-muted hover:text-ink rounded"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {confirmDeleteId === cmd.id ? (
                          <button
                            type="button"
                            onClick={async () => {
                              setConfirmDeleteId(null);
                              await onDeleteCommand(cmd.id);
                            }}
                            className="px-2 py-1 text-[11px] font-medium bg-signal-err text-white rounded"
                          >
                            Delete
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(cmd.id)}
                            title="Delete command"
                            className="p-1.5 text-ink-muted hover:text-signal-err rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
