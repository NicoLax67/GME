const $ = (id) => document.getElementById(id);

if (KONTAKT) {
  const a = document.createElement('a');
  a.href = 'mailto:' + KONTAKT;
  a.textContent = KONTAKT;
  $('kontakt').replaceChildren('Schreib an ', a, '.');
}

$('run').onclick = () => {
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const card = gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : '';
  const software = /swiftshader|llvmpipe|basic render/i.test(card);
  const pads = [...(navigator.getGamepads?.() ?? [])].filter(Boolean).map((p) => p.id);
  const rows = [
    ['WebGL 2', !!gl, gl ? 'vorhanden' : 'fehlt'],
    ['Grafikkarte', !!gl && !software, !gl ? 'nicht erkannt' : software ? card + ' (keine echte Grafikkarte, das wird langsam)' : card],
    ['HDR-Bilder', !!gl?.getExtension('EXT_color_buffer_float'), gl?.getExtension('EXT_color_buffer_float') ? 'vorhanden' : 'fehlt'],
    ['Ton', 'AudioContext' in window, 'AudioContext' in window ? 'vorhanden' : 'fehlt'],
    ['Controller', null, pads.length ? pads.join(', ') : 'keiner erkannt (vorher eine Taste daran drücken)'],
  ];
  const table = document.createElement('table');
  for (const [name, ok, text] of rows) {
    const tr = table.insertRow(), th = document.createElement('th'), td = document.createElement('td');
    th.textContent = name;
    td.textContent = text;
    if (ok !== null) td.className = ok ? 'ok' : 'bad';
    tr.append(th, td);
  }
  $('check').replaceChildren(table);
};
