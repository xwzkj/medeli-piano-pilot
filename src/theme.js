import { CorePalette, Hct, argbFromHex, hexFromArgb } from '@material/material-color-utilities';
import { computed, onScopeDispose, readonly, shallowRef, watch } from 'vue';
import markSvg from '../public/mark.svg?raw';

export const DEFAULT_THEME_COLOR = '#315e48';
// The top bar and the phone navigation bar share this surface in style.css.
const CHROME_SURFACE = '#f1f4ed';
export const THEME_STORAGE_KEY = 'piano-pilot:theme';
export const themeKey = Symbol('appearance');
const HEX_COLOR = /^#[\da-f]{6}$/i;
// Android's system color resources run from 0 (white) to 1000 (black).
const SYSTEM_TONES = [100, 99, 95, 90, 80, 70, 60, 50, 40, 30, 20, 10, 0];
const PALETTES = ['a1', 'a2', 'n1', 'n2'];
const rgbChannels = hex => [1, 3, 5].map(start => Number.parseInt(hex.slice(start, start + 2), 16));

function normalizeColor(value) {
  return typeof value === 'string' && HEX_COLOR.test(value) ? value.toLowerCase() : null;
}

export function loadThemePreference(host) {
  try {
    const saved = JSON.parse(host.localStorage.getItem(THEME_STORAGE_KEY));
    return { color: normalizeColor(saved?.color), followSystem: saved?.followSystem !== false };
  } catch {
    return { color: null, followSystem: true };
  }
}

export function readAndroidPalette(host) {
  try {
    const palette = JSON.parse(host.PianoPilotAndroid?.getSystemPalette?.() ?? 'null');
    if (PALETTES.every(key => Array.isArray(palette?.[key]) &&
      palette[key].length === SYSTEM_TONES.length && palette[key].every(normalizeColor))) return palette;
  } catch { /* Older Android builds and browsers use the manual theme. */ }
  return null;
}

function systemTone(colors, tone) {
  const lower = SYSTEM_TONES.findIndex(value => value <= tone);
  if (SYSTEM_TONES[lower] === tone) return colors[lower];
  const upper = lower - 1;
  const ratio = (tone - SYSTEM_TONES[lower]) / (SYSTEM_TONES[upper] - SYSTEM_TONES[lower]);
  const base = rgbChannels(colors[lower]);
  return '#' + rgbChannels(colors[upper]).map((channel, index) =>
    Math.round(base[index] + (channel - base[index]) * ratio).toString(16).padStart(2, '0')
  ).join('');
}

export function themeColors(preference, systemPalette) {
  const follow = preference.followSystem && systemPalette;
  if (!follow && (!preference.color || preference.color === DEFAULT_THEME_COLOR)) return null;
  const manual = follow ? null : CorePalette.of(argbFromHex(preference.color));
  function tone(key, lightness, maxChroma) {
    const color = follow ? systemTone(systemPalette[key], lightness) : hexFromArgb(manual[key].tone(lightness));
    const hct = Hct.fromInt(argbFromHex(color));
    if (hct.chroma <= maxChroma) return color;
    return hexFromArgb(Hct.from(hct.hue, maxChroma, hct.tone).toInt());
  }

  // Cap chroma for the shared roles. Controls can carry more color than large surfaces.
  const secondaryContainer = tone('a2', 90, 14);
  const onSecondaryContainer = tone('a2', 20, 16);
  const roles = {
    'page-surface': tone('n1', 98, 6),
    'surface-container-lowest': tone('n1', 99, 6),
    'surface-container-low': tone('n1', 95, 6),
    'surface-container-high': tone('n2', 90, 10),
    'sidebar-surface': tone('n1', 96, 6),
    'line': tone('n2', 87, 10),
    'ink': tone('n1', 15, 8),
    'on-surface-variant': tone('n2', 30, 12),
    'muted': tone('n2', 40, 12),
    'outline': tone('n2', 50, 12),
    'green': tone('a1', 40, 28),
    'primary-hover': tone('a1', 30, 24),
    'on-dark': tone('n1', 98, 6),
    'primary-container': tone('a1', 90, 16),
    'card-container': tone('a1', 92, 15),
    'on-primary-container': tone('a1', 20, 22),
    'secondary-container': secondaryContainer,
    'on-secondary-container': onSecondaryContainer,
    'nav-selected': secondaryContainer,
    'on-nav-selected': onSecondaryContainer,
    'hero-surface': tone('a1', 24, 16),
    'hero-deep': tone('a1', 17, 14),
    'hero-tint': tone('a2', 85, 14),
    'hero-accent': tone('a1', 90, 22),
    'on-hero-accent': tone('a1', 20, 22),
  };
  const mdui = {
    'primary': roles.green,
    'on-primary': roles['on-dark'],
    'secondary-container': roles['nav-selected'],
    'on-secondary-container': roles['on-nav-selected'],
    'on-surface': roles.ink,
    'on-surface-variant': roles['on-surface-variant'],
  };
  return {
    ...Object.fromEntries(Object.entries(roles).map(([key, color]) => [`--palette-${key}`, color])),
    ...Object.fromEntries(Object.entries(mdui).map(([key, color]) => [`--palette-mdui-${key}`, rgbChannels(color).join(', ')])),
    '--palette-hero-rgb': rgbChannels(roles['hero-surface']).join(', '),
    '--palette-deep-rgb': rgbChannels(roles['hero-deep']).join(', '),
    '--hero-button': rgbChannels(roles['hero-accent']).join(', '),
    '--on-hero-button': rgbChannels(roles['on-hero-accent']).join(', '),
  };
}

