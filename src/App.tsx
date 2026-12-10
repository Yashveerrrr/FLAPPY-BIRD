import { useEffect, useRef, useState, useCallback } from "react";

const SOUND_FILES = {
  wing: "sounds/wing.wav",
  point: "sounds/point.wav",
  hit: "sounds/hit.wav",
  die: "sounds/die.wav",
  swoosh: "sounds/swoosh.wav",
} as const;
type SoundName = keyof typeof SOUND_FILES;

function makeSounds(): Record<SoundName, HTMLAudioElement> {
  const out = {} as Record<SoundName, HTMLAudioElement>;
  const base = import.meta.env.BASE_URL;
  (Object.keys(SOUND_FILES) as SoundName[]).forEach((k) => {
    const a = new Audio(base + SOUND_FILES[k]);
    a.preload = "auto";
    a.volume = 0.6;
    out[k] = a;
  });
  return out;
}

const SPRITE_FILES = {
  background: "sprites/background.png",
  base: "sprites/base.png",
  bird: "sprites/bird.png",
  birdUp: "sprites/yellowbird-upflap.png",
  birdMid: "sprites/yellowbird-midflap.png",
  birdDown: "sprites/yellowbird-downflap.png",
  pipe: "sprites/pipe.png",
  message: "sprites/message.png",
  gameover: "sprites/gameover.png",
  n0: "sprites/0.png",
  n1: "sprites/1.png",
  n2: "sprites/2.png",
  n3: "sprites/3.png",
  n4: "sprites/4.png",
  n5: "sprites/5.png",
  n6: "sprites/6.png",
  n7: "sprites/7.png",
  n8: "sprites/8.png",
  n9: "sprites/9.png",
} as const;
type SpriteName = keyof typeof SPRITE_FILES;

function loadSprites(): Record<SpriteName, HTMLImageElement> {
  const out = {} as Record<SpriteName, HTMLImageElement>;
  const base = import.meta.env.BASE_URL;
  (Object.keys(SPRITE_FILES) as SpriteName[]).forEach((k) => {
    const img = new Image();
    img.src = base + SPRITE_FILES[k];
    out[k] = img;
  });
  return out;
}

// Higher-resolution canvas (2x original) for crisper visuals
const SCALE = 2;
const WIDTH = 288 * SCALE;
const HEIGHT = 512 * SCALE;
const GROUND_Y = HEIGHT * 0.79;
const GRAVITY = 0.42;
const FLAP_VELOCITY = -8.0;
const MAX_FALL = 11;
const PIPE_GAP = 190 * SCALE;
const PIPE_SPACING = 240 * SCALE;
const PIPE_SPEED = 2.0 * SCALE;
const BIRD_X = WIDTH / 4;

type Pipe = {
  x: number;
  gapY: number;
  gap: number;
  scored: boolean;
};

type GameState = "ready" | "playing" | "dead";

const PIPE_GAP_MIN = 140 * SCALE;
const PIPE_GAP_MAX = 180 * SCALE;

function randomGap(prevGap: number | null): number {
  // Pick a gap size that is meaningfully different from the previous pipe.
  for (let i = 0; i < 6; i++) {
    const g = PIPE_GAP_MIN + Math.random() * (PIPE_GAP_MAX - PIPE_GAP_MIN);
    if (prevGap == null || Math.abs(g - prevGap) > 22 * SCALE) return g;
  }
  return PIPE_GAP_MIN + Math.random() * (PIPE_GAP_MAX - PIPE_GAP_MIN);
}

function randomGapY(gap: number, prevGapY: number | null): number {
  // Keep the gap fully on screen with breathing room top and bottom, then
  // ensure it sits at a noticeably different height than the previous pipe
  // so the player has to actually maneuver up and down.
  const minTop = HEIGHT * 0.10;
  const maxTop = GROUND_Y - gap - HEIGHT * 0.08;
  const span = Math.max(60, maxTop - minTop);
  for (let i = 0; i < 8; i++) {
    const y = minTop + Math.random() * span;
    if (prevGapY == null || Math.abs(y - prevGapY) > HEIGHT * 0.12) return y;
  }
  return minTop + Math.random() * span;
}

