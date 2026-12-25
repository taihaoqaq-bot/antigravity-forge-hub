// Lightweight bilingual helper for AG Forge's own UI panels (zh-CN / en).
// Antigravity v2.43+ provides native client localization, so this module never mutates or observes native client DOM.
(() => {
  const UI_ZH_TO_EN = new Map([
    ['API 参考费用', 'API equivalent'],
    ['Token', 'Tokens'],
    ['上下文圆环', 'Context ring'],
    ['上下文用量', 'Context usage'],
    ['上下文窗口', 'Context window'],
    ['任务进度', 'Task progress'],
    ['会话统计', 'Session statistics'],
    ['保存', 'Save'],
    ['保存图片', 'Save Image'],
    ['保存图片失败', 'Failed to save image'],
    ['关闭', 'Close'],
    ['切换账号', 'Switch account'],
    ['刷新凭证', 'Refresh credentials'],
    ['刷新数据', 'Refresh data'],
    ['刷新额度', 'Refresh quota'],
    ['取消', 'Cancel'],
    ['复制图片', 'Copy Image'],
    ['复制图片失败', 'Failed to copy image'],
    ['复制文件', 'Copy file'],
    ['复制路径', 'Copy path'],
    ['复制路径失败', 'Failed to copy path'],
    ['官方价格', 'Official prices'],
    ['实际记录上限', 'Observed limit'],
    ['峰值为单次请求的最高平均速度。', 'Peak speed is the fastest recorded request average.'],
    ['峰值速度', 'Peak request speed'],
    ['工具调用', 'Tool calls'],
    ['已保存图片', 'Image saved'],
    ['已复制', 'Copied'],
    ['已复制图片', 'Image copied'],
    ['已记录', 'Recorded'],
    ['平均速度', 'Average speed'],
    ['引用到输入框', 'Attach to chat'],
    ['引用到输入框失败', 'Failed to attach file'],
    ['思考 Token', 'Thinking tokens'],
    ['恢复默认设置', 'Restore defaults'],
    ['成功', 'Success'],
    ['打开所在文件夹', 'Show in folder'],
    ['搜索事件', 'Search events'],
    ['显示更多', 'See more'],
    ['未知模型', 'Unknown model'],
    ['模型', 'Models'],
    ['消息发送失败', 'Sending failed'],
    ['添加账号', 'Add account'],
    ['清除筛选', 'Clear filters'],
    ['移除', 'Remove'],
    ['紧凑排版', 'Compact layout'],
    ['缓存命中', 'Cache hit'],
    ['缓存读取', 'Cache read'],
    ['编辑消息', 'Edit message'],
    ['设置', 'Settings'],
    ['语言', 'Language'],
    ['请求次数', 'Request count'],
    ['费用', 'Cost'],
    ['输入', 'Input'],
    ['输出', 'Output'],
    ['连接中断', 'Connection interrupted'],
    ['错误', 'Error'],
    ['首 Token 延迟', 'First token latency']
  ]);

  const normalizeLang = lang => (lang === 'en' ? 'en' : 'zh-CN');

  function t(text, lang = 'zh-CN') {
    const key = String(text ?? '');
    if (normalizeLang(lang) === 'en') return UI_ZH_TO_EN.get(key) || key;
    return key;
  }

  function uiText(zh, en, lang = 'zh-CN') {
    return normalizeLang(lang) === 'en' ? (en ?? zh) : zh;
  }

  function localizer(initial = 'zh-CN') {
    let language = normalizeLang(initial);
    return {
      apply(next) { language = normalizeLang(next); },
      rescan() {},
      dispose() {},
      originalText(el) { return el?.textContent || ''; },
      get language() { return language; }
    };
  }

  globalThis.__agyI18n = { t, tAttr: (_el, text, lang) => t(text, lang), uiText, localizer };
  globalThis.__agyLocalization = localizer(globalThis.__agyInitialSettings?.language || 'zh-CN');
})();
