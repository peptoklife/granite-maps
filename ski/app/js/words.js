/* Words, units and run ratings. Most maps use US ratings, feet and miles. A page with data-rating="eu" on its body uses European ones, metres and km.
   Lengths and heights are kept in feet in the data everywhere, and only changed here when they are shown. */
(function () {
  'use strict';
  var eu = document.body.dataset.rating === 'eu', FT = 3.28084;
  var num = function (n) { return n.toLocaleString('en-US'); };
  window.SkiWords = {
    eu: eu,
    order: eu ? ['blue', 'red', 'black', 'route', 'park'] : ['green', 'blue', 'black', 'expert', 'park'],
    // rank 1 is the easiest. A ski route or a park has no rank, so directions never use it.
    level: eu ? ['', 'blue', 'red', 'black'] : ['', 'green', 'blue', 'black', 'expert'],
    rating: eu ? { blue: 'Easy', red: 'Intermediate', black: 'Difficult', route: 'Ski route, not groomed', park: 'Fun park' }
      : { green: 'Easiest', blue: 'More difficult', black: 'Most difficult', expert: 'Expert only', park: 'Terrain park' },
    patrol: eu ? 'First aid' : 'Ski Patrol',
    heights: eu ? 'BEV' : 'USGS',
    lift: eu ? { line: '#800d8f', text: '#5c0068' } : { line: '#d5101f', text: '#a80010' },
    // a height or a drop, from feet
    high: function (ft) { return eu ? num(Math.round(ft / FT)) + ' m' : num(ft) + ' ft'; },
    // a height or a drop, to the nearest ten
    ten: function (m) { return eu ? num(Math.round(m / 10) * 10) + ' m' : num(Math.round(m * FT / 10) * 10) + ' ft'; },
    // a run length, from feet
    far: function (ft) {
      if (eu) { var m = ft / FT; return m < 1000 ? num(Math.round(m)) + ' m' : (m / 1000).toFixed(1) + ' km'; }
      return ft < 1000 ? num(ft) + ' ft' : (ft / 5280).toFixed(ft < 5280 ? 2 : 1) + ' mi';
    },
    // a distance on the way, from metres
    way: function (m) {
      if (eu) return m < 1000 ? Math.max(5, Math.round(m / 5) * 5) + ' m' : (m / 1000).toFixed(1) + ' km';
      var ft = m * FT; return ft < 1000 ? Math.max(10, Math.round(ft / 10) * 10) + ' ft' : (ft / 5280).toFixed(1) + ' mi';
    },
    clock: function (h) { var m = h % 1 ? ':30' : '', k = Math.floor(h); return eu ? k + (m || ':00') : (k > 12 ? k - 12 : k) + m + (k < 12 ? ' am' : ' pm'); }
  };
})();