export function createTheme(host = window) {
  const preference = shallowRef(loadThemePreference(host));
  const systemPalette = shallowRef(readAndroidPalette(host));
  const available = computed(() => !!systemPalette.value);
  const activeSystem = computed(() => preference.value.followSystem && available.value);
  const root = host.document.documentElement;
  const meta = host.document.querySelector('meta[name="theme-color"]');
  const favicon = host.document.querySelector('link[rel="icon"]');
  const defaultSurface = meta?.content || '#f7f8f4';
  const defaultIcon = favicon?.getAttribute('href') || './mark.svg';

  function refreshSystem() {
    const next = readAndroidPalette(host);
    if (JSON.stringify(systemPalette.value) !== JSON.stringify(next)) systemPalette.value = next;
  }

  host.addEventListener('pianopilot:foreground', refreshSystem);
  onScopeDispose(() => host.removeEventListener('pianopilot:foreground', refreshSystem));

  const colors = computed(() => themeColors(preference.value, systemPalette.value));
  const brand = computed(() => {
    const palette = colors.value;
    if (!palette) return defaultIcon;
    const svg = markSvg
      .replaceAll('#264e3e', palette['--palette-primary-hover'])
      .replaceAll('#dfedb5', palette['--palette-primary-container']);
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  });
  watch(brand, icon => favicon?.setAttribute('href', icon), { immediate: true, flush: 'sync' });
  watch(colors, (next, previous) => {
    for (const key of Object.keys(previous ?? {})) {
      if (!(key in (next ?? {}))) root.style.removeProperty(key);
    }
    for (const [key, value] of Object.entries(next ?? {})) root.style.setProperty(key, value);
    const background = next?.['--palette-page-surface'] ?? defaultSurface;
    const chrome = next?.['--palette-sidebar-surface'] ?? CHROME_SURFACE;
    if (meta) meta.content = background;
    try { host.PianoPilotAndroid?.setThemeSurface?.(background, chrome); } catch { /* The WebView is still themed. */ }
  }, { immediate: true, flush: 'sync' });

  function save(next) {
    preference.value = next;
    try { host.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(next)); } catch { /* Apply for this session. */ }
  }

  return {
    preference: readonly(preference), available, activeSystem, brand,
    setColor(value) {
      const color = normalizeColor(value);
      if (color) save({ ...preference.value, color });
    },
    resetColor() { save({ ...preference.value, color: null }); },
    toggleSystem() {
      if (!preference.value.followSystem) {
        refreshSystem();
        if (!available.value) return;
      }
      save({ ...preference.value, followSystem: !preference.value.followSystem });
    },
  };
}
