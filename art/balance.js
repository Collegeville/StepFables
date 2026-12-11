/*! StepFables: the balance. An original drawing, CC BY 4.0, © 2026 Michael A. Heroux. Code: MIT. */
// balanceSvg({ left, right, tilt, label }): a balance with one side of the equation on each pan.
// left and right are { text, pan }, where pan is { x, c } (x-boxes and unit counters) when the
// numbers are small, or null (the pan shows the text). tilt: 0 level, -1 down on the left, 1 down
// on the right (a move that changed one side only).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StepBalance = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const W = 420;
  const H = 210;
  const PAN_W = 136;

  // The things on one pan, centered at cx, sitting on the pan's top at y.
  function contents(side, cx, y) {
    if (!side.pan) {
      const size = side.text.length > 9 ? 17 : 21;
      return `<text x="${cx}" y="${y - 12}" text-anchor="middle" font-size="${size}" font-weight="700" fill="currentColor" font-family="ui-rounded, system-ui, sans-serif">${esc(side.text)}</text>`;
    }
    const items = [...Array(side.pan.x).fill('x'), ...Array(side.pan.c).fill('1')];
    const perRow = 6;
    const rows = [];
    for (let i = 0; i < items.length; i += perRow) rows.push(items.slice(i, i + perRow));
    let out = '';
    rows.forEach((row, r) => {
      const step = 21;
      const x0 = cx - ((row.length - 1) * step) / 2;
      const yy = y - 12 - r * 21;
      row.forEach((it, i) => {
        const x = x0 + i * step;
        out += it === 'x'
          ? `<rect x="${x - 9}" y="${yy - 9}" width="18" height="18" rx="4" fill="#ffc94a" stroke="#3a4a6b" stroke-width="2"/><text x="${x}" y="${yy + 5}" text-anchor="middle" font-size="13" font-weight="700" fill="#22324f" font-family="ui-rounded, system-ui, sans-serif">x</text>`
          : `<circle cx="${x}" cy="${yy}" r="8" fill="#5ec2c6" stroke="#3a4a6b" stroke-width="2"/>`;
      });
    });
    return out;
  }

  function balanceSvg({ left, right, tilt = 0, label }) {
    const angle = tilt * 8;
    const pivotX = W / 2;
    const pivotY = 78;
    const arm = 136;
    const rad = (angle * Math.PI) / 180;
    // Pan hangers follow the beam's ends; the pans stay level.
    const lx = pivotX - arm * Math.cos(rad);
    const ly = pivotY - arm * Math.sin(rad);
    const rx = pivotX + arm * Math.cos(rad);
    const ry = pivotY + arm * Math.sin(rad);
    const hang = 70;
    const pan = (x, y, side) => `
      <path d="M${x} ${y} L${x - PAN_W / 2 + 8} ${y + hang} M${x} ${y} L${x + PAN_W / 2 - 8} ${y + hang}" stroke="#8a94a8" stroke-width="2"/>
      <path d="M${x - PAN_W / 2} ${y + hang} h${PAN_W} q-8 18 -${PAN_W / 2} 18 q-${PAN_W / 2 - 8} 0 -${PAN_W / 2} -18z" fill="#d9dee8" stroke="#3a4a6b" stroke-width="2.5"/>
      ${contents(side, x, y + hang)}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label ?? `A balance: ${left.text} on the left, ${right.text} on the right${tilt ? ', tipped' : ', level'}.`)}">
      <path d="M${pivotX - 40} ${H - 6} h80 l-28 -18 h-24z" fill="#b5835a" stroke="#3a4a6b" stroke-width="2.5" stroke-linejoin="round"/>
      <rect x="${pivotX - 6}" y="${pivotY}" width="12" height="${H - 26 - pivotY}" fill="#b5835a" stroke="#3a4a6b" stroke-width="2.5"/>
      <g class="beam"><line x1="${lx}" y1="${ly}" x2="${rx}" y2="${ry}" stroke="#3a4a6b" stroke-width="7" stroke-linecap="round"/></g>
      <circle cx="${pivotX}" cy="${pivotY}" r="9" fill="#ffc94a" stroke="#3a4a6b" stroke-width="2.5"/>
      ${pan(lx, ly, left)}
      ${pan(rx, ry, right)}
    </svg>`;
  }

  // The two sides of a line: "3x + 4 = 19" with its pans.
  function sidesOf(line) {
    const [l, r] = line.text.split(' = ');
    return { left: { text: l, pan: line.pans?.[0] ?? null }, right: { text: r, pan: line.pans?.[1] ?? null } };
  }

  return { balanceSvg, sidesOf };
});