function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const soundsRef = useRef<Record<SoundName, HTMLAudioElement> | null>(null);
  const spritesRef = useRef<Record<SpriteName, HTMLImageElement> | null>(null);
  const mutedRef = useRef(false);
  const [muted, setMuted] = useState(false);

  if (soundsRef.current === null && typeof window !== "undefined") {
    soundsRef.current = makeSounds();
  }
  if (spritesRef.current === null && typeof window !== "undefined") {
    spritesRef.current = loadSprites();
  }

  const play = useCallback((name: SoundName) => {
    if (mutedRef.current) return;
    const s = soundsRef.current?.[name];
    if (!s) return;
    try {
      s.currentTime = 0;
      void s.play();
    } catch {}
  }, []);

  const stateRef = useRef<{
    bird: { y: number; vy: number; rot: number };
    pipes: Pipe[];
    groundOffset: number;
    state: GameState;
    score: number;
    flashAlpha: number;
    shake: number;
    particles: { x: number; y: number; vx: number; vy: number; life: number; rot: number; vrot: number; color: string; size: number }[];
  }>({
    bird: { y: HEIGHT / 2, vy: 0, rot: 0 },
    pipes: [],
    groundOffset: 0,
    state: "ready",
    score: 0,
    flashAlpha: 0,
    shake: 0,
    particles: [],
  });

  const [, forceRender] = useState(0);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => {
    const stored = typeof window !== "undefined" ? localStorage.getItem("flappy_best") : null;
    return stored ? Number(stored) : 0;
  });
  const [uiState, setUiState] = useState<GameState>("ready");

  const reset = useCallback(() => {
    const s = stateRef.current;
    const pipeImg = spritesRef.current?.pipe;
    const pipeH = pipeImg?.naturalHeight || 320;
    s.bird = { y: HEIGHT / 2, vy: 0, rot: 0 };
    s.pipes = [];
    s.shake = 0;
    s.particles = [];
    let prevGap: number | null = null;
    let prevGapY: number | null = null;
    for (let i = 0; i < 3; i++) {
      const gap = randomGap(prevGap);
      const gapY = randomGapY(gap, prevGapY);
      s.pipes.push({
        x: WIDTH + 40 + i * PIPE_SPACING,
        gapY,
        gap,
        scored: false,
      });
      prevGap = gap;
      prevGapY = gapY;
    }
    void pipeH;
    s.score = 0;
    s.flashAlpha = 0;
    s.state = "ready";
    setScore(0);
    setUiState("ready");
  }, []);

  const flap = useCallback(() => {
    const s = stateRef.current;
    if (s.state === "ready") {
      s.state = "playing";
      setUiState("playing");
    }
    if (s.state === "playing") {
      s.bird.vy = FLAP_VELOCITY;
      play("wing");
    } else if (s.state === "dead") {
      play("swoosh");
      reset();
    }
  }, [reset, play]);

  useEffect(() => {
    reset();
  }, [reset]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
        e.preventDefault();
        flap();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const sprites = spritesRef.current;
    if (!canvas || !sprites) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    let raf = 0;
    let last = performance.now();

    const getBirdSize = () => {
      const img = sprites.birdMid.complete && sprites.birdMid.naturalWidth
        ? sprites.birdMid
        : sprites.bird;
      return {
        w: (img.naturalWidth || 34) * SCALE,
        h: (img.naturalHeight || 24) * SCALE,
      };
    };
    const getPipeSize = () => {
      const img = sprites.pipe;
      return {
        w: (img.naturalWidth || 52) * SCALE,
        h: (img.naturalHeight || 320) * SCALE,
      };
    };
    const getBirdFrame = (state: GameState, vy: number) => {
      const frames = [sprites.birdUp, sprites.birdMid, sprites.birdDown];
      if (frames.some((f) => !f || !f.complete || f.naturalWidth === 0)) {
        return sprites.bird;
      }
      if (state === "ready") {
        const idx = Math.floor(performance.now() / 120) % 3;
        return frames[idx];
      }
      if (state === "playing") {
        if (vy < -3) return sprites.birdUp;
        if (vy < 3) return sprites.birdMid;
        return sprites.birdDown;
      }
      return sprites.birdDown;
    };

    const die = () => {
      const s = stateRef.current;
      if (s.state !== "playing") return;
      s.state = "dead";
      s.flashAlpha = 0.7;
      s.shake = 18;
      const colors = ["#fde68a", "#facc15", "#fbbf24", "#fff7d6", "#f59e0b"];
      for (let i = 0; i < 26; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 2 + Math.random() * 5;
        s.particles.push({
          x: BIRD_X,
          y: s.bird.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.5,
          life: 1,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.4,
          color: colors[Math.floor(Math.random() * colors.length)],
          size: (3 + Math.random() * 4) * SCALE,
        });
      }
      setUiState("dead");
      play("hit");
      window.setTimeout(() => play("die"), 280);
      setBest((prev) => {
        const next = Math.max(prev, s.score);
        if (next !== prev) {
          try {
            localStorage.setItem("flappy_best", String(next));
          } catch {}
        }
        return next;
      });
      forceRender((n) => n + 1);
    };

    const step = (dt: number) => {
      const s = stateRef.current;
      const bird = getBirdSize();
      const pipe = getPipeSize();

      if (s.state === "ready") {
        s.bird.y = HEIGHT / 2 + Math.sin(performance.now() / 250) * 6;
        s.bird.rot = 0;
        s.groundOffset = (s.groundOffset + PIPE_SPEED * dt) % 24;
        return;
      }

      if (s.state === "playing") {
        s.bird.vy = Math.min(MAX_FALL, s.bird.vy + GRAVITY * dt);
        s.bird.y += s.bird.vy * dt;
        s.bird.rot = Math.max(-0.5, Math.min(1.4, s.bird.vy / 9));
        s.groundOffset = (s.groundOffset + PIPE_SPEED * dt) % 24;

        for (const p of s.pipes) p.x -= PIPE_SPEED * dt;

        while (s.pipes.length && s.pipes[0].x + pipe.w < 0) s.pipes.shift();
        const lastPipe = s.pipes[s.pipes.length - 1];
        if (lastPipe && lastPipe.x < WIDTH - PIPE_SPACING) {
          const gap = randomGap(lastPipe.gap);
          s.pipes.push({
            x: lastPipe.x + PIPE_SPACING,
            gapY: randomGapY(gap, lastPipe.gapY),
            gap,
            scored: false,
          });
        }
        void pipe;

        for (const p of s.pipes) {
          if (!p.scored && p.x + pipe.w < BIRD_X) {
            p.scored = true;
            s.score += 1;
            setScore(s.score);
            play("point");
          }
        }

        // collisions (pad a bit for friendly hitbox)
        const bx = BIRD_X;
        const by = s.bird.y;
        const bw = bird.w * 0.82;
        const bh = bird.h * 0.82;
        const left = bx - bw / 2;
        const right = bx + bw / 2;
        const top = by - bh / 2;
        const bottom = by + bh / 2;

        if (bottom >= GROUND_Y) {
          s.bird.y = GROUND_Y - bh / 2;
          die();
        } else if (top <= 0) {
          s.bird.y = bh / 2;
          die();
        } else {
          for (const p of s.pipes) {
            if (right > p.x && left < p.x + pipe.w) {
              if (top < p.gapY || bottom > p.gapY + p.gap) {
                die();
                break;
              }
            }
          }
        }
      } else if (s.state === "dead") {
        s.bird.vy = Math.min(MAX_FALL, s.bird.vy + GRAVITY * dt);
        s.bird.y = Math.min(GROUND_Y - bird.h / 2, s.bird.y + s.bird.vy * dt);
        s.bird.rot = Math.min(1.5, s.bird.rot + 0.08 * dt);
        if (s.flashAlpha > 0) s.flashAlpha = Math.max(0, s.flashAlpha - 0.06 * dt);
      }
      if (s.shake > 0) s.shake = Math.max(0, s.shake - 0.9 * dt);

      if (s.particles.length) {
        for (const p of s.particles) {
          p.vy += 0.25 * dt;
          p.vx *= Math.pow(0.98, dt);
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.rot += p.vrot * dt;
          p.life -= 0.012 * dt;
        }
        s.particles = s.particles.filter((p) => p.life > 0 && p.y < HEIGHT + 20);
      }
    };

    const draw = () => {
      const s = stateRef.current;
      const bird = getBirdSize();
      const pipe = getPipeSize();

      ctx.save();
      if (s.shake > 0) {
        const sx = (Math.random() - 0.5) * 2 * s.shake;
        const sy = (Math.random() - 0.5) * 2 * s.shake;
        ctx.translate(sx, sy);
      }

      // background
      const bg = sprites.background;
      if (bg.complete && bg.naturalWidth > 0) {
        ctx.drawImage(bg, 0, 0, WIDTH, HEIGHT);
      } else {
        ctx.fillStyle = "#4ec0ca";
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
      }

      // pipes
      for (const p of s.pipes) {
        if (pipe.w > 0) {
          // upper pipe (flipped vertically). y = top of gap - pipeH
          ctx.save();
          ctx.translate(p.x + pipe.w / 2, p.gapY);
          ctx.scale(1, -1);
          ctx.drawImage(sprites.pipe, -pipe.w / 2, 0, pipe.w, pipe.h);
          ctx.restore();
          // lower pipe
          ctx.drawImage(sprites.pipe, p.x, p.gapY + p.gap, pipe.w, pipe.h);
        }
      }

      // base (ground), tiled
      const baseImg = sprites.base;
      if (baseImg.complete && baseImg.naturalWidth > 0) {
        const bw = baseImg.naturalWidth * SCALE;
        const bh = HEIGHT - GROUND_Y;
        let x = -s.groundOffset;
        while (x < WIDTH) {
          ctx.drawImage(baseImg, x, GROUND_Y, bw, bh);
          x += bw;
        }
      }

      // bird (animated wing)
      const birdImg = getBirdFrame(s.state, s.bird.vy);
      ctx.save();
      ctx.translate(BIRD_X, s.bird.y);
      ctx.rotate(s.bird.rot);
      ctx.drawImage(birdImg, -bird.w / 2, -bird.h / 2, bird.w, bird.h);
      ctx.restore();

      // score (only during/after play)
      if (s.state !== "ready") {
        drawScore(ctx, sprites, s.score, HEIGHT * 0.12);
      }

      // ready overlay = message sprite
      if (s.state === "ready") {
        const m = sprites.message;
        const messageY = HEIGHT * 0.12;
        if (m.complete && m.naturalWidth > 0) {
          const mw = m.naturalWidth * SCALE;
          const mh = m.naturalHeight * SCALE;
          ctx.drawImage(m, (WIDTH - mw) / 2, messageY, mw, mh);
        }
        // "by Yashveer" credit under the FlappyBird title
        ctx.save();
        ctx.font = `700 ${18 * SCALE}px system-ui, -apple-system, "Segoe UI", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 4 * SCALE;
        ctx.strokeStyle = "rgba(0,0,0,0.55)";
        ctx.fillStyle = "#ffffff";
        const credit = "by Yashveer";
        const cy = messageY + 70 * SCALE;
        ctx.strokeText(credit, WIDTH / 2, cy);
        ctx.fillText(credit, WIDTH / 2, cy);
        ctx.restore();
      }

      // particles (feather burst)
      for (const p of s.particles) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size, p.size * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;

      // flash
      if (s.flashAlpha > 0) {
        ctx.fillStyle = `rgba(255,255,255,${s.flashAlpha})`;
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
      }

      ctx.restore();
    };

    const loop = (now: number) => {
      const dt = Math.min(32, now - last) / (1000 / 60);
      last = now;
      step(dt);
      draw();
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [play]);

  return (
    <div
      className="w-full h-full flex items-center justify-center"
      style={{
        background: "#222",
        height: "100dvh",
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        flap();
      }}
    >
      <div
        style={{
          position: "relative",
          aspectRatio: `${WIDTH} / ${HEIGHT}`,
          height: "min(100dvh, 100vw * (640/360))",
          maxHeight: "100dvh",
          maxWidth: "100vw",
          boxShadow: "0 30px 60px rgba(0,0,0,0.45)",
          borderRadius: 12,
          overflow: "hidden",
          background: "#4ec0ca",
        }}
      >
        <button
          onClick={(e) => {
            e.stopPropagation();
            const next = !muted;
            mutedRef.current = next;
            setMuted(next);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          aria-label={muted ? "Unmute" : "Mute"}
          style={muteBtnStyle}
        >
          {muted ? "🔇" : "🔊"}
        </button>

        <canvas
          ref={canvasRef}
          width={WIDTH}
          height={HEIGHT}
          style={{
            width: "100%",
            height: "100%",
            display: "block",
            imageRendering: "pixelated",
          }}
        />

        {uiState === "dead" && (
          <Overlay>
            <GameOverImage />
            <div style={scoreCardStyle}>
              <Medal score={score} />
              <Row label="Score" value={score} />
              <Row label="Best" value={best} highlight={score >= best && score > 0} />
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                flap();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              style={btnStyle}
            >
              Play Again
            </button>
            <div style={subStyle}>or press Space</div>
            <div style={thanksStyle}>
              Thanks for playing!
              <br />
              ~Yashveer
            </div>
          </Overlay>
        )}
      </div>
    </div>
  );
}

function GameOverImage() {
  const base = import.meta.env.BASE_URL;
  return (
    <img
      src={base + "sprites/gameover.png"}
      alt="Game Over"
      style={{ imageRendering: "pixelated", width: "60%", maxWidth: 220, marginBottom: 8 }}
    />
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
        background: "rgba(0,0,0,0.25)",
        color: "white",
        textShadow: "0 2px 0 rgba(0,0,0,0.5)",
        padding: 16,
        textAlign: "center",
      }}
    >
      {children}
    </div>
  );
}

type MedalTier = { name: string; min: number; ring: string; ringDark: string; face: string; faceDark: string; sheen: string };

const MEDALS: MedalTier[] = [
  { name: "Platinum", min: 30, ring: "#e8f6ff", ringDark: "#9fc8e0", face: "#cfe7f5", faceDark: "#7aa9c2", sheen: "#ffffff" },
  { name: "Gold",     min: 20, ring: "#ffd96b", ringDark: "#b8852a", face: "#ffce4a", faceDark: "#a87212", sheen: "#fff4c2" },
  { name: "Silver",   min: 10, ring: "#e7eaef", ringDark: "#8a92a0", face: "#cfd4dd", faceDark: "#6b7383", sheen: "#ffffff" },
  { name: "Bronze",   min: 5,  ring: "#e7a96e", ringDark: "#7a4818", face: "#cd8146", faceDark: "#5a3611", sheen: "#ffd5a8" },
];

function Medal({ score }: { score: number }) {
  const tier = MEDALS.find((m) => score >= m.min);
  if (!tier) {
    return (
      <div style={{ fontSize: 13, opacity: 0.85, marginBottom: 2 }}>
        Score 5+ to earn a medal
      </div>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, marginBottom: 4 }}>
      <svg width="68" height="68" viewBox="0 0 68 68" style={{ filter: "drop-shadow(0 4px 6px rgba(0,0,0,0.4))" }}>
        <defs>
          <radialGradient id={`m-face-${tier.name}`} cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor={tier.sheen} stopOpacity="0.9" />
            <stop offset="55%" stopColor={tier.face} />
            <stop offset="100%" stopColor={tier.faceDark} />
          </radialGradient>
          <linearGradient id={`m-ring-${tier.name}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={tier.ring} />
            <stop offset="100%" stopColor={tier.ringDark} />
          </linearGradient>
        </defs>
        <circle cx="34" cy="34" r="30" fill={`url(#m-ring-${tier.name})`} stroke="rgba(0,0,0,0.45)" strokeWidth="1.5" />
        <circle cx="34" cy="34" r="22" fill={`url(#m-face-${tier.name})`} stroke="rgba(0,0,0,0.25)" strokeWidth="1" />
        <ellipse cx="28" cy="26" rx="8" ry="5" fill="rgba(255,255,255,0.5)" />
        <text x="34" y="40" textAnchor="middle" fontSize="14" fontWeight="800" fill="rgba(0,0,0,0.55)" fontFamily="system-ui, -apple-system, sans-serif">
          {score}
        </text>
      </svg>
      <div style={{ fontSize: 14, fontWeight: 700, letterSpacing: 1, color: tier.ring }}>
        {tier.name.toUpperCase()}
      </div>
    </div>
  );
}

function Row({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", width: 170, fontSize: 18 }}>
      <span>{label}</span>
      <span style={{ color: highlight ? "#ffe45e" : "white", fontWeight: 700 }}>{value}</span>
    </div>
  );
}

function drawScore(
  ctx: CanvasRenderingContext2D,
  sprites: Record<SpriteName, HTMLImageElement>,
  score: number,
  y: number,
) {
  const digits = String(score).split("");
  const imgs = digits.map((d) => sprites[("n" + d) as SpriteName]);
  if (imgs.some((i) => !i || !i.complete || i.naturalWidth === 0)) return;
  const total = imgs.reduce((sum, i) => sum + i.naturalWidth * SCALE, 0);
  let x = (WIDTH - total) / 2;
  for (const img of imgs) {
    const w = img.naturalWidth * SCALE;
    const h = img.naturalHeight * SCALE;
    ctx.drawImage(img, x, y, w, h);
    x += w;
  }
}

const subStyle: React.CSSProperties = {
  fontSize: 14,
  opacity: 0.95,
};

const thanksStyle: React.CSSProperties = {
  marginTop: 14,
  fontSize: 17,
  lineHeight: 1.45,
  textAlign: "center",
  color: "#000000",
  textShadow: "0 1px 0 rgba(255,255,255,0.55)",
  fontWeight: 900,
  letterSpacing: 0.3,
  maxWidth: 280,
  background: "rgba(255,255,255,0.85)",
  padding: "8px 14px",
  borderRadius: 10,
  border: "2px solid rgba(0,0,0,0.35)",
};

const scoreCardStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.15)",
  border: "2px solid rgba(255,255,255,0.4)",
  borderRadius: 12,
  padding: "12px 16px",
  display: "flex",
  flexDirection: "column",
  gap: 6,
  marginTop: 4,
};

const muteBtnStyle: React.CSSProperties = {
  position: "absolute",
  top: 10,
  right: 10,
  zIndex: 10,
  width: 34,
  height: 34,
  borderRadius: 17,
  border: "2px solid rgba(255,255,255,0.6)",
  background: "rgba(0,0,0,0.35)",
  color: "white",
  fontSize: 16,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  padding: 0,
  lineHeight: 1,
};

const btnStyle: React.CSSProperties = {
  marginTop: 12,
  padding: "10px 22px",
  fontSize: 16,
  fontWeight: 700,
  color: "#3a8e2c",
  background: "#fff3a8",
  border: "3px solid #3a8e2c",
  borderRadius: 10,
  cursor: "pointer",
  boxShadow: "0 4px 0 #1a5018",
};

export default App;
