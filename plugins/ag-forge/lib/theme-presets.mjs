/**
 * Curated eye-care reading & workbench theme presets for AG Forge.
 * Pure CSS variable overlays — zero GPU overhead, non-invasive, reversible via setting.
 */
export const UI_THEME_PRESETS = Object.freeze(['none', 'warm-paper', 'nord-dusk', 'everforest']);

export const THEME_PRESET_META = Object.freeze([
  {
    id: 'none',
    zh: '官方默认',
    en: 'Default',
    descZh: '保持 Antigravity 原生配色',
    descEn: 'Keep native Antigravity palette'
  },
  {
    id: 'warm-paper',
    zh: '暖纸护眼',
    en: 'Warm Paper',
    descZh: '低蓝光米暖纸感，适合日间长阅读',
    descEn: 'Soft warm paper tint for long daytime reading'
  },
  {
    id: 'nord-dusk',
    zh: '北欧暮蓝',
    en: 'Nord Dusk',
    descZh: '低刺眼冷灰蓝暗调，适合夜间编码',
    descEn: 'Calm polar-slate dark palette for night coding'
  },
  {
    id: 'everforest',
    zh: '森系柔绿',
    en: 'Everforest',
    descZh: '低饱和温暖苔绿暗调，层次柔和耐看',
    descEn: 'Low-saturation mossy forest palette for eye comfort'
  }
]);

export function buildThemePresetCss(presetId = 'none') {
  switch (presetId) {
    case 'warm-paper':
      return [
        ':root, body, [data-agy-management-page] {',
        '  --background: #f7f3e8;',
        '  --foreground: #2c2822;',
        '  --card: #f2ece0;',
        '  --popover: #faf6ec;',
        '  --muted: #ebe3d3;',
        '  --muted-foreground: #6e6456;',
        '  --border: rgba(94, 78, 56, 0.18);',
        '}',
        'body { background-color: #f7f3e8 !important; color: #2c2822 !important; }'
      ].join('\n');
    case 'nord-dusk':
      return [
        ':root, body, [data-agy-management-page] {',
        '  --background: #232834;',
        '  --foreground: #e5e9f0;',
        '  --card: #2b3140;',
        '  --popover: #2e3444;',
        '  --muted: #343c4e;',
        '  --muted-foreground: #a5b1c5;',
        '  --border: rgba(136, 192, 208, 0.18);',
        '}',
        'body { background-color: #232834 !important; color: #e5e9f0 !important; }'
      ].join('\n');
    case 'everforest':
      return [
        ':root, body, [data-agy-management-page] {',
        '  --background: #272e2b;',
        '  --foreground: #dfd7c2;',
        '  --card: #2f3834;',
        '  --popover: #323c37;',
        '  --muted: #39443f;',
        '  --muted-foreground: #9ea99a;',
        '  --border: rgba(167, 192, 128, 0.2);',
        '}',
        'body { background-color: #272e2b !important; color: #dfd7c2 !important; }'
      ].join('\n');
    default:
      return '';
  }
}
