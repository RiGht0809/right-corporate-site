(() => {
  const street = document.querySelector(".street");
  const canvas = street.querySelector("canvas");
  const control = document.querySelector(".motion-control");
  const context = canvas.getContext("2d");
  if (!context) return;

  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const atlas = new Image();
  const silhouettes = document.createElement("canvas");
  const cellWidth = 280;
  const cellHeight = 256;
  const spriteHeight = 236;
  const horizon = 350;
  const originalContactY = 512;

  // Image-space ground contacts. The photograph gives a 93px seated rider at (658, 512).
  // Standing adults are slightly taller at that same depth. Everyone uses one horizon.
  const rider = { row: 2, from: [-145, 660.555], to: [959, 456.315], initialX: 658, referenceHeight: 93, duration: 10.0, cycle: .84 };
  const farWalker = { row: 1, from: [-85, 547], to: [889, 390], initialX: 458, referenceHeight: 108, duration: 33, cycle: 1.08 };
  const nearWalker = { row: 0, from: [1340, 788], to: [-135, 541], initialX: 353, referenceHeight: 102, duration: 24, cycle: 1.13 };

  // Between the road and the lens are two narrow poles and the corner building.
  // The near zebra crossing is in front of them.
  const road = new Path2D();
  road.rect(-500, -500, 2400, 1800);
  road.moveTo(786, 185);
  road.lineTo(802, 185);
  road.lineTo(797, 549);
  road.lineTo(777, 565);
  road.closePath();
  road.moveTo(813, 290);
  road.lineTo(819, 290);
  road.lineTo(814, 527);
  road.lineTo(808, 532);
  road.closePath();
  road.moveTo(875, -50);
  road.lineTo(1500, -50);
  road.lineTo(1500, 744);
  road.lineTo(856, 578);
  road.lineTo(852, 410);
  road.closePath();

  function poseAt(route, elapsed) {
    const [startX, startY] = route.from;
    const [endX, endY] = route.to;
    const startDepth = startY - horizon;
    const endDepth = endY - horizon;
    const distance = (route.initialX - startX) / (endX - startX);
    // Equal time in the street corresponds to shorter image distances toward the horizon.
    const initialTime = distance * endDepth / (startDepth + distance * (endDepth - startDepth));
    const time = (initialTime + elapsed / route.duration) % 1;
    const fraction = time * startDepth / (endDepth + time * (startDepth - endDepth));
    const y = startY + (endY - startY) * fraction;
    return {
      x: startX + (endX - startX) * fraction,
      y,
      height: route.referenceHeight * (y - horizon) / (originalContactY - horizon),
      frame: Math.floor(elapsed * 4 / route.cycle) % 4,
      direction: Math.sign(endX - startX),
      route,
    };
  }

  function drawFrame(sheet, pose) {
    context.drawImage(sheet, pose.frame * cellWidth, pose.route.row * cellHeight,
      cellWidth, cellHeight, -140, -246, cellWidth, cellHeight);
  }

  function drawActor(pose) {
    context.save();
    if (pose.route !== nearWalker) context.clip(road, "evenodd");
    context.translate(pose.x, pose.y);
    const scale = pose.height / spriteHeight;
    context.scale(scale, scale);
    context.save();
    // In the photograph all shadows fall to the left, including when a person faces left.
    context.transform(pose.direction * .68, .012 * pose.direction, .64, -.075, 0, 0);
    context.globalAlpha = .44;
    drawFrame(silhouettes, pose);
    context.restore();
    context.scale(pose.direction, 1);
    drawFrame(atlas, pose);
    context.restore();
  }

  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let seconds = 0;
  let previous = null;
  let frameRequest = 0;
  let paused = preference.matches;
  let visible = true;

  function paint() {
    if (!width || !height) return;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    const fit = Math.max(width / 1200, height / 800);
    context.scale(pixelRatio, pixelRatio);
    context.translate((width - 1200 * fit) * .58, (height - 800 * fit) * .5);
    context.scale(fit, fit);
    const actors = [farWalker, rider, nearWalker].map((route) => poseAt(route, seconds));
    actors.sort((first, second) => first.y - second.y).forEach(drawActor);
  }

  function resize() {
    width = street.clientWidth;
    height = street.clientHeight;
    pixelRatio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    paint();
  }

  function tick(time) {
    frameRequest = 0;
    if (previous !== null) seconds += Math.min((time - previous) / 1000, .1);
    previous = time;
    paint();
    syncPlayback();
  }

  function syncPlayback() {
    if (!paused && visible && !document.hidden) {
      if (!frameRequest) frameRequest = requestAnimationFrame(tick);
    } else {
      cancelAnimationFrame(frameRequest);
      frameRequest = 0;
      previous = null;
    }
  }

  function setPaused(value) {
    paused = value;
    control.textContent = paused ? "動きを再生" : "動きを止める";
    syncPlayback();
  }

  atlas.onload = () => {
    silhouettes.width = atlas.width;
    silhouettes.height = atlas.height;
    const ink = silhouettes.getContext("2d");
    ink.drawImage(atlas, 0, 0);
    ink.globalCompositeOperation = "source-in";
    ink.fillStyle = "#17162d";
    ink.fillRect(0, 0, atlas.width, atlas.height);

    resize();
    new ResizeObserver(resize).observe(street);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncPlayback();
    }).observe(street);
    preference.addEventListener("change", (event) => setPaused(event.matches));
    control.addEventListener("click", () => setPaused(!paused));
    document.addEventListener("visibilitychange", syncPlayback);
    control.hidden = false;
    setPaused(paused);
  };
  atlas.src = "/city-2027/media/street-cast.webp";
})();
