import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from 'react';
import { Lightbulb, Power } from 'lucide-react';
import { hexToRgb } from '../ble/bytes';
import type { LightingEffect, RgbSettings } from '../types/protocol';

const COLOR_SWATCHES = [
  { label: 'Warm White', hex: '#F5E6C8' },
  { label: 'Ice Cyan', hex: '#06B6D4' },
  { label: 'Cobalt Blue', hex: '#3B82F6' },
  { label: 'Emerald', hex: '#22C55E' },
  { label: 'Amber', hex: '#F59E0B' },
  { label: 'Crimson', hex: '#EF4444' },
  { label: 'Violet', hex: '#A855F7' },
];

const EFFECT_OPTIONS: Array<{ id: LightingEffect; label: string; code: number }> = [
  { id: 'solid', label: 'Solid', code: 1 },
  { id: 'breathing', label: 'Breathing', code: 2 },
  { id: 'rainbow', label: 'Rainbow', code: 3 },
  { id: 'pulse', label: 'Beat Pulse', code: 4 },
];

interface RgbLightingPanelProps {
  settings: RgbSettings;
  onChangeSettings: Dispatch<SetStateAction<RgbSettings>>;
  isConnected: boolean;
  hasPowerOn: boolean;
  hasPowerOff: boolean;
  hasRgb: boolean;
  hasBrightness: boolean;
  hasEffect: boolean;
  hasCycle: boolean;
  onTogglePower: (enabled: boolean) => Promise<void>;
  onApplyColor: (hex: string, r: number, g: number, b: number) => Promise<void>;
  onApplyBrightness: (brightness: number) => Promise<void>;
  onApplyEffect: (effect: LightingEffect, code: number) => Promise<void>;
  onCycleMode: () => Promise<void>;
}

