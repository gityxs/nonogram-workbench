/* 数织工作台 —— 界面与交互 */
(function () {
  'use strict';

  var Core = window.NonoCore;
  var Store = window.NonoStore;
  var puzzles = window.NONO_PUZZLES || [];

  var data = Store.load();
  var state = {
    mode: 'levels',        // levels | free | import
    game: null,
    timer: null,
    elapsed: 0,
    filterSize: 0,
    freeSize: 15,
    importSize: 15,
    imageReady: false,
    crop: null,
    dragCell: null,
    dragValue: null
  };

  var $ = function (id) { return document.getElementById(id); };

  function gridFromString(str) {
    return str.split('\n').map(function (line) {
      return line.split('').map(function (ch) { return ch === '#' ? 1 : 0; });
    });
  }
  function stringFromGrid(grid) {
    return grid.map(function (row) { return row.map(function (v) { return v ? '#' : '.'; }).join(''); }).join('\n');
  }

  function showView(view) {
    ['levels', 'free', 'import', 'game'].forEach(function (v) {
      $('view-' + v).hidden = (v !== view);
    });
    document.querySelectorAll('.nav-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.view === view);
    });
    if (view !== 'game' && state.timer) { clearInterval(state.timer); state.timer = null; }
  }

  function renderStats() {
    $('statStreak').textContent = data.stats.streak;
    $('statBest').textContent = data.stats.bestStreak;
    $('statRate').textContent = data.stats.played
      ? Math.round(data.stats.won / data.stats.played * 100) + '%' : '—';
    $('statWon').textContent = data.stats.won;
  }

  function thumbCanvas(grid) {
    var n = grid.length;
    var c = document.createElement('canvas');
    c.width = n; c.height = n;
    var ctx = c.getContext('2d');
    for (var r = 0; r < n; r++) for (var col = 0; col < n; col++) {
      ctx.fillStyle = grid[r][col] ? '#6b9b72' : '#fffdf6';
      ctx.fillRect(col, r, 1, 1);
    }
    c.className = 'lc-thumb';
    return c;
  }

  function renderLevels() {
    var grid = $('levelGrid');
    grid.innerHTML = '';
    puzzles.forEach(function (p, idx) {
      if (state.filterSize && p.size !== state.filterSize) return;
      var id = 'L' + idx;
      var done = !!data.progress[id];
      var g = gridFromString(p.grid);
      var card = document.createElement('button');
      card.className = 'level-card' + (done ? ' done' : '');
      card.innerHTML = '<span class="lc-badge">' + (done ? '✓' : '') + '</span>' +
        '<div class="lc-title">第 ' + (idx + 1) + ' 关</div>' +
        '<div class="lc-meta">' + p.size + ' × ' + p.size + (done ? ' · 已通关' : '') + '</div>';
      var th = thumbCanvas(g);
      if (!done) th.classList.add('locked');
      card.appendChild(th);
      card.onclick = function () { startGame({ id: id, title: '第 ' + (idx + 1) + ' 关', grid: g, size: p.size }); };
      grid.appendChild(card);
    });

    var customHead = $('customHead');
    var customGrid = $('customGrid');
    customGrid.innerHTML = '';
    customHead.style.display = data.custom.length ? '' : 'none';
    data.custom.forEach(function (p, idx) {
      if (state.filterSize && p.size !== state.filterSize) return;
      var id = 'C' + idx;
      var done = !!data.progress[id];
      var g = gridFromString(p.grid);
      var card = document.createElement('button');
      card.className = 'level-card' + (done ? ' done' : '');
      card.innerHTML = '<span class="lc-badge">' + (done ? '✓' : '') + '</span>' +
        '<div class="lc-title">' + (p.title || '图片关卡 ' + (idx + 1)) + '</div>' +
        '<div class="lc-meta">' + p.size + ' × ' + p.size + (done ? ' · 已通关' : '') + '</div>' +
        '<div style="margin-top:8px"><button class="btn ghost" style="padding:2px 8px;font-size:11px">删除</button></div>';
      var th = thumbCanvas(g);
      if (!done) th.classList.add('locked');
      card.appendChild(th);
      card.onclick = function (e) {
        if (e.target.tagName === 'BUTTON') {
          e.stopPropagation();
          confirmModal('删除这个图片关卡？', '删除后无法恢复，已通关记录会保留。', function () {
            Store.removeCustom(data, idx); renderLevels();
          });
          return;
        }
        startGame({ id: id, title: p.title || '图片关卡 ' + (idx + 1), grid: g, size: p.size });
      };
      customGrid.appendChild(card);
    });
  }

  // ---------- 游戏 ----------
  // 容错上限：下限 3，上限 = 答案空白格数的一半（向上取整）
  function errorCap(grid) {
    var empty = 0;
    grid.forEach(function (row) {
      row.forEach(function (v) { if (!v) empty++; });
    });
    return Math.max(3, Math.ceil(empty / 2));
  }

  function startGame(level) {
    var n = level.size;
    var cap = errorCap(level.grid);
    var preferred = parseInt(data.settings.maxErrors, 10);
    if (!preferred || preferred < 3) preferred = 5;
    var limit = Math.max(3, Math.min(cap, preferred));
    state.game = {
      id: level.id,
      title: level.title,
      size: n,
      answer: level.grid,
      clues: Core.gridClues(level.grid),
      progress: [],
      history: [],
      future: [],
      tools: { hint: 3, line: 2, check: 2 },
      errorLimit: limit,
      errorCap: cap,
      errors: 0,
      errorMarked: {},
      finished: false
    };
    var em = $('maxErrors');
    em.min = 3; em.max = cap; em.value = limit;
    $('errorHint').textContent = '填错一格扣一次，用尽即判负（本关最多 ' + cap + ' 次）';
    updateErrorUI();
    for (var r = 0; r < n; r++) {
      var row = [];
      for (var c = 0; c < n; c++) row.push('unknown');
      state.game.progress.push(row);
    }
    state.elapsed = 0;
    $('gameTitle').textContent = level.title;
    $('gameMeta').textContent = n + ' × ' + n + ' · ' + (level.fromImport ? '图片关卡' : '数织关卡');
    buildBoard();
    updateBoard();
    updateTools();
    showView('game');
    state.timer = setInterval(function () {
      state.elapsed++;
      var m = String(Math.floor(state.elapsed / 60)).padStart(2, '0');
      var s = String(state.elapsed % 60).padStart(2, '0');
      $('gameTimer').textContent = m + ':' + s;
    }, 1000);
  }

  function buildBoard() {
    var g = state.game, n = g.size;
    var cell = n <= 10 ? 46 : n <= 15 ? 34 : 26;
    var hintFont = n <= 10 ? 13 : n <= 15 ? 11 : 10;
    var maxHint = 0;
    g.clues.rows.concat(g.clues.cols).forEach(function (cl) { maxHint = Math.max(maxHint, cl.length); });
    var hintPx = Math.max(2, maxHint) * (hintFont + 3) + 8;

    var boardEl = $('boardContainer');
    boardEl.style.setProperty('--cell', cell + 'px');
    boardEl.style.setProperty('--board-w', n * cell + 'px');
    boardEl.style.setProperty('--hint-w', hintPx + 'px');
    boardEl.style.setProperty('--hint-h', hintPx + 'px');
    boardEl.style.setProperty('--n', n);
    boardEl.style.setProperty('--hint-font', hintFont + 'px');

    var colEl = $('colHints'); colEl.innerHTML = '';
    for (var c = 0; c < n; c++) {
      var d = document.createElement('div'); d.className = 'col-hint' + (g.clues.cols[c].length ? '' : ' no-clue');
      d.style.width = cell + 'px';
      d.innerHTML = g.clues.cols[c].map(function (v) { return '<span>' + v + '</span>'; }).join('');
      colEl.appendChild(d);
    }
    var rowEl = $('rowHints'); rowEl.innerHTML = '';
    for (var r = 0; r < n; r++) {
      var d2 = document.createElement('div'); d2.className = 'row-hint' + (g.clues.rows[r].length ? '' : ' no-clue');
      d2.style.height = cell + 'px';
      d2.innerHTML = g.clues.rows[r].map(function (v) { return '<span>' + v + '</span>'; }).join('');
      rowEl.appendChild(d2);
    }
    var board = $('board'); board.innerHTML = '';
    for (var rr = 0; rr < n; rr++) for (var cc = 0; cc < n; cc++) {
      var cellEl = document.createElement('div');
      cellEl.className = 'cell' +
        (cc > 0 && cc % 5 === 0 ? ' block-left' : '') +
        (rr > 0 && rr % 5 === 0 ? ' block-top' : '');
      cellEl.dataset.r = rr; cellEl.dataset.c = cc;
      board.appendChild(cellEl);
    }
  }

  // 某一行/列的填格是否已与答案完全一致（该填的都填了、不该填的没填）
  // 空提示行/列（答案全空）：整条都打 X 才算完成，完成后提示区标 0
  function lineSolved(g, index, isRow) {
    var n = g.size;
    var clues = isRow ? g.clues.rows[index] : g.clues.cols[index];
    var noClue = !clues || !clues.length;
    for (var k = 0; k < n; k++) {
      var r = isRow ? index : k, c = isRow ? k : index;
      var v = g.progress[r][c];
      if ((v === 'fill') !== !!g.answer[r][c]) return false;
      if (noClue && v !== 'empty') return false;   // 空提示必须整条确认为空
    }
    return true;
  }

  // 按答案把一条线的连续填充段还原出来，顺序与提示数字一一对应
  function answerRuns(g, index, isRow) {
    var n = g.size, runs = [], start = -1;
    for (var k = 0; k <= n; k++) {
      var filled = k < n && (isRow ? !!g.answer[index][k] : !!g.answer[k][index]);
      if (filled) { if (start < 0) start = k; }
      else if (start >= 0) { runs.push({ start: start, end: k - 1 }); start = -1; }
    }
    return runs;
  }

  // 单段提示状态：done=整段填对，part=已填了一部分，error=段内有格被打叉
  function segmentStatus(g, index, isRow, run) {
    var hasFill = false, allFill = true, hasError = false;
    for (var k = run.start; k <= run.end; k++) {
      var r = isRow ? index : k, c = isRow ? k : index;
      var v = g.progress[r][c];
      if (v === 'fill') hasFill = true;
      else { allFill = false; if (v === 'empty') hasError = true; }
    }
    return hasError ? 'seg-error' : allFill ? 'seg-done' : hasFill ? 'seg-part' : '';
  }

  // 每个提示数字单独变色：整段填对绿底白字，填了一部分浅绿，段内打叉标橙红
  function updateClueSegments(g) {
    var n = g.size;
    var rowHints = $('rowHints').children, colHints = $('colHints').children;
    for (var r = 0; r < n; r++) {
      var spans = rowHints[r].querySelectorAll('span');
      var runs = answerRuns(g, r, true);
      for (var i = 0; i < spans.length && i < runs.length; i++) {
        spans[i].className = segmentStatus(g, r, true, runs[i]);
      }
    }
    for (var c = 0; c < n; c++) {
      var spans2 = colHints[c].querySelectorAll('span');
      var runs2 = answerRuns(g, c, false);
      for (var j = 0; j < spans2.length && j < runs2.length; j++) {
        spans2[j].className = segmentStatus(g, c, false, runs2[j]);
      }
    }
  }

  function updateBoard(hintCell) {
    var g = state.game;
    var cells = $('board').children;
    var filledCount = 0, correctCount = 0;
    var rowErr = [], colErr = [], rowDone = [], colDone = [];
    for (var q = 0; q < g.size; q++) {
      rowErr[q] = false; colErr[q] = false;
      rowDone[q] = lineSolved(g, q, true);
      colDone[q] = lineSolved(g, q, false);
    }
    for (var i = 0; i < cells.length; i++) {
      var r = Math.floor(i / g.size), c = i % g.size;
      var v = g.progress[r][c];
      var el = cells[i];
      var cls = 'cell' +
        (c > 0 && c % 5 === 0 ? ' block-left' : '') +
        (r > 0 && r % 5 === 0 ? ' block-top' : '');
      if (v === 'fill') {
        if (g.answer[r][c]) {
          cls += ' filled';
          correctCount++;
        } else {
          cls += ' wrong-fill';
          rowErr[r] = true; colErr[c] = true;
        }
        filledCount++;
      } else if (v === 'empty') {
        cls += ' crossed';
      } else if (rowDone[r] || colDone[c]) {
        cls += ' auto-cross';
      }
      el.className = cls;
      if (hintCell && hintCell.row === r && hintCell.col === c) el.classList.add('hinted');
    }

    // 行/列提示：整条填对后反白高亮
    var rowHints = $('rowHints').children, colHints = $('colHints').children;
    for (var rr = 0; rr < g.size; rr++) {
      rowHints[rr].classList.toggle('done', rowDone[rr]);
      rowHints[rr].classList.toggle('has-error', rowErr[rr]);
    }
    for (var cc = 0; cc < g.size; cc++) {
      colHints[cc].classList.toggle('done', colDone[cc]);
      colHints[cc].classList.toggle('has-error', colErr[cc]);
    }
    updateClueSegments(g);

    var total = g.answer.reduce(function (a, row) { return a + row.reduce(function (x, y) { return x + y; }, 0); }, 0);
    $('progressFill').style.width = (total ? correctCount / total * 100 : 0) + '%';
    $('progressText').textContent = correctCount + ' / ' + total + ' 格正确';
    updateErrorUI();
  }

  // 历史项统一存「一组格子」，自动补全整条时并入同一步，保证一次撤销退回整条
  function pushHistory(r, c) {
    var g = state.game;
    var item = { cells: [{ r: r, c: c, old: g.progress[r][c] }] };
    g.history.push(item);
    g.future = [];
    return item;
  }

  function appendHistory(item, r, c) {
    item.cells.push({ r: r, c: c, old: state.game.progress[r][c] });
  }

  // 在空提示行/列填 X：该条答案必为全空，把整条所有格子真实确认为 X
  function autoFillEmptyLine(r, c, item) {
    var g = state.game, changed = false;
    if (g.clues.rows[r] && g.clues.rows[r].length === 0) {
      for (var k = 0; k < g.size; k++) {
        if (g.progress[r][k] !== 'empty') {
          appendHistory(item, r, k); g.progress[r][k] = 'empty'; changed = true;
        }
      }
    }
    if (g.clues.cols[c] && g.clues.cols[c].length === 0) {
      for (var k2 = 0; k2 < g.size; k2++) {
        if (g.progress[k2][c] !== 'empty') {
          appendHistory(item, k2, c); g.progress[k2][c] = 'empty'; changed = true;
        }
      }
    }
    return changed;
  }

  function setCell(r, c, value) {
    var g = state.game;
    if (g.finished || g.progress[r][c] === value) return;
    pushHistory(r, c);
    g.progress[r][c] = value;
    chargeError(r, c, value);
    updateBoard();
    checkWin();
    checkLose();
  }

  // 只有把一个格子新填成「错误填充」才扣一次；同一格只扣一次
  function chargeError(r, c, value) {
    var g = state.game;
    if (value !== 'fill' || g.answer[r][c]) return;
    var key = r + ',' + c;
    if (g.errorMarked[key]) return;
    g.errorMarked[key] = true;
    g.errors++;
  }

  function updateErrorUI() {
    var g = state.game;
    if (!g) return;
    $('errorUsed').textContent = '已错 ' + g.errors;
    $('errorFill').style.width = Math.min(100, g.errors / g.errorLimit * 100) + '%';
    $('errorFill').style.background = g.errors >= g.errorLimit ? '#8e3d32' : 'var(--danger)';
  }

  function checkLose() {
    var g = state.game;
    if (g.finished || g.errors < g.errorLimit) return;
    g.finished = true;
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    Store.recordLoss(data);
    renderStats();
    g.progress = g.answer.map(function (row) { return row.map(function (v) { return v ? 'fill' : 'empty'; }); });
    updateBoard();
    modal('容错用尽', '<p>本关填错 ' + g.errors + ' 次，达到上限，判定失败。连胜已清零。</p>', [
      { text: '下一题', primary: true, onClick: function () { closeModal(); nextLevel(); } },
      { text: '返回', onClick: function () { closeModal(); backToList(); } }
    ]);
  }

  function checkWin() {
    var g = state.game;
    if (g.finished) return;
    for (var r = 0; r < g.size; r++) for (var c = 0; c < g.size; c++)
      if ((g.progress[r][c] === 'fill') !== !!g.answer[r][c]) return;
    g.finished = true;
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    var isCustom = g.id.charAt(0) === 'C';
    Store.recordWin(data, g.id);
    renderStats();
    var thumb = thumbCanvas(g.answer);
    thumb.className = 'level-thumb';
    modal('通关！', '<p>用时 ' + $('gameTimer').textContent + '，当前连胜 <b>' + data.stats.streak +
      '</b>，最高连胜 ' + data.stats.bestStreak + '。</p>', [
      { text: '下一题', primary: true, onClick: function () { closeModal(); nextLevel(); } },
      { text: '返回', onClick: function () { closeModal(); backToList(); } }
    ], thumb);
  }

  function nextLevel() {
    var g = state.game;
    if (!g) return backToList();
    if (g.id.charAt(0) === 'L') {
      var idx = parseInt(g.id.slice(1), 10);
      var next = puzzles[idx + 1];
      if (next) startGame({ id: 'L' + (idx + 1), title: '第 ' + (idx + 2) + ' 关', grid: gridFromString(next.grid), size: next.size });
      else backToList();
    } else if (g.id.charAt(0) === 'C') {
      var ci = parseInt(g.id.slice(1)), cp = data.custom[ci + 1];
      if (cp) startGame({ id: 'C' + (ci + 1), title: cp.title || '图片关卡 ' + (ci + 2), grid: gridFromString(cp.grid), size: cp.size, fromImport: true });
      else backToList();
    } else {
      generateFree(state.freeSize);
    }
  }

  function backToList() {
    if (state.mode === 'free') showView('free');
    else if (state.mode === 'import') showView('import');
    else { renderLevels(); showView('levels'); }
  }

  function updateTools() {
    var g = state.game;
    $('countHint').textContent = g.tools.hint;
    $('countLine').textContent = g.tools.line;
    $('countCheck').textContent = g.tools.check;
    ['toolHint', 'toolLine', 'toolCheck'].forEach(function (id) {
      var key = id.replace('tool', '').toLowerCase();
      $(id).disabled = g.tools[key] <= 0 || g.finished;
    });
  }

  function useHint() {
    var g = state.game;
    if (g.finished || g.tools.hint <= 0) return;
    var hint = Core.nextHint(g.clues, g.answer, g.progress);
    if (!hint) return;
    g.tools.hint--;
    setCell(hint.row, hint.col, hint.value);
    updateTools();
    var cells = $('board').children;
    var el = cells[hint.row * g.size + hint.col];
    el.classList.add('hinted');
    setTimeout(function () { el.classList.remove('hinted'); }, 1200);
  }

  function useLine() {
    var g = state.game;
    if (g.finished || g.tools.line <= 0 || !state.lastCell) return;
    var r = state.lastCell.r, c = state.lastCell.c;
    for (var i = 0; i < g.size; i++) {
      if (g.progress[r][i] === 'unknown') { pushHistory(r, i); g.progress[r][i] = g.answer[r][i] ? 'fill' : 'empty'; }
      if (g.progress[i][c] === 'unknown') { pushHistory(i, c); g.progress[i][c] = g.answer[i][c] ? 'fill' : 'empty'; }
    }
    g.tools.line--;
    updateBoard(); updateTools(); checkWin();
  }

  function useCheck() {
    var g = state.game;
    if (g.finished || g.tools.check <= 0) return;
    var errors = [];
    for (var r = 0; r < g.size; r++) for (var c = 0; c < g.size; c++) {
      if (g.progress[r][c] === 'fill' && !g.answer[r][c]) errors.push([r, c]);
    }
    g.tools.check--;
    updateTools();
    if (!errors.length) { modal('纠错结果', '<p>没有发现填错的格子。</p>', [{ text: '知道了', primary: true, onClick: closeModal }]); return; }
    var cells = $('board').children;
    errors.forEach(function (e) { cells[e[0] * g.size + e[1]].classList.add('error'); });
    setTimeout(function () { updateBoard(); }, 2500);
    modal('纠错结果', '<p>标出 ' + errors.length + ' 个填错的格子（红框），几秒后消失。</p>', [{ text: '知道了', primary: true, onClick: closeModal }]);
  }

  function undo() {
    var g = state.game;
    if (!g || !g.history.length || g.finished) return;
    var item = g.history.pop();
    var future = { cells: [] };
    for (var i = 0; i < item.cells.length; i++) {
      var cell = item.cells[i];
      future.cells.push({ r: cell.r, c: cell.c, value: g.progress[cell.r][cell.c] });
      g.progress[cell.r][cell.c] = cell.old;
    }
    g.future.push(future);
    updateBoard();
  }
  function redo() {
    var g = state.game;
    if (!g || !g.future.length || g.finished) return;
    var item = g.future.pop();
    var hist = { cells: [] };
    for (var i = 0; i < item.cells.length; i++) {
      var cell = item.cells[i];
      hist.cells.push({ r: cell.r, c: cell.c, old: g.progress[cell.r][cell.c] });
      g.progress[cell.r][cell.c] = cell.value;
    }
    g.history.push(hist);
    updateBoard(); checkWin();
  }

  // ---------- 自由出题 ----------
  function generateFree(n) {
    $('freeStatus').textContent = '正在生成并校验…';
    setTimeout(function () {
      var density = parseInt($('freeDensity').value, 10) / 100;
      var rand = Math.random;
      var grid = [];
      for (var r = 0; r < n; r++) {
        var row = [];
        for (var c = 0; c < n; c++) row.push(rand() < density ? 1 : 0);
        grid.push(row);
      }
      for (var r2 = 0; r2 < n; r2++) for (var c2 = 0; c2 < Math.floor(n / 2); c2++) grid[r2][n - 1 - c2] = grid[r2][c2];
      var clues = Core.gridClues(grid);
      if (!Core.isLogicSolvable(clues) || !Core.checkUnique(clues, { maxNodes: 200000 }).unique) {
        $('freeStatus').textContent = '这张随机图不合格，正在重试…';
        setTimeout(function () { generateFree(n); }, 50);
        return;
      }
      $('freeStatus').textContent = '已生成 ' + n + ' × ' + n + ' 新题。';
      state.mode = 'free';
      startGame({ id: 'F' + Date.now(), title: '自由出题 · ' + n + ' × ' + n, grid: grid, size: n });
    }, 30);
  }

  // ---------- 图片导入 ----------
  var sourceImage = null;
  // scale：图片显示像素 / 原图像素。x,y：图片左上角相对取景框左上角（像素）
  var view = { scale: 1, x: 0, y: 0, dragging: false, lastX: 0, lastY: 0 };

  function stageSize() {
    var rect = $('stage').getBoundingClientRect();
    return { w: rect.width, h: rect.height };
  }

  function applyTransform() {
    var img = $('sourceImage');
    img.style.width = (sourceImage.width * view.scale) + 'px';
    img.style.height = (sourceImage.height * view.scale) + 'px';
    img.style.left = view.x + 'px';
    img.style.top = view.y + 'px';
    var z = Math.round(view.scale / view.baseScale * 100);
    $('imgZoom').value = Math.max(20, Math.min(600, z));
    $('imgZoomVal').textContent = z + '%';
    drawPreview();
  }

  // 复位：图片等比居中铺进取景框（cover，不留白边）
  function resetView() {
    if (!sourceImage) return;
    var s = stageSize();
    view.baseScale = Math.max(s.w / sourceImage.width, s.h / sourceImage.height);
    view.scale = view.baseScale;
    view.x = (s.w - sourceImage.width * view.scale) / 2;
    view.y = (s.h - sourceImage.height * view.scale) / 2;
    applyTransform();
  }

  // 网格：取景框内画 N×N，每 5 格加粗
  function drawStageGrid() {
    var canvas = $('stageGrid');
    var s = stageSize();
    var dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(s.w * dpr);
    canvas.height = Math.round(s.h * dpr);
    var ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    var n = state.importSize, cw = s.w / n, ch = s.h / n;
    for (var i = 1; i < n; i++) {
      var major = i % 5 === 0;
      ctx.strokeStyle = major ? 'rgba(47,58,48,.55)' : 'rgba(47,58,48,.18)';
      ctx.lineWidth = major ? 1.6 : 0.8;
      ctx.beginPath(); ctx.moveTo(i * cw, 0); ctx.lineTo(i * cw, s.h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * ch); ctx.lineTo(s.w, i * ch); ctx.stroke();
    }
  }

  function loadImage(src) {
    var img = new Image();
    img.onload = function () {
      sourceImage = img;
      $('sourceImage').src = src;
      $('uploadInner').hidden = true;
      $('stage').hidden = false;
      $('stageControls').hidden = false;
      $('uploadZone').classList.add('has-image');
      state.imageReady = true;
      $('btnImport').disabled = false;
      $('importStatus').textContent = '图片已载入。滚轮缩放、拖动图片对准取景框。';
      drawStageGrid();
      resetView();
    };
    img.src = src;
  }

  // 取景框（舞台矩形）覆盖的图片区域 -> 原图坐标
  // 图片左上角在框内 (view.x, view.y)，显示比例 view.scale
  // 框内点 (px,py) 对应原图 ((px-view.x)/scale, (py-view.y)/scale)
  function stageSourceRect() {
    var s = stageSize();
    var iw = sourceImage.width, ih = sourceImage.height;
    var sx = -view.x / view.scale, sy = -view.y / view.scale;
    var sw = s.w / view.scale, sh = s.h / view.scale;
    var x0 = Math.max(0, sx), y0 = Math.max(0, sy);
    var x1 = Math.min(iw, sx + sw), y1 = Math.min(ih, sy + sh);
    if (x1 <= x0 || y1 <= y0) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, outW: sw, outH: sh,
             padL: Math.max(0, -sx), padT: Math.max(0, -sy) };
  }

  function drawPreview() {
    if (!state.imageReady || !sourceImage) return;
    var n = state.importSize;
    var rect = stageSourceRect();
    var tmp = document.createElement('canvas');
    tmp.width = n; tmp.height = n;
    var tctx = tmp.getContext('2d');
    tctx.fillStyle = '#ffffff';
    tctx.fillRect(0, 0, n, n);
    if (rect) {
      // 把框内图片区域等比映射到 n×n，保留框外留白为白色
      var dx = rect.padL / rect.outW * n;
      var dy = rect.padT / rect.outH * n;
      var dw = rect.w / rect.outW * n, dh = rect.h / rect.outH * n;
      tctx.drawImage(sourceImage, rect.x, rect.y, rect.w, rect.h, dx, dy, dw, dh);
    }
    var imageData = tctx.getImageData(0, 0, n, n);
    var grid = Core.imageToGrid(imageData, n, parseInt($('threshold').value, 10));
    if ($('invert').checked) grid = grid.map(function (row) { return row.map(function (v) { return v ? 0 : 1; }); });
    var canvas = $('previewCanvas');
    canvas.width = n; canvas.height = n;
    var ctx = canvas.getContext('2d');
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) {
      ctx.fillStyle = grid[r][c] ? '#4e7c56' : '#fffdf6';
      ctx.fillRect(c, r, 1, 1);
    }
    state.previewGrid = grid;
  }

  function doImport() {
    if (!state.imageReady || !state.previewGrid) return;
    var grid = state.previewGrid;
    var n = state.importSize;
    var clues = Core.gridClues(grid);
    $('importStatus').textContent = '正在校验唯一解…';
    setTimeout(function () {
      var check = Core.checkUnique(clues, { maxNodes: 300000 });
      if (!check.unique) {
        $('importStatus').textContent = check.exhausted
          ? '校验超时，这张图可能有多解；可换个区域或调阈值再试，也可以直接生成。'
          : '这张图有多解（找到 ' + check.solutions + ' 个），建议调阈值或换区域。';
        if (!confirm('多解关卡玩起来会别扭，仍然生成吗？')) return;
      }
      var title = '图片关卡 ' + (data.custom.length + 1);
      Store.addCustom(data, { title: title, grid: stringFromGrid(grid), size: n });
      $('importStatus').textContent = '已保存到「我的图片关卡」。';
      state.mode = 'import';
      startGame({ id: 'C' + (data.custom.length - 1), title: title, grid: grid, size: n, fromImport: true });
    }, 30);
  }

  // ---------- 弹窗 ----------
  function modal(title, bodyHtml, actions, extraNode) {
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = bodyHtml;
    if (extraNode) $('modalBody').appendChild(extraNode);
    var act = $('modalActions'); act.innerHTML = '';
    (actions || []).forEach(function (a) {
      var btn = document.createElement('button');
      btn.className = 'btn' + (a.primary ? '' : ' ghost');
      btn.textContent = a.text;
      btn.onclick = a.onClick;
      act.appendChild(btn);
    });
    $('modalMask').hidden = false;
  }
  function closeModal() { $('modalMask').hidden = true; }
  function confirmModal(title, body, onYes) {
    modal(title, '<p>' + body + '</p>', [
      { text: '取消', onClick: closeModal },
      { text: '确定', primary: true, onClick: function () { closeModal(); onYes(); } }
    ]);
  }

  // ---------- 事件绑定 ----------
  document.querySelectorAll('.nav-btn').forEach(function (btn) {
    btn.onclick = function () {
      state.mode = btn.dataset.view;
      showView(state.mode);
      renderLevels();
    };
  });
  document.querySelectorAll('.filter-btn').forEach(function (btn) {
    btn.onclick = function () {
      document.querySelectorAll('.filter-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      state.filterSize = parseInt(btn.dataset.size, 10);
      renderLevels();
    };
  });

  $('board').addEventListener('mousedown', function (e) {
    var cell = e.target.closest('.cell');
    if (!cell || state.game.finished) return;
    e.preventDefault();
    var r = parseInt(cell.dataset.r, 10), c = parseInt(cell.dataset.c, 10);
    var current = state.game.progress[r][c];
    var value = e.button === 2 ? 'empty' : (current === 'fill' ? 'unknown' : 'fill');
    state.dragValue = value;
    state.lastCell = { r: r, c: c };
    var item = pushHistory(r, c);
    state.game.progress[r][c] = value;
    chargeError(r, c, value);
    if (value === 'empty') autoFillEmptyLine(r, c, item);
    updateBoard();
    checkWin();
    checkLose();
  });
  $('board').addEventListener('mouseover', function (e) {
    if (state.dragValue === null || !state.game || state.game.finished) return;
    var cell = e.target.closest('.cell');
    if (!cell) return;
    var r = parseInt(cell.dataset.r, 10), c = parseInt(cell.dataset.c, 10);
    if (state.game.progress[r][c] !== state.dragValue) {
      var item = pushHistory(r, c);
      state.game.progress[r][c] = state.dragValue;
      chargeError(r, c, state.dragValue);
      if (state.dragValue === 'empty') autoFillEmptyLine(r, c, item);
      updateBoard();
      checkLose();
    }
    state.lastCell = { r: r, c: c };
  });
  window.addEventListener('mouseup', function () { state.dragValue = null; });
  $('board').addEventListener('contextmenu', function (e) { e.preventDefault(); });

  $('btnUndo').onclick = undo;
  $('btnRedo').onclick = redo;
  $('btnRestart').onclick = function () {
    confirmModal('重开本关', '当前进度会被清空，连胜不会清零。', function () { startGame(state.game && { id: state.game.id, title: state.game.title, grid: state.game.answer, size: state.game.size, fromImport: state.game.id.charAt(0) === 'C' }); });
  };
  $('btnSolve').onclick = function () {
    confirmModal('展示答案', '本关将判负，当前连胜会清零。确定认输吗？', function () {
      var g = state.game;
      g.finished = true;
      if (state.timer) { clearInterval(state.timer); state.timer = null; }
      Store.recordLoss(data);
      renderStats();
      g.progress = g.answer.map(function (row) { return row.map(function (v) { return v ? 'fill' : 'empty'; }); });
      updateBoard();
      modal('已展示答案', '<p>本关判负，连胜已清零。歇会儿，下一关再来。</p>', [
        { text: '下一题', primary: true, onClick: function () { closeModal(); nextLevel(); } },
        { text: '返回', onClick: function () { closeModal(); backToList(); } }
      ]);
    });
  };
  $('toolHint').onclick = useHint;
  $('toolLine').onclick = useLine;
  $('toolCheck').onclick = useCheck;
  $('btnBack').onclick = backToList;

  document.addEventListener('keydown', function (e) {
    if ($('modalMask').hidden === false) return;
    if (!$('view-game').hidden === false) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  });

  document.querySelectorAll('#freeSize button').forEach(function (btn) {
    btn.onclick = function () {
      document.querySelectorAll('#freeSize button').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active'); state.freeSize = parseInt(btn.dataset.size, 10);
    };
  });
  $('freeDensity').oninput = function () { $('freeDensityVal').textContent = this.value + '%'; };
  $('btnFreeNew').onclick = function () { generateFree(state.freeSize); };

  document.querySelectorAll('#importSize button').forEach(function (btn) {
    btn.onclick = function () {
      document.querySelectorAll('#importSize button').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active'); state.importSize = parseInt(btn.dataset.size, 10);
      drawStageGrid(); drawPreview();
    };
  });
  $('threshold').oninput = function () { $('thresholdVal').textContent = this.value; drawPreview(); };
  $('invert').onchange = drawPreview;
  $('btnImport').onclick = doImport;

  var zone = $('uploadZone');
  zone.onclick = function (e) {
    if (state.imageReady) return;
    if (e.target.tagName !== 'CANVAS') $('fileInput').click();
  };
  $('fileInput').onchange = function () {
    if (this.files[0]) {
      var reader = new FileReader();
      reader.onload = function () { loadImage(reader.result); };
      reader.readAsDataURL(this.files[0]);
    }
  };
  zone.ondragover = function (e) { e.preventDefault(); zone.classList.add('dragover'); };
  zone.ondragleave = function () { zone.classList.remove('dragover'); };
  zone.ondrop = function (e) {
    e.preventDefault(); zone.classList.remove('dragover');
    if (e.dataTransfer.files[0]) {
      var reader = new FileReader();
      reader.onload = function () { loadImage(reader.result); };
      reader.readAsDataURL(e.dataTransfer.files[0]);
    }
  };

  var stage = $('stage');
  // 滚轮缩放：以鼠标位置为锚点，框内该点对应的原图内容不跑偏
  stage.addEventListener('wheel', function (e) {
    if (!state.imageReady) return;
    e.preventDefault();
    var rect = stage.getBoundingClientRect();
    var px = e.clientX - rect.left, py = e.clientY - rect.top;
    var factor = e.deltaY > 0 ? 0.92 : 1.08;
    var min = view.baseScale * 0.2, max = view.baseScale * 6;
    var next = Math.max(min, Math.min(max, view.scale * factor));
    var ratio = next / view.scale;
    view.x = px - (px - view.x) * ratio;
    view.y = py - (py - view.y) * ratio;
    view.scale = next;
    applyTransform();
  }, { passive: false });

  // 按住拖动图片
  stage.addEventListener('mousedown', function (e) {
    if (!state.imageReady) return;
    view.dragging = true;
    view.lastX = e.clientX; view.lastY = e.clientY;
  });
  window.addEventListener('mousemove', function (e) {
    if (!view.dragging) return;
    view.x += e.clientX - view.lastX;
    view.y += e.clientY - view.lastY;
    view.lastX = e.clientX; view.lastY = e.clientY;
    applyTransform();
  });
  window.addEventListener('mouseup', function () { view.dragging = false; });

  $('maxErrors').onchange = function () {
    var g = state.game;
    if (!g || g.finished) return;
    var v = parseInt(this.value, 10);
    if (isNaN(v)) v = g.errorLimit;
    v = Math.max(3, Math.min(g.errorCap, v));
    this.value = v;
    g.errorLimit = v;
    data.settings.maxErrors = v;
    Store.save(data);
    updateErrorUI();
    checkLose();
  };

  $('imgZoom').oninput = function () {
    if (!sourceImage) return;
    var rect = stage.getBoundingClientRect();
    var cx = rect.width / 2, cy = rect.height / 2;
    var next = view.baseScale * (parseInt(this.value, 10) / 100);
    var ratio = next / view.scale;
    view.x = cx - (cx - view.x) * ratio;
    view.y = cy - (cy - view.y) * ratio;
    view.scale = next;
    applyTransform();
  };
  $('imgReset').onclick = function () { resetView(); };

  window.addEventListener('resize', function () {
    if (state.imageReady) { drawStageGrid(); applyTransform(); }
  });

  // 初始化
  renderStats();
  renderLevels();
  showView('levels');
})();
