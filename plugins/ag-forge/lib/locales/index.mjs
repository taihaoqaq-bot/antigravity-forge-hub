export const LANGUAGE_LABELS = Object.freeze({
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  en: 'English'
});

export const SUPPORTED_LANGUAGES = Object.freeze(Object.keys(LANGUAGE_LABELS));

export function matchLocale(raw) {
  const tag = String(raw || '').split(/[.@]/)[0].trim().replaceAll('_', '-').toLowerCase();
  if (/^zh(?:-|$)/.test(tag)) return /^zh-(?:hant|tw|hk|mo)(?:-|$)/.test(tag) ? 'zh-TW' : 'zh-CN';
  return 'en';
}

export function getLocalePack() {
  return null;
}
