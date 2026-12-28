/* Bed Wars — tiny self-contained QR encoder (byte mode, ECC M, v1-10).
   Used for the Perks Shop UPI payment QR: generated on-device from the
   upi:// string, so the payee UPI ID never goes to a third-party QR
   API/CDN. No external library. */
(function () {
  'use strict';
  var ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26]; // M
  var NUM_BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];              // M
  var REMAINDER_BITS = [0, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0];

  // GF(256) tables, primitive 0x11D
  var EXP = new Array(512), LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();
  function gfMul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }

  function rsDivisor(degree) {
    var result = new Array(degree).fill(0);
    result[degree - 1] = 1;
    var root = 1;
    for (var i = 0; i < degree; i++) {
      for (var j = 0; j < result.length; j++) {
        result[j] = gfMul(result[j], root);
        if (j + 1 < result.length) result[j] ^= result[j + 1];
      }
      root = gfMul(root, 0x02);
    }
    return result;
  }
  function rsRemainder(data, divisor) {
    var result = new Array(divisor.length).fill(0);
    data.forEach(function (b) {
      var factor = b ^ result.shift();
      result.push(0);
      divisor.forEach(function (coef, i) { result[i] ^= gfMul(coef, factor); });
    });
    return result;
  }

  function rawDataModules(ver) {
    var result = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var numAlign = Math.floor(ver / 7) + 2;
      result -= (25 * numAlign - 10) * numAlign - 55;
      if (ver >= 7) result -= 36;
    }
    return result;
  }
  function dataCodewords(ver) {
    return Math.floor(rawDataModules(ver) / 8) -
      ECC_PER_BLOCK[ver] * NUM_BLOCKS[ver];
  }
  function alignmentPositions(ver) {
    if (ver === 1) return [];
    var num = Math.floor(ver / 7) + 2;
    var step = ver === 32 ? 26 :
      Math.ceil((ver * 4 + 4) / (num * 2 - 2)) * 2;
    var result = [6];
    for (var pos = ver * 4 + 10; result.length < num; pos -= step)
      result.splice(1, 0, pos);
    return result;
  }

  function encodeData(text, ver) {
    var bytes = Array.from(new TextEncoder().encode(text));
    var bits = [];
    function push(val, len) {
      for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    }
    push(0x4, 4);                       // byte mode
    push(bytes.length, ver <= 9 ? 8 : 16);
    bytes.forEach(function (b) { push(b, 8); });
    var capBits = dataCodewords(ver) * 8;
    push(0, Math.min(4, capBits - bits.length));       // terminator
    push(0, (8 - bits.length % 8) % 8);                // byte align
    for (var pad = 0xec; bits.length < capBits; pad ^= 0xec ^ 0x11)
      push(pad, 8);
    var out = [];
    for (var i = 0; i < bits.length; i += 8) {
      var byte = 0;
      for (var j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      out.push(byte);
    }
    return out;
  }

  function addEccInterleave(data, ver) {
    var numBlocks = NUM_BLOCKS[ver], eccLen = ECC_PER_BLOCK[ver];
    var raw = Math.floor(rawDataModules(ver) / 8);
    var numShort = numBlocks - raw % numBlocks;
    var shortLen = Math.floor(raw / numBlocks);
    var blocks = [], divisor = rsDivisor(eccLen), k = 0;
    for (var i = 0; i < numBlocks; i++) {
      var datLen = shortLen - eccLen + (i >= numShort ? 1 : 0);
      var block = data.slice(k, k + datLen); k += datLen;
      var ecc = rsRemainder(block, divisor);
      if (i < numShort) block.push(0);   // padding placeholder, skipped below
      blocks.push(block.concat(ecc));
    }
    var result = [];
    for (var j = 0; j < blocks[0].length; j++) {
      blocks.forEach(function (block, i2) {
        if (j !== shortLen - eccLen || i2 >= numShort) result.push(block[j]);
      });
    }
    return result;
  }

  function matrix(text) {
    var byteLen = new TextEncoder().encode(text).length;
    var ver = 0;
    for (var v = 1; v <= 10; v++) {
      var headerBits = 4 + (v <= 9 ? 8 : 16);
      if (headerBits + byteLen * 8 <= dataCodewords(v) * 8) { ver = v; break; }
    }
    if (!ver) throw new Error('QR text too long');
    var size = ver * 4 + 17;
    var mod = [], fn = [];
    for (var y0 = 0; y0 < size; y0++) {
      mod.push(new Array(size).fill(false));
      fn.push(new Array(size).fill(false));
    }
    function set(x, y, dark) {
      if (0 <= x && x < size && 0 <= y && y < size) { mod[y][x] = dark; fn[y][x] = true; }
    }
    // timing
    for (var i = 0; i < size; i++) {
      set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0);
    }
    // finder patterns + separators
    [[3, 3], [size - 4, 3], [3, size - 4]].forEach(function (c) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var dist = Math.max(Math.abs(dx), Math.abs(dy));
        set(c[0] + dx, c[1] + dy, dist !== 2 && dist !== 4);
      }
    });
    // alignment patterns
    var align = alignmentPositions(ver);
    align.forEach(function (ay) {
      align.forEach(function (ax) {
        if ((ax === align[0] && ay === align[0]) ||
            (ax === align[0] && ay === align[align.length - 1]) ||
            (ax === align[align.length - 1] && ay === align[0])) return;
        for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++)
          set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      });
    });
    // reserve format bits (drawn after mask choice) + dark module
    for (var f = 0; f < 9; f++) { set(8, f, true); set(f, 8, true); }
    for (var f2 = 0; f2 < 8; f2++) {
      set(size - 1 - f2, 8, true); set(8, size - 1 - f2, true);
    }
    set(8, size - 8, true);
    // version info areas
    if (ver >= 7) {
      for (var a = 0; a < 18; a++) {
        set(size - 11 + a % 3, Math.floor(a / 3), false);
        set(Math.floor(a / 3), size - 11 + a % 3, false);
      }
    }
    // data bits zigzag
    var data = addEccInterleave(encodeData(text, ver), ver);
    var bits = [];
    data.forEach(function (b) {
      for (var j = 7; j >= 0; j--) bits.push((b >>> j) & 1);
    });
    for (var r = 0; r < REMAINDER_BITS[ver]; r++) bits.push(0);
    var idx = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j2 = 0; j2 < 2; j2++) {
          var x = right - j2;
          var upward = ((right + 1) & 2) === 0;
          var y = upward ? size - 1 - vert : vert;
          if (!fn[y][x] && idx < bits.length) mod[y][x] = bits[idx++] === 1;
        }
      }
    }

    function maskBit(mask, x, y) {
      switch (mask) {
        case 0: return (x + y) % 2 === 0;
        case 1: return y % 2 === 0;
        case 2: return x % 3 === 0;
        case 3: return (x + y) % 3 === 0;
        case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
        case 5: return (x * y) % 2 + (x * y) % 3 === 0;
        case 6: return ((x * y) % 2 + (x * y) % 3) % 2 === 0;
        default: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
      }
    }
    function applyMask(mask, grid) {
      for (var y = 0; y < size; y++) for (var x = 0; x < size; x++)
        if (!fn[y][x] && maskBit(mask, x, y)) grid[y][x] = !grid[y][x];
    }
    function drawFormat(mask, grid) {
      var dataF = mask; // ECC M indicator = 0b00
      var rem = dataF;
      for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var bitsF = ((dataF << 10) | rem) ^ 0x5412;
      function get(i2) { return ((bitsF >>> i2) & 1) !== 0; }
      for (var i3 = 0; i3 <= 5; i3++) grid[i3][8] = get(i3);
      grid[7][8] = get(6); grid[8][8] = get(7); grid[8][7] = get(8);
      for (var i4 = 9; i4 < 15; i4++) grid[8][14 - i4] = get(i4);
      for (var i5 = 0; i5 < 8; i5++) grid[8][size - 1 - i5] = get(i5);
      for (var i6 = 8; i6 < 15; i6++) grid[size - 15 + i6][8] = get(i6);
      grid[size - 8][8] = true;
    }
    function drawVersion(grid) {
      if (ver < 7) return;
      var rem = ver;
      for (var i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      var bitsV = (ver << 12) | rem;
      for (var a = 0; a < 18; a++) {
        var bit = ((bitsV >>> a) & 1) !== 0;
        grid[Math.floor(a / 3)][size - 11 + a % 3] = bit;
        grid[size - 11 + a % 3][Math.floor(a / 3)] = bit;
      }
    }
    function penalty(grid) {
      var score = 0, dark = 0;
      var lines = [];
      for (var y = 0; y < size; y++) {
        lines.push(grid[y]);
        lines.push(grid.map(function (row) { return row[y]; }));
      }
      lines.forEach(function (line) {
        var runColor = line[0], runLen = 1;
        for (var i = 1; i <= size; i++) {
          if (i < size && line[i] === runColor) runLen++;
          else {
            if (runLen >= 5) score += runLen - 2;
            if (i < size) { runColor = line[i]; runLen = 1; }
          }
        }
      });
      for (var y2 = 0; y2 < size - 1; y2++) for (var x = 0; x < size - 1; x++) {
        var c = grid[y2][x];
        if (c === grid[y2][x + 1] && c === grid[y2 + 1][x] &&
            c === grid[y2 + 1][x + 1]) score += 3;
        if (c) dark++;
      }
      for (var x2 = 0; x2 < size; x2++) if (grid[size - 1][x2]) dark++;
      var percent = dark * 100 / (size * size);
      score += Math.floor(Math.abs(percent - 50) / 5) * 10;
      return score;
    }
    var best = null, bestScore = Infinity;
    for (var mask = 0; mask < 8; mask++) {
      var grid = mod.map(function (row) { return row.slice(); });
      applyMask(mask, grid);
      drawFormat(mask, grid);
      drawVersion(grid);
      var s = penalty(grid);
      if (s < bestScore) { bestScore = s; best = grid; }
    }
    return best;
  }

  function svg(text, px) {
    var grid = matrix(text), size = grid.length, quiet = 4;
    var total = size + quiet * 2;
    var d = '';
    grid.forEach(function (row, y) {
      var x = 0;
      while (x < size) {
        if (!row[x]) { x++; continue; }
        var start = x;
        while (x < size && row[x]) x++;
        d += 'M' + (start + quiet) + ' ' + (y + quiet) +
             'h' + (x - start) + 'v1h-' + (x - start) + 'z';
      }
    });
    px = px || 220;
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + px +
      '" height="' + px + '" viewBox="0 0 ' + total + ' ' + total +
      '" role="img" aria-label="UPI payment QR code">' +
      '<rect width="' + total + '" height="' + total + '" fill="#ffffff"/>' +
      '<path d="' + d + '" fill="#000000"/></svg>';
  }

  var api = { matrix: matrix, svg: svg };
  if (typeof window !== 'undefined') window.__bwQr = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
