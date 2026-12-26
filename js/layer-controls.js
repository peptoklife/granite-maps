(function () {
  'use strict';
  var layers = window.BCM && window.BCM.layers;
  if (!layers || !layers.parts) return;
  var quick = document.querySelector('.quick-layers');
  var ids = ['radar', 'cell'], groups = [];
  quick.hidden = false;
  ids.forEach(function (id) {
    document.getElementById('quick-' + id).addEventListener('click', function () {
      layers.set(id, !layers.get(id));
    });
  });
  window.BCM.groups.forEach(function (g) {
    var sec = document.getElementById('sec-' + g.id);
    if (!sec) return;
    // Use the panel rows to avoid counting every visible feature on every toggle.
    var rows = sec.querySelectorAll('.samples li[data-key]:has(.switch)');
    if (!rows.length) return;
    var list = sec.querySelector('.samples');
    var head = document.createElement('div'), count = document.createElement('span'), all = document.createElement('button');
    head.className = 'part-summary';
    all.type = 'button';
    all.textContent = 'Show all';
    all.setAttribute('aria-label', 'Show all ' + g.label);
    all.addEventListener('click', function () {
      layers.all(g.id);
      if (!layers.get(g.id)) layers.set(g.id, true);
    });
    head.append(count, all);
    sec.insertBefore(head, list);
    rows.forEach(function (row) {
      var only = document.createElement('button');
      only.type = 'button';
      only.className = 'part-only';
      only.textContent = 'Only';
      only.setAttribute('aria-label', 'Show only ' + row.textContent);
      only.addEventListener('click', function () { layers.only(row.dataset.key); });
      row.appendChild(only);
    });
    groups.push(function () {
      var off = layers.hidden(g.id);
      var seasonal = g.id === 'mvum' && off && layers.parts(g.id).some(function (part) { return part.only; });
      count.textContent = seasonal ? 'Seasonal only' : (rows.length - off) + ' of ' + rows.length + ' selected';
      all.disabled = !off && layers.get(g.id);
    });
  });
  function sync() {
    ids.forEach(function (id) {
      document.getElementById('quick-' + id).setAttribute('aria-pressed', String(layers.get(id)));
    });
    document.getElementById('cell-source').hidden = !layers.get('cell');
    var badge = document.getElementById('quick-filter');
    var hidden = layers.hidden();
    badge.hidden = !hidden;
    badge.textContent = hidden + ' hidden';
    badge.setAttribute('aria-label', hidden + ' layer filters active');
    var standing = document.getElementById('stand-hidden');        // the badge is out of sight while standing (js/stand.js)
    if (standing) { standing.hidden = !hidden; standing.textContent = hidden + (hidden === 1 ? ' kind' : ' kinds') + ' of lines or places switched off in Layers: hidden, not missing.'; }
    groups.forEach(function (update) { update(); });
  }
  document.addEventListener('bcm:layers', sync);
  sync();
})();
