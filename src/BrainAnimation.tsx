import { useRef, useEffect } from "react";

export default function BrainAnimation() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const cx = cv.getContext("2d");
    if (!cx) return;

    const W = 800,
      H = 600;
    cv.width = W;
    cv.height = H;
    const BX = W / 2,
      BY = H / 2;

    const leftTracks: number[][] = [
      [-10, -150, -50, -150, -80, -120, -130, -120, -150, -100],
      [
        -10, -120, -30, -120, -50, -100, -50, -60, -90, -60, -110, -40, -160,
        -40,
      ],
      [-10, -90, -20, -90, -40, -70, -70, -70, -70, -20, -120, -20, -140, 0],
      [-10, -60, -40, -60, -60, -40, -60, 10, -90, 10, -110, 30, -170, 30],
      [
        -10, -30, -30, -30, -30, 0, -50, 0, -70, 20, -70, 60, -120, 60, -140,
        80,
      ],
      [-10, 10, -20, 10, -40, 30, -40, 80, -90, 80, -110, 100, -150, 100],
      [-10, 50, -30, 50, -50, 70, -50, 110, -80, 110, -100, 130, -130, 130],
      [-10, 90, -20, 90, -40, 110, -40, 140, -70, 140, -90, 160, -100, 160],
      [-10, 130, -30, 130, -50, 150, -70, 150],
      [-10, 160, -30, 160, -40, 170],
      [-90, -60, -90, -100, -110, -120],
      [-70, 20, -90, 20, -110, 0],
      [-50, 70, -70, 70, -70, 110],
      [-120, 60, -120, 20],
    ];

    const rightTracks = leftTracks.map((t) => {
      const r: number[] = [];
      for (let i = 0; i < t.length; i += 2) {
        r.push(-t[i]);
        r.push(t[i + 1]);
      }
      return r;
    });

    const allNodes: { x: number; y: number }[] = [];
    leftTracks.forEach((t) => {
      for (let i = 0; i < t.length; i += 2) {
        allNodes.push({ x: BX + t[i], y: BY + t[i + 1] });
        allNodes.push({ x: BX - t[i], y: BY + t[i + 1] });
      }
    });
    const glowNodes = allNodes.filter(
      (n) => Math.abs(n.x - BX) > 20 && Math.random() > 0.3,
    );

    const electrons = Array.from({ length: 60 }, () => ({
      x: BX + (Math.random() > 0.5 ? 1 : -1) * (20 + Math.random() * 150),
      y: BY + (Math.random() - 0.5) * 300,
      tx: 0,
      ty: 0,
      moving: false,
      pause: Math.random() * 20,
      speed: 4 + Math.random() * 4,
    }));

    function updateElectrons() {
      electrons.forEach((e) => {
        if (!e.moving) {
          if (e.pause > 0) {
            e.pause--;
            return;
          }
          const dirs: [number, number][] = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ];
          const d = dirs[Math.floor(Math.random() * dirs.length)];
          const dist = 20 + Math.random() * 40;
          e.tx = e.x + d[0] * dist;
          e.ty = e.y + d[1] * dist;
          const dx = Math.abs(e.tx - BX) / 180;
          const dy = (e.ty - BY) / 180;
          if (dx * dx + dy * dy < 1.2 && Math.abs(e.tx - BX) > 10) {
            e.moving = true;
          } else {
            e.pause = 10;
          }
        } else {
          const dx = e.tx - e.x,
            dy = e.ty - e.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < e.speed) {
            e.x = e.tx;
            e.y = e.ty;
            e.moving = false;
            e.pause = Math.random() * 30;
          } else {
            e.x += (dx / dist) * e.speed;
            e.y += (dy / dist) * e.speed;
          }
        }
      });
    }

    let time = 0;
    let frame: number;

    function draw() {
      const bg = cx!.createRadialGradient(BX, BY, 50, BX, BY, W);
      bg.addColorStop(0, "#151515");
      bg.addColorStop(1, "#000000");
      cx!.fillStyle = bg;
      cx!.fillRect(0, 0, W, H);

      cx!.font = "14px monospace";
      cx!.fillStyle = "rgba(255,255,255,0.25)";
      const bins = [
        {
          x: BX - 300,
          y: BY + 120,
          t: ["0100", "0110", "1001", "0101", "0100", "1101"],
        },
        { x: BX - 200, y: BY + 180, t: ["0100", "0110", "1001"] },
        { x: BX + 250, y: BY + 150, t: ["0110", "1001"] },
        {
          x: BX + 180,
          y: BY + 250,
          t: ["1010", "0110", "1001", "0101", "1110", "0011", "1010", "0100"],
        },
      ];
      bins.forEach((b) =>
        b.t.forEach((line, i) => cx!.fillText(line, b.x, b.y + i * 20)),
      );

      cx!.globalCompositeOperation = "screen";
      cx!.strokeStyle = "rgba(255,255,255,0.8)";
      cx!.lineWidth = 2.5;
      cx!.shadowColor = "#ffffff";
      cx!.shadowBlur = 10;
      cx!.lineCap = "round";
      cx!.lineJoin = "round";

      cx!.beginPath();
      cx!.moveTo(BX - 10, BY - 180);
      cx!.bezierCurveTo(
        BX - 80,
        BY - 190,
        BX - 140,
        BY - 160,
        BX - 170,
        BY - 110,
      );
      cx!.bezierCurveTo(
        BX - 200,
        BY - 50,
        BX - 210,
        BY + 20,
        BX - 190,
        BY + 90,
      );
      cx!.bezierCurveTo(
        BX - 170,
        BY + 150,
        BX - 120,
        BY + 190,
        BX - 60,
        BY + 200,
      );
      cx!.bezierCurveTo(
        BX - 30,
        BY + 205,
        BX - 10,
        BY + 190,
        BX - 10,
        BY + 180,
      );
      cx!.lineTo(BX - 10, BY - 180);
      cx!.moveTo(BX + 10, BY - 180);
      cx!.bezierCurveTo(
        BX + 80,
        BY - 190,
        BX + 140,
        BY - 160,
        BX + 170,
        BY - 110,
      );
      cx!.bezierCurveTo(
        BX + 200,
        BY - 50,
        BX + 210,
        BY + 20,
        BX + 190,
        BY + 90,
      );
      cx!.bezierCurveTo(
        BX + 170,
        BY + 150,
        BX + 120,
        BY + 190,
        BX + 60,
        BY + 200,
      );
      cx!.bezierCurveTo(
        BX + 30,
        BY + 205,
        BX + 10,
        BY + 190,
        BX + 10,
        BY + 180,
      );
      cx!.lineTo(BX + 10, BY - 180);
      cx!.stroke();

      cx!.beginPath();
      leftTracks.forEach((t) => {
        cx!.moveTo(BX + t[0], BY + t[1]);
        for (let i = 2; i < t.length; i += 2)
          cx!.lineTo(BX + t[i], BY + t[i + 1]);
      });
      rightTracks.forEach((t) => {
        cx!.moveTo(BX + t[0], BY + t[1]);
        for (let i = 2; i < t.length; i += 2)
          cx!.lineTo(BX + t[i], BY + t[i + 1]);
      });
      cx!.stroke();

      glowNodes.forEach((n, i) => {
        const pulse = 2.5 + 1.5 * Math.sin(time * 0.05 + i);
        cx!.beginPath();
        cx!.arc(n.x, n.y, pulse, 0, Math.PI * 2);
        cx!.fillStyle = "#fff";
        cx!.shadowBlur = 15;
        cx!.shadowColor = "#fff";
        cx!.fill();
        cx!.beginPath();
        cx!.arc(n.x, n.y, pulse * 0.5, 0, Math.PI * 2);
        cx!.fill();
      });

      updateElectrons();
      cx!.fillStyle = "#fff";
      cx!.shadowBlur = 15;
      cx!.shadowColor = "#fff";
      electrons.forEach((e) => {
        cx!.beginPath();
        cx!.arc(e.x, e.y, 2.5, 0, Math.PI * 2);
        cx!.fill();
      });

      cx!.globalCompositeOperation = "source-over";
      time++;
      frame = requestAnimationFrame(draw);
    }

    draw();
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: 267, height: 200, display: "block", margin: "0 auto" }}
    />
  );
}
