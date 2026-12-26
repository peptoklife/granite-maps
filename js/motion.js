// One pass. The map loads independently and never waits for the artwork.
(() => {
  "use strict";
  function draw(c, time) {
    const D = "#103c35",
      O = "#fa702b",
      Y = "#ffc356",
      W = "#fff9e7",
      B = "#25544a",
      sky = "#f5efdb",
      pi = Math.PI,
      { sin, cos, abs, max, min } = Math;
    function shape(p, f, s, w) {
      c.beginPath();
      for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      if (f) {
        c.closePath();
        c.fillStyle = f;
        c.fill();
      }
      if (s) {
        c.lineWidth = w;
        c.strokeStyle = s;
        c.stroke();
      }
    }
    function l(p, w = 4, s = D) {
      shape(p, null, s, w);
    }
    function dot(x, y, r, f = D) {
      c.fillStyle = f;
      c.beginPath();
      c.arc(x, y, r, 0, 2 * pi);
      c.fill();
    }
    function group(x, y, a, k, fn) {
      c.save();
      c.translate(x, y);
      c.rotate(a);
      c.scale(k, k);
      fn();
      c.restore();
    }
    function tree(x, y, h, f) {
      group(x, y, 0, h / 100, () => {
        shape(
          [
            -3, 0, -3, -10, -25, -6, -13, -35, -20, -31, -9, -57, -14, -53, 0,
            -100, 14, -53, 9, -57, 20, -31, 13, -35, 25, -6, 3, -10, 3, 0,
          ],
          f,
        );
      });
    }
    c.lineJoin = c.lineCap = "round";
    // The trail, rider and terrain use identical control points.
    const routes = [
      [
        [770, 432],
        [689, 403],
        [601, 395],
        [518, 368],
        [435, 358],
        [347, 327],
      ],
      [
        [347, 327],
        [435, 321],
        [519, 303],
        [615, 307],
        [710, 284],
        [790, 272],
      ],
      [
        [790, 272],
        [725, 255],
        [660, 246],
        [595, 247],
        [530, 237],
        [470, 217],
        [405, 183],
      ],
      [
        [732, 183],
        [707, 171],
        [674, 148],
        [631, 118],
        [590, 94],
      ],
      [
        [590, 94],
        [550, 121],
        [498, 139],
        [461, 171],
        [405, 188],
        [333, 225],
      ],
    ];
    for (const row of routes.slice(0, 3))
      for (const p of row) p[0] = 1137 - p[0];
    function point(i, t) {
      let p = routes[i],
        n = p.length - 1,
        z = t * n,
        j = min(n - 1, Math.floor(z)),
        v = z - j;
      return [0, 1].map((d) => {
        let a = p[j][d],
          b = p[j + 1][d],
          m = j ? (b - p[j - 1][d]) / 2 : b - a,
          r = j < n - 1 ? (p[j + 2][d] - a) / 2 : b - a;
        return (
          a +
          m * v +
          (3 * (b - a) - 2 * m - r) * v * v +
          (2 * (a - b) + m + r) * v * v * v
        );
      });
    }
    let seed = 114;
    function rand() {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    }
    function ridge(pts, f, h) {
      let p = [-2, 425];
      for (let i = 2; i < pts.length; i += 2) {
        for (let z = pts[i - 2]; z < pts[i]; z += 3) {
          let y =
            pts[i - 1] +
            ((pts[i + 1] - pts[i - 1]) * (z - pts[i - 2])) /
              (pts[i] - pts[i - 2]) +
            rand() * 4;
          p.push(z, y);
          if (h) tree(z, y + 3, h * rand() + 5, f);
        }
      }
      shape([...p, 905, 425], f);
    }
    function forest() {
      shape([265, 391, 395, 394, 407, 420, 265, 420], "#103a32");
      for (let [x, y, h] of [
        [276, 425, 140],
        [312, 425, 204],
        [348, 420, 268],
        [381, 418, 134],
        [734, 220, 87],
        [786, 337, 206],
        [755, 435, 154],
        [792, 420, 212],
        [832, 425, 260],
        [868, 425, 173],
        [904, 426, 246],
      ])
        tree(x, y, h, "#103a32");
    }
    // Cache the stationary landscape once.
    if (!draw.bg) {
      let ctx = c;
      draw.bg = document.createElement("canvas");
      draw.bg.width = 1800;
      draw.bg.height = 840;
      c = draw.bg.getContext("2d");
      c.scale(2, 2);
      c.lineJoin = c.lineCap = "round";
      c.fillStyle = sky;
      c.fillRect(0, 0, 900, 420);
      dot(635, 133, 81, "#fa883e");
      ridge(
        [0, 330, 330, 130, 396, 185, 505, 85, 630, 210, 800, 104, 905, 170],
        "#e8c38c",
      );
      ridge(
        [
          0, 370, 300, 240, 392, 181, 475, 132, 500, 137, 590, 90, 680, 143,
          719, 123, 844, 193, 905, 160,
        ],
        "#88a398",
      );
      shape(
        [
          345, 220, 430, 169, 475, 130, 500, 136, 590, 90, 680, 144, 637, 126,
          651, 148, 596, 111, 577, 142, 581, 119, 517, 160, 524, 147, 466, 187,
          436, 192, 414, 204, 387, 206, 345, 237,
        ],
        W,
      );
      shape([670, 154, 719, 123, 774, 155, 727, 138, 733, 150, 715, 137], W);
      function near(c) {
        const P = (p, f) => {
          c.beginPath();
          for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
          c.fillStyle = f;
          c.fill();
        };
        P(
          [
            685, 209, 742, 177, 765, 166, 788, 141, 801, 146, 835, 111, 910,
            170, 910, 214, 755, 209,
          ],
          "#477970",
        );
        P(
          [
            765, 166, 788, 141, 801, 146, 835, 111, 871, 140, 836, 128, 821,
            147, 823, 134, 803, 154, 788, 149,
          ],
          "#a7beb0",
        );
      }
      draw.near = near;
      near(c);
      ridge(
        [
          0, 287, 210, 176, 347, 244, 482, 226, 550, 196, 665, 215, 777, 175,
          905, 146,
        ],
        "#639184",
        8,
      );
      for (let i = 3; i >= 0; i--) {
        let col = ["#103b32", "#20584b", "#367363", "#548578"][i],
          p = [],
          road = [],
          w = [8, 4, 3, 2.3][i];
        for (let j = 0; j <= 240; j++) {
          let u = i === 0 || i === 2 ? j / 240 : 1 - j / 240,
            [x, y] = point(i, u);
          p.push(x, y - 4 - 4 * sin(u * 13) ** 2);
          road.push(x, y);
          if (j % 2 === 0 && i < 3)
            tree(
              x,
              y - 2,
              (i === 2 && x > 690 ? 0.25 : 1) *
                (6 + (rand() * 11 + 5) * (1 + sin(17 * u + i)) * 0.55),
              col,
            );
        }
        let last = p[p.length - 1];
        if (i !== 3)
          shape(
            [
              -5,
              430,
              -5,
              p[1] + 50,
              185,
              p[1] - 16,
              295,
              p[1] + 6,
              ...p,
              905,
              i === 0 ? 427 : last - 49,
              905,
              435,
            ],
            col,
          );
        l(road, w, "#edc388");
        if (i === 3) l(road.slice(0, 240), 2, "#ddd9bf");
        if (!i)
          for (let j = 0; j <= 320; j++) {
            let [x, y] = point(0, j / 320);
            dot(x, y, 4 + 11 * (1 - j / 320) ** 3, "#edc388");
          }
      }
      c = ctx;
    }
    c.drawImage(draw.bg, 0, 0, 900, 420);
    const t = min(time - 0.85, 19.399);
    let ends = [3.3, 6.35, 10.4, 15.15, 19.4],
      j = ends.findIndex((e) => t < e),
      start = ends[j - 1] || 0,
      u = (t - start) / (ends[j] - start);
    let i = [0, 3, 2, 1, 5][j],
      path = j;
    if (j === 4) u = u ** 1.14;

    function at(v) {
      if (path === 0 && v < 0) {
        let z = -v * 3.3;
        return [367 - 122.73 * z, 432 + 43.94 * z + 57 * z * z];
      }
      return point(path, v);
    }
    let [x, y] = at(u),
      [xx, yy] = at(u + 0.001),
      dir = xx > x ? 1 : -1,
      angle = Math.atan((yy - y) / (xx - x)),
      k =
        i === 0
          ? 0.48 + (0.54 * (y - 97)) / 331
          : i === 5
            ? 0.79
            : i === 1
              ? 0.85
              : 1;
    let ink = !i ? "#0b1011" : i === 1 ? D : "#102e2a",
      orange = "#ff742d";
    const skin = "#f3b579",
      pants = "#598060",
      boots = "#793f25",
      hat = i === 1 ? orange : "#e4c890";
    // The final scene starts after the skier disappears.
    if (time >= 20.25) {
      const q = time - 20.25,
        cl = (v) => min(1, max(0, v)),
        smooth = (v) => cl(v) ** 2 * (3 - 2 * cl(v));
      const shot = q - 3.65,
        run = cl(shot / 1.16),
        jump = abs(sin(run * pi * 3)),
        raise = smooth((q - 1.65) / 0.55);
      if (run < 1) {
        let [a, b] = point(2, min(1, 0.9 + 0.66 * run));
        if (run > 0.1 / 0.66) {
          a = 732 + (run - 0.1 / 0.66) * 290;
          b = 183 - (a - 732) * 0.29;
        }
        c.save();
        c.translate(a, b - 18 * jump);
        c.scale(0.84, 0.84);
        c.globalAlpha = smooth(q / 0.38);
        let tan = "#b36c36",
          brown = "#6b4026";
        for (let d of [-1, 1])
          for (let v of [-1, 1]) {
            let z = 10 * d;
            l(
              [
                z,
                -18,
                z + v * 2 + d * jump * 5,
                -10,
                z + v * 3 + d * jump * 10,
                -1 - jump * 4,
              ],
              2.3,
              v === 1 ? tan : brown,
            );
          }
        l([-10, -21, 10, -21], 13, tan);
        l([-10, -16, 5, -16], 2.4, "#f2c288");
        l([-14, -21, -19, -23 - 7 * jump], 3.5, W);
        group(10, -21, 1.54 * (1 - raise), 1, () => {
          l([0, 0, 8, -12], 7, tan);
          l([8, -12, 16, -10], 5, tan);
          dot(18, -10, 1.6, D);
          dot(12, -13, 1.1, D);
          l([6, -14, 1, -18], 2.7, tan);
          for (let z of [0, 5]) {
            l([6 + z, -14, 4 + z, -20, 6 + z, -26], 1.65, brown);
            l([4 + z, -20, z, -24], 1.55, brown);
            l([5 + z, -22, 9 + z, -24], 1.45, brown);
          }
        });
        c.restore();
      }
      let back = q > 4.22,
        v = 0.055 * (smooth(q / 0.67) - smooth((q - 4.22) / 0.63));
      let [a, b] = point(2, v),
        kneel = smooth((q - 2.24) / 0.6) - smooth((q - 3.91) / 0.39),
        aim = smooth((q - 2.42) / 0.65) - smooth((q - 3.89) / 0.43);
      let glasses = smooth((q - 0.55) / 0.36) - smooth((q - 2.05) / 0.34),
        kick = shot >= 0 ? Math.sin(pi * cl(shot / 0.22)) : 0;
      let phase = v * 36,
        moving = q < 0.67 || back ? 1 : 0,
        stride = sin(phase) * moving;
      c.save();
      c.translate(a, b);
      c.scale(1.24, 1.24);
      let hip = -17 + 8 * kneel - abs(stride),
        shoulder = hip - 12,
        hx = 7 + 2 * kneel - kick * 1.7;
      for (let d of [-1, 1]) {
        let z = stride * d,
          lift = max(0, d * cos(phase)) * moving * 5;
        leg([
          0,
          hip,
          (5 * z + lift) * (1 - kneel) + (d > 0 ? 10 : -5) * kneel,
          (-9 - lift) * (1 - kneel) + (d > 0 ? -11 : -2) * kneel,
          9 * z * (1 - kneel) + d * 10 * kneel,
          -2 - lift,
        ]);
      }
      l([-5, shoulder + 1, -6, hip - 3], 7, D);
      l([-7, shoulder, -4, shoulder], 3, Y);
      l([0, hip, hx, shoulder], 8, orange);
      l([hx - 4, shoulder + 4, hx + 1, shoulder + 4], 1.8, W);
      group(hx + 1, shoulder - 6.5, 0, 1, () => {
        dot(0, 0, 5, skin);
        l([0, 2, 3, 2], 2.5, boots);
        dot(2, 0, 0.7, D);
        l([-3, -3, 2, -3], 5, orange);
        l([-4, -2, 7, -2], 1.7, orange);
      });
      let tilt = -1.65 * (1 - aim) - 0.204 * aim - 0.14 * kick,
        rx = -7 + aim * 16 - kick * 2,
        ry = shoulder + 5 - aim * 6;
      group(rx, ry, tilt, 1, () => {
        l([-8, 0, 8, 0], 4, boots);
        l([1, 0, 29, 0], 2, "#162e29");
        l([5, -3, 11, -3], 2.3, D);
        l([6, 0, 6, -3], 1.6, D);
        if (shot >= 0 && shot < 0.105) {
          shape([29, 0, 36, -4, 35, -1, 44, 0, 35, 1, 36, 4], Y);
          dot(31, 0, 2.7, W);
        }
      });
      let gx = 15 + 8 * aim + 3 * glasses,
        gy = shoulder + 9 - 9 * aim - 15 * glasses;
      arm([hx, shoulder, 9 - stride * 4, shoulder + 7 - 4 * glasses, gx, gy]);
      if (glasses > 0) {
        group(gx, gy, 0.13 * sin((q - 0.8) * 4), smooth(glasses * 2), () => {
          l([-5, 0, 5, 0], 5, D);
          l([5, -2.7, 5, 2.7], 3, D);
          l([6, -2, 6, 2], 1.5, "#b5e4e2");
          dot(-2, 2.4, 1.6, skin);
        });
      }
      if (aim > 0.15) arm([hx, shoulder, 7, shoulder + 6, 14, shoulder]);
      c.restore();
      forest();
      return;
    }
    if (j === 4) {
      c.save();
      c.beginPath();
      c.moveTo(310, 0);
      for (let z = 0; z <= 160; z++) {
        let [a, b] = point(2, z / 160);
        c.lineTo(a, b - 6);
      }
      c.lineTo(810, 0);
      c.clip();
      let track = [];
      for (let n = 0; n <= 50; n++) track.push(...at((n * u) / 50));
      l(track, 1.4, "#b4cecb");
    }
    c.save();
    let opacity =
      j === 3 ? min(1, (15.15 - t) * 4) : j === 4 ? min(1, (t - 15.15) * 5) : 1;
    if (j === 2 || j === 3) opacity *= min(1, max(0, (732 - x) / 13));
    c.globalAlpha = opacity;
    c.translate(x, y);
    c.rotate(angle);
    c.scale(k * dir, k);
    function face(X, Y) {
      group(X, Y, 0, 1, () => {
        dot(0, 0, 4.7, skin);
        dot(4, 0.6, 1, skin);
        shape(
          [-4.6, -1, -4, 2, -2, 4, 1, 5, 4, 3, 4, 1.8, 1, 2, -2, 0, -2, -2],
          boots,
        );
        dot(2.4, -0.2, 0.62, D);
        c.fillStyle = hat;
        c.beginPath();
        c.arc(0, -1.5, 5.1, Math.PI, 2 * Math.PI);
        c.fill();
        l([-4, -1.7, 6, -1.7], 1.6, hat);
        if (i === 3 || i === 5 || i === 0) {
          l([-0.5, -0.4, 4, -0.4], 2.1, D);
          l([2, -0.6, 3, -0.6], 0.9, Y);
        }
        if (i === 3 || !i) l([-4, -1, -3, 3, 4, 4], 2, W);
      });
    }
    function leg(p) {
      l(p, 4.3, pants);
      let [xx, yy] = p.slice(-2);
      l([xx, yy, xx + 2.4, yy], 2.9, boots);
    }
    function arm(p) {
      l(p, 3.2, orange);
      dot(...p.slice(-2), 1.68, skin);
    }
    function wheel(z, r, fat) {
      group(z, -r, (dir * x) / (k * r), 1, () => {
        dot(0, 0, r, ink);
        dot(0, 0, r - fat, fat > 4 ? "#8b958b" : "#b7c9a1");
        if (fat > 4) {
          for (let j = 0; j < 10; j++)
            group(0, 0, (j * pi) / 5, 1, () => l([r - 2, 0, r, 0], 3, ink));
          dot(0, 0, 4.5, ink);
          dot(0, 0, 2.1, orange);
        } else {
          for (let j = 0; j < 3; j++)
            group(0, 0, (j * pi) / 3, 1, () =>
              l([-r + 1, 0, r - 1, 0], 0.85, ink),
            );
        }
      });
    }
    if (i === 0 || i === 3 || i === 5)
      for (let j = 0; j < 7; j++) {
        let q = (j / 7 + max(0, u) * 6) % 1;
        c.globalAlpha = opacity * 0.7 * (1 - q) * min(1, max(0, u * 14));
        dot(
          -(i === 0 ? 37 : 19) - q * 30,
          -3 - q * (4 + (j % 3) * 4),
          1 + q * 3,
          i === 5 ? W : "#ffdda4",
        );
      }
    c.globalAlpha = opacity;
    if (!i) {
      // Sport side-by-side
      l([-30, -15, -10, -19, 12, -19, 30, -15], 4, ink);
      shape(
        [-39, -34, -17, -54, 7, -54, 24, -34, 15, -23, -20, -21],
        "#649083",
      );
      l([-38, -34, -17, -54, 7, -54, 24, -32], 4, ink);
      l([-18, -52, -14, -27], 3.5, ink);
      shape([-23, -52, -19, -57, 11, -57, 15, -53, 9, -51], ink);
      l([-9, -41, -6, -29], 5, ink);
      face(-1, -44);
      l([-2, -38, 1, -30], 6, orange);
      arm([0, -37, 5, -34, 11, -37]);
      l([9, -40, 14, -34], 2, ink);
      shape(
        [
          -47, -36, -24, -36, -10, -30, 13, -31, 23, -37, 44, -33, 39, -25, 23,
          -24, 14, -14, -12, -14, -23, -26, -41, -27,
        ],
        ink,
      );
      shape(
        [
          -46, -36, -24, -36, -11, -31, 9, -31, 22, -37, 44, -33, 39, -29, 24,
          -30, 13, -18, -10, -18, -21, -31, -40, -31,
        ],
        orange,
      );
      shape([-12, -28, 11, -29, -5, -21], "#c33b10");
      shape([31, -34, 42, -33, 39, -30], W);
      wheel(-30, 14, 7);
      wheel(30, 14, 7);
    } else {
      let step = sin(x * 0.133),
        walk = i === 1,
        ride = i === 2 || i === 3;
      let h = walk ? -16 - abs(step) : ride ? -22 : -14 + 2 * sin(u * 16),
        b = walk ? 0 : -6,
        s = walk ? 2 : 3,
        f = h - (walk ? 12 : 9);
      if (walk) {
        for (let d of [-1, 1]) {
          let z = step * d,
            g = max(0, d * cos(x * 0.133)) * 5;
          leg([0, h, 5 * z + g, -9 - g * 0.5, 9 * z, -1.6 - g]);
        }
        let hand = 10 - step * 5,
          ey = f + 5;
        if (i === 1) l([hand, ey - 1, hand - 8, -1], 1.5, boots);
        arm([s, f, 5 - step * 4, f + 6, hand, ey]);
      } else if (ride) {
        wheel(-17, 9, i === 3 ? 3 : 2);
        wheel(17, 9, i === 3 ? 3 : 2);
        l(
          [-17, -9, 0, -9, 10, -20, -6, -20, -17, -9],
          2.4,
          i === 3 ? orange : Y,
        );
        l([-6, -20, 0, -9], 2, ink);
        l([17, -9, 10, -25, 7, -25], 2.5, ink);
        if (i === 3) {
          dot(0, -14, 5, ink);
          l([-17, -22, -4, -20, 8, -22], 4, orange);
          l([11, -19, 20, -19], 2.5, orange);
        }
        if (i === 2)
          leg([b, h, -6, -16, -4 * cos(x * 0.15), -9 - 4 * sin(x * 0.15)]);
        leg([
          b,
          h,
          4,
          -17,
          i === 2 ? 4 * cos(x * 0.15) : 0,
          -9 + (i === 2 ? 4 * sin(x * 0.15) : 0),
        ]);
        arm([s, f, 7, -26, 11, -25]);
      } else {
        l([-22, -1, 20, -1, 24, -4], 2.5, ink);
        leg([b, h, 5, -10, 0, -3]);
        arm([s, f, 11, -18]);
        l([11, -18, -15, -5], 1.6, ink);
      }
      if (walk || i === 3) {
        l([-5, f + 1, -6, h - 3], 6, D);
        l([-7, f, -4, f], 3, Y);
      }
      l([b, h, s, f], 7, orange);
      l([s - 3, f + 4, s + 1, f + 4], 1.6, W);
      face(s + 1, f - 6.5);
    }
    c.restore();
    if (j === 4) c.restore();
    forest();
  }

  const canvas = document.querySelector(".scenery canvas");
  const toggle = document.querySelector(".motion-toggle");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(2, 2);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const duration = 25450;
  let elapsed = 0,
    last = 0,
    frame = 0,
    running = false;
  function update() {
    const ended = elapsed >= duration;
    toggle.textContent = ended ? "↻" : running ? "Ⅱ" : "▶";
    toggle.setAttribute(
      "aria-label",
      (ended ? "Replay" : running ? "Pause" : "Play") + " animation",
    );
  }
  function tick(now) {
    elapsed = Math.min(duration, elapsed + Math.min(80, now - last));
    last = now;
    draw(ctx, elapsed / 1000);
    if (elapsed < duration) frame = requestAnimationFrame(tick);
    else {
      running = false;
      update();
    }
  }
  function setRunning(on) {
    cancelAnimationFrame(frame);
    running = on;
    if (on) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
    update();
  }
  function init() {
    elapsed = 0;
    toggle.hidden = reduced.matches;
    draw(ctx, reduced.matches ? 2 : 0);
    setRunning(!reduced.matches);
  }
  toggle.addEventListener("click", () => {
    if (elapsed >= duration) elapsed = 0;
    setRunning(!running);
  });
  reduced.addEventListener("change", init);
  init();
})();
