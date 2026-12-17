// Gold fireworks behind the winners. Time-based trajectories keep the length
// of the display independent of frame rate and projector resolution.
export function celebrate(canvas) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ctx = canvas.getContext('2d');
  const scale = Math.min(window.devicePixelRatio, 1.5);
  const { clientWidth:w, clientHeight:h } = canvas;
  canvas.width = w * scale;
  canvas.height = h * scale;
  ctx.scale(scale,scale);
  ctx.globalCompositeOperation = 'lighter';
  const bursts = [[.14,.25,0],[.85,.28,.17],[.62,.11,1.04],[.25,.36,1.82],[.83,.2,2.37],[.12,.19,2.89]];
  const sparks = bursts.flatMap(([x,y,delay]) => Array.from({length:84}, (_,i) => {
    const angle = i * 2.4;
    const radius = h * (.07 + .18 * Math.random());
    return {
      x:x*w, y:y*h, dx:radius*Math.cos(angle), dy:radius*Math.sin(angle),
      start:delay + .06 * Math.random(), life:1.17 + .78 * Math.random()
    };
  }));
  const start = performance.now();
  function draw(now) {
    if (!canvas.isConnected || !canvas.clientWidth) return;
    ctx.clearRect(0,0,w,h);
    const t = (now - start) / 1000;
    if (t > 5) return;
    for (const spark of sparks) {
      const age = t - spark.start;
      if (age < 0 || age > spark.life) continue;
      const light = (1 - age / spark.life) * (.75 + .25 * Math.sin(spark.x + age * 35));
      const radius = 1 - Math.exp(-2.6 * age);
      const x = spark.x + spark.dx * radius, y = spark.y + spark.dy * radius + h * .057 * age * age;
      ctx.globalAlpha = light;
      ctx.fillStyle = '#fffbd6';
      ctx.fillRect(x,y,2,2);
      ctx.strokeStyle = '#ffb949';
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.lineTo(x - spark.dx * (1 - radius) * .24,y - spark.dy * (1 - radius) * .24 - h * .009 * age);
      ctx.stroke();
      ctx.globalAlpha = light * .14;
      ctx.fillStyle = '#ff9337';
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI*2);
      ctx.fill();
    }
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
}