export function RgbLightingPanel({
  settings,
  onChangeSettings: setSettings,
  isConnected,
  hasPowerOn,
  hasPowerOff,
  hasRgb,
  hasBrightness,
  hasEffect,
  hasCycle,
  onTogglePower,
  onApplyColor,
  onApplyBrightness,
  onApplyEffect,
  onCycleMode,
}: RgbLightingPanelProps) {
  const [hexDraft, setHexDraft] = useState(settings.hex);
  const colorTimerRef = useRef<number | null>(null);
  const brightnessTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setHexDraft(settings.hex);
  }, [settings.hex]);

  useEffect(() => {
    return () => {
      if (colorTimerRef.current) window.clearTimeout(colorTimerRef.current);
      if (brightnessTimerRef.current) window.clearTimeout(brightnessTimerRef.current);
    };
  }, []);

  const rgb = useMemo(() => hexToRgb(settings.hex), [settings.hex]);

  const scheduleColorSend = (nextHex: string) => {
    if (!isConnected || !hasRgb) return;
    if (colorTimerRef.current) window.clearTimeout(colorTimerRef.current);
    colorTimerRef.current = window.setTimeout(() => {
      const c = hexToRgb(nextHex);
      void onApplyColor(nextHex, c.r, c.g, c.b);
    }, 90);
  };

  const scheduleBrightnessSend = (nextVal: number) => {
    if (!isConnected || !hasBrightness) return;
    if (brightnessTimerRef.current) window.clearTimeout(brightnessTimerRef.current);
    brightnessTimerRef.current = window.setTimeout(() => {
      void onApplyBrightness(nextVal);
    }, 75);
  };

  const selectColor = (hex: string, immediate = false) => {
    const normalized = hex.toUpperCase();
    setHexDraft(normalized);
    setSettings((prev) => ({
      ...prev,
      hex: normalized,
      enabled: true,
      effect: prev.effect === 'off' ? 'solid' : prev.effect,
    }));
    if (immediate) {
      if (colorTimerRef.current) {
        window.clearTimeout(colorTimerRef.current);
        colorTimerRef.current = null;
      }
      if (isConnected && hasRgb) {
        const c = hexToRgb(normalized);
        void onApplyColor(normalized, c.r, c.g, c.b);
      }
    } else {
      scheduleColorSend(normalized);
    }
  };

  const handleHexDraftChange = (val: string) => {
    const cleaned = val.startsWith('#') ? val : `#${val}`;
    setHexDraft(cleaned.slice(0, 7).toUpperCase());
    if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
      selectColor(cleaned, true);
    }
  };

  const handleTogglePower = async () => {
    const nextEnabled = !settings.enabled;
    setSettings((prev) => ({
      ...prev,
      enabled: nextEnabled,
      effect: nextEnabled && prev.effect === 'off' ? 'solid' : prev.effect,
    }));
    if (isConnected && (nextEnabled ? hasPowerOn : hasPowerOff)) {
      await onTogglePower(nextEnabled);
    }
  };

  const handleSelectEffect = async (effect: LightingEffect, code: number) => {
    setSettings((prev) => ({ ...prev, enabled: true, effect }));
    if (isConnected && hasEffect) {
      await onApplyEffect(effect, code);
    }
  };

  const previewClass = !settings.enabled
    ? ''
    : settings.effect === 'breathing'
      ? 'rgb-effect-breathing'
      : settings.effect === 'rainbow'
        ? 'rgb-effect-rainbow'
        : settings.effect === 'pulse'
          ? 'rgb-effect-pulse'
          : '';

  const previewOpacity = settings.enabled ? Math.max(0.12, settings.brightness / 100) : 0;

  return (
    <section className="bg-surface border border-line rounded-xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-ink">RGB Lighting</h2>
          <p className="text-xs text-ink-muted font-mono tabular-nums">
            {settings.enabled
              ? `${settings.hex} · R ${rgb.r} G ${rgb.g} B ${rgb.b} · ${settings.brightness}%`
              : 'Lighting Off'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasCycle && (
            <button
              type="button"
              disabled={!isConnected}
              onClick={onCycleMode}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-surface-raised hover:bg-surface-hover border border-line rounded-lg text-ink disabled:opacity-40 whitespace-nowrap"
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span>Cycle Preset</span>
            </button>
          )}
          <button
            type="button"
            disabled={!isConnected && !(hasPowerOn || hasPowerOff)}
            onClick={handleTogglePower}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border rounded-lg whitespace-nowrap ${
              settings.enabled
                ? 'bg-accent border-accent text-white hover:bg-accent-hover'
                : 'bg-surface-raised border-line text-ink-muted hover:text-ink hover:bg-surface-hover'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>{settings.enabled ? 'On' : 'Off'}</span>
          </button>
        </div>
      </div>

      {/* Subtle speaker lightbar preview */}
      <div className="h-3 rounded-full bg-canvas border border-line overflow-hidden relative">
        <div
          className={`h-full w-full rounded-full transition-opacity duration-200 ${previewClass}`}
          style={{
            backgroundColor: settings.hex,
            opacity: previewOpacity,
            boxShadow:
              settings.enabled && settings.brightness > 0
                ? `0 0 18px ${settings.hex}`
                : 'none',
          }}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Color Picker + Swatches */}
        <div className="lg:col-span-6 space-y-3">
          <div className="text-xs font-medium text-ink-muted">Custom Color</div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="color"
              value={settings.hex}
              onChange={(e) => selectColor(e.target.value, false)}
              aria-label="Pick custom RGB color"
              className="rgb-swatch-input w-11 h-10 rounded-lg shrink-0"
            />
            <input
              type="text"
              value={hexDraft}
              onChange={(e) => handleHexDraftChange(e.target.value)}
              maxLength={7}
              aria-label="Hex color code"
              className="w-28 px-3 py-2 text-sm font-mono bg-canvas border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
            />
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_SWATCHES.map((swatch) => {
                const selected = settings.hex.toUpperCase() === swatch.hex.toUpperCase() && settings.enabled;
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    title={swatch.label}
                    aria-label={swatch.label}
                    onClick={() => selectColor(swatch.hex, true)}
                    className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 ${
                      selected ? 'border-white scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                );
              })}
            </div>
          </div>
        </div>

        {/* Brightness + Effect */}
        <div className="lg:col-span-6 space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-ink-muted">Brightness</span>
              <span className="font-mono tabular-nums text-ink">{settings.brightness}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.brightness}
              onChange={(e) => {
                const val = Number(e.target.value);
                setSettings((prev) => ({
                  ...prev,
                  brightness: val,
                  enabled: val > 0,
                }));
                scheduleBrightnessSend(val);
              }}
              aria-label="RGB brightness"
              className="studio-slider"
            />
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-ink-muted">Lighting Effect</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {EFFECT_OPTIONS.map((opt) => {
                const active = settings.enabled && settings.effect === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectEffect(opt.id, opt.code)}
                    className={`px-3 py-2 text-xs font-medium rounded-lg border whitespace-nowrap ${
                      active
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
        </div>
      </div>
    </section>
  );
}
