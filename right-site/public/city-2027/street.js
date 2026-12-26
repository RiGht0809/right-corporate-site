(() => {
  const street = document.querySelector(".street");
  const canvas = street.querySelector("canvas");
  const control = document.querySelector(".motion-control");
  const pen = canvas.getContext("2d");
  if (!pen) return;

  // The illustration and the animation share a 3:2 coordinate system.
  const ink = "#103f30";
  const paper = "#fffff9";
  const orange = "#d66124";
  const sage = "#bcd2b9";
  const turn = 2 * Math.PI;
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");

  function line(points, weight = 3, color = ink) {
    pen.beginPath();
    pen.moveTo(...points[0]);
    for (const point of points.slice(1)) pen.lineTo(...point);
    pen.strokeStyle = color;
    pen.lineWidth = weight;
    pen.stroke();
  }

  function shape(path, fill, weight = 2.5) {
    const outline = new Path2D(path);
    pen.fillStyle = fill;
    pen.fill(outline);
    if (weight) {
      pen.lineWidth = weight;
      pen.strokeStyle = ink;
      pen.stroke(outline);
    }
  }

  function oval(x, y, rx, ry, fill, weight = 0) {
    pen.beginPath();
    pen.ellipse(x, y, rx, ry, 0, 0, turn);
    pen.fillStyle = fill;
    pen.fill();
    if (weight) {
      pen.lineWidth = weight;
      pen.strokeStyle = ink;
      pen.stroke();
    }
  }

  function wheel(x, distance) {
    const radius = 28;
    pen.save();
    pen.translate(x, -radius);
    pen.rotate(distance / radius);
    oval(0, 0, radius, radius, paper, 4);
    for (let spoke = 0; spoke < 6; spoke++) {
      pen.rotate(turn / 12);
      line([[-26, 0], [26, 0]], 1.2, "#7a9c89");
    }
    oval(0, 0, 3.5, 3.5, ink);
    oval(0, -23, 1.6, 4, orange);
    pen.restore();
  }

  // Bend the knee between the hip and the pedal while keeping both leg lengths fixed.
  function leg(phase, bob, fabric) {
    const hip = [-17, -81 + bob];
    const foot = [3 + 12 * Math.cos(phase), -36 + 12 * Math.sin(phase)];
    const dx = foot[0] - hip[0];
    const dy = foot[1] - hip[1];
    const length = Math.hypot(dx, dy);
    const offset = Math.sqrt(33 ** 2 - (length / 2) ** 2) / length;
    const knee = [hip[0] + dx * .5 + dy * offset, hip[1] + dy * .5 - dx * offset];
    line([hip, knee, foot], 13);
    line([hip, knee, foot], 8, fabric);
    line([[foot[0]-3, foot[1]], [foot[0]+7, foot[1]+2]], 6);
    line([[3, -32], [foot[0], foot[1]+4]], 2.5);
    line([[foot[0]-5, foot[1]+4], [foot[0]+6, foot[1]+4]], 3);
  }

  function bicycle(time) {
    const distance = (time * 120 + 610) % 1440;
    const phase = distance / 180 * turn;
    const bob = Math.sin(phase * 2) * 1.25;
    pen.save();
    pen.translate(distance - 120, 771);
    oval(0, 1, 85, 4.6, "rgba(16,63,48,.18)");
    wheel(-47, distance);
    wheel(47, distance);
    leg(phase + Math.PI, bob, "#456e58");
    line([[-47,-28], [-14,-71], [3,-32], [-47,-28]], 4);
    line([[-14,-71], [32,-68], [3,-32]], 4);
    line([[47,-28], [27,-85], [41,-85]], 4);
    line([[-20,-80], [-13,-68]], 4);
    line([[-29,-78], [-8,-78]], 6);
    oval(3, -32, 8, 8, paper, 3);
    shape("M39 -79 L70 -79 L66 -62 L44 -62 Z", sage);
    line([[43,-73], [68,-73]], 1.5);
    leg(phase, bob, ink);
    pen.save();
    pen.translate(0, bob);
    shape("M-14 -119 Q-24 -116 -26 -99 L-28 -83 Q-18 -77 -5 -81 L9 -111 L2 -121 Z", paper, 3);
    shape("M-19 -116 Q-36 -119 -38 -95 Q-37 -90 -25 -91 L-14 -113 Z", orange);
    line([[-17,-115], [-8,-112], [-18,-93]], 3);
    shape("M-3 -119 L-2 -128 Q-10 -145 7 -146 Q18 -145 17 -135 L20 -130 L16 -129 Q17 -120 8 -122 L5 -115 Z", paper);
    shape("M-4 -126 Q-13 -131 -8 -142 Q-4 -154 9 -150 Q17 -149 20 -140 L7 -139 L3 -132 L0 -134 L0 -127 Z", ink);
    line([[9,-141], [23,-141]], 3.5);
    oval(13,-133,1.25,1.25,ink);
    line([[1,-110], [12,-91], [38,-85-bob]], 10);
    line([[1,-110], [12,-91], [34,-86-bob]], 5.3, paper);
    pen.restore();
    pen.restore();
  }

  function walker(time) {
    const distance = (time * 34 + 342) % 1360;
    const phase = distance / 36 * turn;
    const stride = Math.sin(phase);
    const bob = -Math.abs(Math.cos(phase)) * 1.6;
    pen.save();
    pen.translate(1280 - distance, 732);
    oval(0,1,23,2.7,"rgba(16,63,48,.15)");
    for (const side of [-1, 1]) {
      const heel = [side * stride * 12, -3 - 6 * Math.max(0, side * Math.cos(phase))];
      line([[0,-39 + bob], [heel[0]*.4-2,-23+bob], heel], 6);
      line([heel,[heel[0]-5,heel[1]]], 4);
    }
    pen.translate(0,bob);
    shape("M-8 -65 Q-2 -71 6 -65 L12 -34 Q0 -31 -12 -34 Z", sage, 2.2);
    oval(-1,-75,8.5,10,paper,2.3);
    shape("M-11 -78 Q-10 -89 0 -86 Q10 -87 10 -68 L-1 -67 L-3 -79 Z", ink, 1.8);
    line([[0,-61], [stride*5,-50], [stride*10-3,-40]], 5);
    oval(7,-42,6,7,orange,2);
    line([[-2,-64],[8,-46]],2);
    pen.restore();
  }

  function bird(x, y, size, phase) {
    pen.save();
    pen.translate(x,y);
    pen.scale(size,size);
    const lift = 8 * Math.sin(phase) - 3;
    const tip = 13 * Math.sin(phase - .48) - 5;
    pen.beginPath();
    pen.moveTo(-18,tip);
    pen.quadraticCurveTo(-7,lift,0,1);
    pen.quadraticCurveTo(7,lift,17,tip);
    pen.quadraticCurveTo(5,lift+4,1,4);
    pen.lineTo(-3,4);
    pen.quadraticCurveTo(-7,lift+2,-18,tip);
    pen.fillStyle = ink;
    pen.fill();
    oval(2,1,4,2.5,ink);
    pen.restore();
  }

  function sky(time) {
    // Climb above the roofline and exit through the open sky before the tree.
    const lead = (time * 80 + 467) % 960 - 55;
    for (const [gap, vertical, scale] of [[0,0,1], [75,32,.81], [148,-7,.64]]) {
      const x = lead - gap;
      const y = 98 + vertical + 11 * Math.sin(x / 90) - .00115 * Math.max(0, x - 425) ** 2;
      const glide = Math.max(0, Math.cos(time * 1.6 + gap*.01));
      bird(x, y, scale, 9 * time + gap * .032 + glide * 2.8);
    }
  }

  let time = 0;
  let lastTick = null;
  let request = null;
  let paused = preference.matches;
  let visible = true;

  function paint() {
    pen.setTransform(canvas.width / 1200, 0, 0, canvas.height / 800, 0, 0);
    pen.clearRect(0, 0, 1200, 800);
    pen.lineCap = pen.lineJoin = "round";
    sky(time);
    walker(time);
    bicycle(time);
  }

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(street.clientWidth * ratio);
    canvas.height = Math.round(street.clientHeight * ratio);
    paint();
  }

  function tick(now) {
    if (lastTick === null) lastTick = now;
    const delta = now - lastTick;
    if (delta >= 1000 / 30 - 1) {
      time += Math.min(delta / 1000, .1);
      lastTick = now;
      paint();
    }
    request = requestAnimationFrame(tick);
  }

  function syncPlayback() {
    if (!paused && visible && !document.hidden) {
      if (request === null) request = requestAnimationFrame(tick);
    } else {
      if (request !== null) cancelAnimationFrame(request);
      request = null;
      lastTick = null;
    }
  }

  function setPaused(value) {
    paused = value;
    document.documentElement.toggleAttribute("data-paused", paused);
    control.textContent = paused ? "動きを再生" : "動きを止める";
    syncPlayback();
  }

  resize();
  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(street);
  else window.addEventListener("resize", resize);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncPlayback();
    }).observe(street);
  }
  preference.addEventListener?.("change", (event) => setPaused(event.matches));
  control.addEventListener("click", () => setPaused(!paused));
  document.addEventListener("visibilitychange", syncPlayback);
  control.hidden = false;
  setPaused(paused);
})();
