/* 内置关卡生成：随机对称图案 → 逻辑可解 + 唯一解校验 → 输出 js/puzzles.js */
const fs = require('fs');
const path = require('path');
const Core = require('../js/core.js');

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function randomGrid(n, rand, density) {
  var g = [];
  for (var r = 0; r < n; r++) {
    var row = [];
    for (var c = 0; c < n; c++) row.push(rand() < density ? 1 : 0);
    g.push(row);
  }
  // 左右对称让图案更像像素画
  for (var r2 = 0; r2 < n; r2++)
    for (var c2 = 0; c2 < Math.floor(n / 2); c2++)
      g[r2][n - 1 - c2] = g[r2][c2];
  return g;
}

function gridToString(grid) {
  return grid.map(function (row) { return row.map(function (v) { return v ? '#' : '.'; }).join(''); }).join('\n');
}

function generate(size, count, seedBase) {
  var rand = mulberry32(seedBase);
  var out = [], attempts = 0;
  while (out.length < count && attempts < count * 200) {
    attempts++;
    var density = 0.35 + rand() * 0.2;
    var grid = randomGrid(size, rand, density);
    var clues = Core.gridClues(grid);
    if (!Core.isLogicSolvable(clues)) continue;
    var check = Core.checkUnique(clues, { maxNodes: 200000 });
    if (!check.unique) continue;
    out.push({ size: size, grid: gridToString(grid) });
  }
  return out;
}

var all = [];
var plan = [
  { size: 10, count: 18, seed: 20261210 },
  { size: 15, count: 18, seed: 20261211 },
  { size: 20, count: 12, seed: 20261212 }
];
plan.forEach(function (p) {
  var puzzles = generate(p.size, p.count, p.seed);
  console.log('generated', p.size, puzzles.length);
  puzzles.forEach(function (pz) { all.push(pz); });
});

var body = '/* 自动生成的内置关卡，请勿手改。可用 tools/gen-puzzles.js 重新生成。 */\n' +
  'window.NONO_PUZZLES = ' + JSON.stringify(all, null, 2) + ';\n';
fs.writeFileSync(path.join(__dirname, '..', 'js', 'puzzles.js'), body, 'utf8');
console.log('total', all.length, 'written to js/puzzles.js');
