/* 本地存档：战绩、连胜、关卡进度、自定义关卡 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NonoStore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var KEY = 'nonogram_workbench_v1';

  function defaults() {
    return {
      stats: { played: 0, won: 0, streak: 0, bestStreak: 0 },
      progress: {},
      custom: [],
      settings: { size: 15, theme: 'classic', maxErrors: 5 }
    };
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return defaults();
      var data = JSON.parse(raw);
      var d = defaults();
      return {
        stats: Object.assign(d.stats, data.stats || {}),
        progress: data.progress || {},
        custom: data.custom || [],
        settings: Object.assign(d.settings, data.settings || {})
      };
    } catch (e) {
      return defaults();
    }
  }

  function save(data) {
    try { localStorage.setItem(KEY, JSON.stringify(data)); return true; }
    catch (e) { return false; }
  }

  function recordWin(data, levelId) {
    data.stats.played++;
    data.stats.won++;
    data.stats.streak++;
    if (data.stats.streak > data.stats.bestStreak) data.stats.bestStreak = data.stats.streak;
    data.progress[levelId] = true;
    save(data);
    return data;
  }

  function recordLoss(data) {
    data.stats.played++;
    data.stats.streak = 0;
    save(data);
    return data;
  }

  function addCustom(data, puzzle) {
    data.custom.push(puzzle);
    save(data);
    return data;
  }

  function removeCustom(data, index) {
    data.custom.splice(index, 1);
    save(data);
    return data;
  }

  return { KEY: KEY, defaults: defaults, load: load, save: save, recordWin: recordWin, recordLoss: recordLoss, addCustom: addCustom, removeCustom: removeCustom };
});
