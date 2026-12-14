/* 数织核心算法：提示生成、约束传播、唯一解校验、图片转关卡 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NonoCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // grid: 二维数组，1=填充，0=空白；返回每行的提示数组
  function cluesOfLine(line) {
    var clues = [], run = 0;
    for (var i = 0; i < line.length; i++) {
      if (line[i]) run++;
      else if (run) { clues.push(run); run = 0; }
    }
    if (run) clues.push(run);
    return clues;
  }

  function gridClues(grid) {
    var n = grid.length;
    var rows = grid.map(cluesOfLine);
    var cols = [];
    for (var c = 0; c < n; c++) {
      var col = [];
      for (var r = 0; r < n; r++) col.push(grid[r][c]);
      cols.push(cluesOfLine(col));
    }
    return { rows: rows, cols: cols, size: n };
  }

  function emptyClues(n) {
    var a = [];
    for (var i = 0; i < n; i++) a.push([]);
    return a;
  }

  // 枚举一行所有满足 clues 的模式，返回 BigInt bitmask 数组
  function lineMasks(n, clues) {
    var out = [];
    var k = clues.length;
    if (!k) return [0n];
    var minLen = clues.reduce(function (a, b) { return a + b; }, 0) + (k - 1);
    if (minLen > n) return out;

    function place(idx, pos, mask) {
      if (idx === k) {
        out.push(mask);
        return;
      }
      var remaining = clues.slice(idx + 1).reduce(function (a, b) { return a + b; }, 0) + (k - idx - 1);
      var maxStart = n - (clues[idx] + remaining);
      for (var s = pos; s <= maxStart; s++) {
        var block = ((1n << BigInt(clues[idx])) - 1n) << BigInt(n - s - clues[idx]);
        place(idx + 1, s + clues[idx] + 1, mask | block);
      }
    }
    place(0, 0, 0n);
    return out;
  }

  // 状态：cell 0=未知 1=空 2=填；line 模式用 BigInt 表示，位=1 表示填
  function masksForLine(n, clues, lineCells) {
    var all = lineMasks(n, clues);
    if (!all.length) return [];
    var valid = [];
    for (var i = 0; i < all.length; i++) {
      var m = all[i];
      var ok = true;
      for (var j = 0; j < n; j++) {
        var known = lineCells[j];
        if (!known) continue;
        var filled = ((m >> BigInt(n - 1 - j)) & 1n) === 1n;
        if ((known === 2 && !filled) || (known === 1 && filled)) { ok = false; break; }
      }
      if (ok) valid.push(m);
    }
    return valid;
  }

  // 对棋盘做一轮约束传播，返回是否有更新；state 会被就地修改
  function propagate(clues, state) {
    var n = state.length;
    var changed = false;

    function applyLine(cells, masks) {
      if (!masks.length) return false;
      var andBits = masks[0], orBits = masks[0];
      for (var i = 1; i < masks.length; i++) {
        andBits &= masks[i];
        orBits |= masks[i];
      }
      var localChanged = false;
      for (var j = 0; j < cells.length; j++) {
        if (cells[j]) continue;
        var bit = 1n << BigInt(cells.length - 1 - j);
        var mustFill = (andBits & bit) !== 0n;
        var mustEmpty = (orBits & bit) === 0n;
        if (mustFill) { cells[j] = 2; localChanged = true; }
        else if (mustEmpty) { cells[j] = 1; localChanged = true; }
      }
      return localChanged;
    }

    for (var r = 0; r < n; r++) {
      var rowCells = [];
      for (var c = 0; c < n; c++) rowCells.push(state[r][c]);
      var rowMasks = masksForLine(n, clues.rows[r], rowCells);
      if (applyLine(rowCells, rowMasks)) changed = true;
      for (var c2 = 0; c2 < n; c2++) state[r][c2] = rowCells[c2];
    }
    for (var c3 = 0; c3 < n; c3++) {
      var colCells = [];
      for (var r2 = 0; r2 < n; r2++) colCells.push(state[r2][c3]);
      var colMasks = masksForLine(n, clues.cols[c3], colCells);
      if (applyLine(colCells, colMasks)) changed = true;
      for (var r3 = 0; r3 < n; r3++) state[r3][c3] = colCells[r3];
    }
    return changed;
  }

  function propagateToFixpoint(clues, state, maxRounds) {
    maxRounds = maxRounds || 200;
    for (var i = 0; i < maxRounds; i++) {
      if (!propagate(clues, state)) return true;
    }
    return false;
  }

  function cloneState(state) {
    return state.map(function (row) { return row.slice(); });
  }

  function stateFromGrid(grid) {
    return grid.map(function (row) { return row.map(function (v) { return v ? 2 : 1; }); });
  }

  // 找出一个未确定格，用于回溯分支
  function firstUnknown(state) {
    for (var r = 0; r < state.length; r++)
      for (var c = 0; c < state.length; c++)
        if (!state[r][c]) return [r, c];
    return null;
  }

  // 校验唯一解：返回 { unique, solutions, exhausted }；exhausted=true 表示达到节点上限未能判定
  function checkUnique(clues, opts) {
    opts = opts || {};
    var maxNodes = opts.maxNodes || 300000;
    var nodes = 0;
    var solved = [];

    function dfs(state) {
      if (++nodes > maxNodes) return null;
      var st = cloneState(state);
      if (!propagateToFixpoint(clues, st)) return null;
      var cell = firstUnknown(st);
      if (!cell) {
        solved.push(st.map(function (row) { return row.map(function (v) { return v === 2 ? 1 : 0; }); }));
        return solved.length >= 2;
      }
      for (var v = 1; v <= 2; v++) {
        var next = cloneState(st);
        next[cell[0]][cell[1]] = v;
        var stop = dfs(next);
        if (stop) return true;
        if (solved.length >= 2) return true;
      }
      return false;
    }

    var init = [];
    for (var i = 0; i < clues.size; i++) {
      var row = [];
      for (var j = 0; j < clues.size; j++) row.push(0);
      init.push(row);
    }
    var stopped = dfs(init);
    if (nodes > maxNodes && solved.length < 2) return { unique: null, solutions: solved.length, exhausted: true };
    return { unique: solved.length === 1, solutions: solved.length, exhausted: !!stopped && solved.length < 2 };
  }

  // 逻辑可解性：只用传播，不回溯。返回是否全盘确定
  function isLogicSolvable(clues) {
    var state = [];
    for (var i = 0; i < clues.size; i++) {
      var row = [];
      for (var j = 0; j < clues.size; j++) row.push(0);
      state.push(row);
    }
    propagateToFixpoint(clues, state);
    return !firstUnknown(state);
  }

  // 下一步提示：优先用传播推出一个必填格，否则对照答案给一个正确格
  function nextHint(clues, answer, progress) {
    var state = progress.map(function (row) {
      return row.map(function (v) { return v === 'fill' ? 2 : v === 'empty' ? 1 : 0; });
    });
    propagateToFixpoint(clues, state);
    for (var r = 0; r < clues.size; r++) {
      for (var c = 0; c < clues.size; c++) {
        if (progress[r][c] === 'unknown' && state[r][c] === 2 && answer[r][c] === 1)
          return { row: r, col: c, value: 'fill', kind: 'logic' };
        if (progress[r][c] === 'unknown' && state[r][c] === 1 && answer[r][c] === 0)
          return { row: r, col: c, value: 'empty', kind: 'logic' };
      }
    }
    for (var r2 = 0; r2 < clues.size; r2++) {
      for (var c2 = 0; c2 < clues.size; c2++) {
        if (progress[r2][c2] === 'unknown')
          return { row: r2, col: c2, value: answer[r2][c2] ? 'fill' : 'empty', kind: 'answer' };
      }
    }
    return null;
  }

  // 图片 → 网格：imageData 来自 canvas.getImageData，支持裁剪区域和阈值
  function imageToGrid(imageData, n, threshold, rect) {
    rect = rect || { x: 0, y: 0, w: imageData.width, h: imageData.height };
    var canvas = document.createElement('canvas');
    canvas.width = n; canvas.height = n;
    var ctx = canvas.getContext('2d');
    var tmp = document.createElement('canvas');
    tmp.width = imageData.width; tmp.height = imageData.height;
    tmp.getContext('2d').putImageData(imageData, 0, 0);
    ctx.drawImage(tmp, rect.x, rect.y, rect.w, rect.h, 0, 0, n, n);
    var pixels = ctx.getImageData(0, 0, n, n).data;
    var grid = [];
    for (var r = 0; r < n; r++) {
      var row = [];
      for (var c = 0; c < n; c++) {
        var i = (r * n + c) * 4;
        var gray = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
        row.push(gray < threshold ? 1 : 0);
      }
      grid.push(row);
    }
    return grid;
  }

  return {
    cluesOfLine: cluesOfLine,
    gridClues: gridClues,
    emptyClues: emptyClues,
    lineMasks: lineMasks,
    propagate: propagate,
    propagateToFixpoint: propagateToFixpoint,
    stateFromGrid: stateFromGrid,
    cloneState: cloneState,
    checkUnique: checkUnique,
    isLogicSolvable: isLogicSolvable,
    nextHint: nextHint,
    imageToGrid: imageToGrid
  };
});
