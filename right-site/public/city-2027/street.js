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
    line([[3, -32], [foot[0], foot[1]+4]], 2.5);
    line([[foot[0]-5, foot[1]+4], [foot[0]+6, foot[1]+4]], 3);
    const shoe = [[foot[0]-3, foot[1]], [foot[0]+7, foot[1]+1]];
    line(shoe, 7);
    line(shoe, 2.7, paper);
  }

  function bicycle(time) {
    const distance = (time * 120 + 402) % 1440;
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
    leg(phase, bob, "#1f513d");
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


  // A leftward stride covers 66 street units. The two feet share support
  // for a short time at heel strike and toe-off.
  const gaitScale = 1.1;
  const strideLength = 66;
  const support = .56;

  function step(phase, hip) {
    const stride = strideLength / gaitScale;
    let x, lift = 0, angle, pivot;
    if (phase <= support) {
      // +x cancels the torso's travel exactly. Roll about the contact
      // point, from the heel onto the sole, then up onto the toe.
      x = stride * (phase - support / 2);
      const strike = Math.max(0, 1 - phase / .085);
      const push = Math.max(0, 1 - (support - phase) / .12);
      angle = .22 * strike ** 2 - .5 * push ** 2;
      pivot = strike > 0 ? 3 : -7;
    } else {
      // Swing the foot through, matching the ground speed at both ends.
      const u = (phase - support) / (1 - support);
      const ease = u * u * (3 - 2 * u);
      x = stride * (phase - support / 2 - ease);
      lift = 8 * Math.sin(Math.PI * u) ** 2 * (1.3 - .6 * u);
      angle = -.5 + .72 * ease - .24 * Math.sin(turn * u);
      pivot = -7 + 10 * ease;
    }
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const ankle = [x + pivot * (1 - cos) + 4 * sin,
                   -lift - pivot * sin - 4 * cos];
    // Two rigid leg segments. Both knees bend toward the direction of travel.
    const dx = ankle[0] - hip[0], dy = ankle[1] - hip[1];
    const bend = Math.sqrt(Math.max(0, 20.7 ** 2 / (dx * dx + dy * dy) - .25));
    const knee = [hip[0] + dx * .5 - dy * bend, hip[1] + dy * .5 + dx * bend];
    return { ankle, knee, angle };
  }

  function walkingLeg(hip, pose, near) {
    const { knee, ankle, angle } = pose;
    line([hip, knee, ankle], 7.1, paper);
    line([hip, knee, ankle], 5.7, near ? ink : "#497560");
    pen.save();
    pen.translate(...ankle);
    pen.rotate(angle);
    shape("M-2.5 -1 L2.6 -1 L3 3 L-7 3 Q-9 1 -6 .6 Z", near ? ink : "#497560", 1.5);
    pen.restore();
  }

  function walkingArm(swing, near) {
    const shoulder = [near ? -3 : -5, -61];
    const upper = .09 + .60 * swing;
    const lower = -.39 + .53 * swing;
    const elbow = [shoulder[0] + 11.6 * Math.sin(upper), shoulder[1] + 11.6 * Math.cos(upper)];
    const wrist = [elbow[0] + 11 * Math.sin(lower), elbow[1] + 11 * Math.cos(lower)];
    line([shoulder, elbow, wrist], near ? 7.5 : 6);
    if (near) line([shoulder, elbow, wrist], 3.7, sage);
    oval(wrist[0] + Math.sin(lower), wrist[1] + Math.cos(lower), 2.6, 2.8, paper, 1.7);
  }

  function walker(time) {
    const distance = (time * 60 + 532) % 1360;
    const phase = (distance / strideLength) % 1;
    const rhythm = turn * (phase - .03);
    const bob = 1.6 * Math.cos(2 * rhythm);
    const hip = [0, -42.6 + bob];
    const swing = Math.cos(rhythm - .12);
    const front = step(phase, hip);
    const back = step((phase + .5) % 1, hip);

    pen.save();
    pen.translate(1280 - distance, 738);
    pen.scale(gaitScale, gaitScale);
    oval(0, 1, 24, 2.7, "rgba(16,63,48,.15)");
    walkingLeg(hip, back, false);
    walkingLeg(hip, front, true);
    pen.translate(0, bob);
    // The far arm is visible past the front of the coat at full stride.
    walkingArm(-swing, false);
    shape("M-9 -65 Q-5 -70 3 -66 Q8 -63 8 -53 L12 -34 Q2 -31 -13 -35 L-10 -52 Z", sage, 2.4);
    line([[-8,-59],[-9,-39]],1.2);
    // Keep the face and hair legible where the person passes the shop.
    oval(-4, -77, 12.5, 13, paper);
    oval(7, -79, 7, 7, paper);
    oval(7, -79, 5, 5, ink);
    shape("M-12 -79 Q-12 -85 -4 -85 Q6 -84 4 -74 L1 -69 L1 -66 L-6 -66 L-7 -70 Q-13 -69 -12 -74 L-15 -75 Z", paper, 1.9);
    shape("M-14 -81 Q-13 -89 -4 -88 Q5 -88 5 -78 L3 -70 L-3 -71 L-4 -77 Q-7 -77 -8 -82 Z", ink, 1.5);
    oval(-10,-77.7,1.1,1.1,ink);
    line([[-8,-67],[1,-66]],3,orange);
    // The satchel stays on the hip. The near arm opposes the near leg.
    const bagX = 8 + 1.4 * Math.cos(rhythm - .6);
    line([[-5,-64],[bagX,-44]],2.1);
    pen.save();
    pen.translate(bagX,-43);
    pen.rotate(.09 * swing);
    shape("M-6 -5 H6 L7 3 Q7 6 4 6 H-4 Q-7 6 -7 3 Z",orange,2);
    line([[-6,-3],[0,0],[6,-3]],1.5);
    pen.restore();
    walkingArm(swing, true);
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
    const ratio = Math.min(window.devicePixelRatio || 1, street.clientWidth <= 500 ? 3 : 2);
    canvas.width = Math.round(street.clientWidth * ratio);
    canvas.height = Math.round(street.clientHeight * ratio);
    paint();
  }

  function tick(now) {
    if (lastTick === null) lastTick = now;
    const delta = now - lastTick;
    if (delta >= 1000 / 60 - 1) {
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
