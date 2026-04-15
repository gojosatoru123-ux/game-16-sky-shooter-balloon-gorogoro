import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Play, RotateCcw, Trophy, AlertCircle, Cloud, Volume2, VolumeX, Bomb, Zap, Sparkles, Gauge, Maximize, Minimize } from 'lucide-react';
import { Balloon, Projectile, BalloonColor, BALLOON_COLORS, COLOR_MAP, PowerUpType, Particle, ScorePopup, Difficulty, Shockwave } from './types';
import { soundManager } from './sounds';

// Constants
const BALLOON_RADIUS = 20;
const GRID_ROWS = 14;
const GRID_COLS = 10;
const CANVAS_WIDTH = GRID_COLS * BALLOON_RADIUS * 2 + BALLOON_RADIUS;
const CANVAS_HEIGHT = 650;
const SHOOTER_Y = CANVAS_HEIGHT - 60;
const PROJECTILE_SPEED = 14;

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gameState, setGameState] = useState<'start' | 'playing' | 'gameover' | 'won'>('start');
  const [score, setScore] = useState(0);
  const [shotsFired, setShotsFired] = useState(0);
  const [combo, setCombo] = useState(0);
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [powerUps, setPowerUps] = useState<Record<PowerUpType, number>>({ bomb: 1, lightning: 1 });
  const [activePowerUp, setActivePowerUp] = useState<PowerUpType | null>(null);
  const [grid, setGrid] = useState<(Balloon | null)[][]>([]);
  const [currentProjectile, setCurrentProjectile] = useState<Projectile | null>(null);
  const [nextColor, setNextColor] = useState<BalloonColor>(BALLOON_COLORS[0]);
  const [readyColor, setReadyColor] = useState<BalloonColor>(BALLOON_COLORS[1]);
  const [mousePos, setMousePos] = useState({ x: CANVAS_WIDTH / 2, y: SHOOTER_Y });
  const [recoil, setRecoil] = useState(0);
  
  // Refs for game loop to avoid stale closures
  const gridRef = useRef<(Balloon | null)[][]>([]);
  const projectileRef = useRef<Projectile | null>(null);
  const poppingRef = useRef<(Balloon & { startTime: number })[]>([]);
  const scoreRef = useRef(0);
  const shotsRef = useRef(0);
  const lastPowerUpScoreRef = useRef(0);
  const particlesRef = useRef<Particle[]>([]);
  const popupsRef = useRef<ScorePopup[]>([]);
  const shockwavesRef = useRef<Shockwave[]>([]);
  const shakeRef = useRef(0);
  const recoilRef = useRef(0);
  const comboRef = useRef(0);
  const lastPopTimeRef = useRef(0);
  const difficultyRef = useRef<Difficulty>('medium');

  // Initialize Grid
  const initGrid = useCallback((selectedDifficulty?: Difficulty) => {
    const activeDifficulty = selectedDifficulty || difficulty;
    setDifficulty(activeDifficulty);
    difficultyRef.current = activeDifficulty;

    const initialRows = activeDifficulty === 'easy' ? 4 : activeDifficulty === 'medium' ? 5 : 7;
    const newGrid: (Balloon | null)[][] = [];
    
    for (let r = 0; r < GRID_ROWS; r++) {
      const row: (Balloon | null)[] = [];
      for (let c = 0; c < GRID_COLS; c++) {
        if (r < initialRows) {
          row.push({
            id: `${r}-${c}-${Math.random()}`,
            row: r,
            col: c,
            color: BALLOON_COLORS[Math.floor(Math.random() * BALLOON_COLORS.length)],
            isPopping: false,
            popProgress: 0,
          });
        } else {
          row.push(null);
        }
      }
      newGrid.push(row);
    }
    setGrid(newGrid);
    gridRef.current = newGrid;
    setScore(0);
    scoreRef.current = 0;
    lastPowerUpScoreRef.current = 0;
    setShotsFired(0);
    shotsRef.current = 0;
    setPowerUps({ bomb: 1, lightning: 1 });
    setActivePowerUp(null);
    setCombo(0);
    comboRef.current = 0;
    particlesRef.current = [];
    popupsRef.current = [];
    shockwavesRef.current = [];
    shakeRef.current = 0;
    recoilRef.current = 0;
    setReadyColor(BALLOON_COLORS[Math.floor(Math.random() * BALLOON_COLORS.length)]);
    setNextColor(BALLOON_COLORS[Math.floor(Math.random() * BALLOON_COLORS.length)]);
    setGameState('playing');
    
    // Request fullscreen on mobile when starting
    if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)) {
      // We also call this directly in the onClick handlers to ensure user gesture context
      toggleFullscreen(true);
    }
  }, [difficulty]);

  const toggleFullscreen = (force?: boolean) => {
    const shouldEnter = force !== undefined ? force : !document.fullscreenElement;
    
    try {
      if (shouldEnter) {
        const element = document.documentElement;
        if (element.requestFullscreen) {
          element.requestFullscreen().catch((err) => console.log("Fullscreen error:", err));
        } else if ((element as any).webkitRequestFullscreen) {
          (element as any).webkitRequestFullscreen();
        } else if ((element as any).msRequestFullscreen) {
          (element as any).msRequestFullscreen();
        }
      } else {
        if (document.exitFullscreen) {
          document.exitFullscreen();
        } else if ((document as any).webkitExitFullscreen) {
          (document as any).webkitExitFullscreen();
        } else if ((document as any).msExitFullscreen) {
          (document as any).msExitFullscreen();
        }
      }
    } catch (e) {
      console.log("Fullscreen API error", e);
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, []);

  // Hex Math
  const getBalloonPos = (row: number, col: number) => {
    const x = col * BALLOON_RADIUS * 2 + BALLOON_RADIUS + (row % 2 === 1 ? BALLOON_RADIUS : 0);
    const y = row * BALLOON_RADIUS * 1.75 + BALLOON_RADIUS;
    return { x, y };
  };

  // Logic: Find Clusters
  const getCluster = (row: number, col: number, color: BalloonColor, currentGrid: (Balloon | null)[][]) => {
    const cluster: { row: number, col: number }[] = [];
    const visited = new Set<string>();
    const queue = [{ row, col }];
    visited.add(`${row},${col}`);

    while (queue.length > 0) {
      const { row: r, col: c } = queue.shift()!;
      cluster.push({ row: r, col: c });

      // Neighbors in hex grid
      const neighbors = [
        { r, c: c - 1 }, { r, c: c + 1 },
        { r: r - 1, c: r % 2 === 0 ? c - 1 : c }, { r: r - 1, c: r % 2 === 0 ? c : c + 1 },
        { r: r + 1, c: r % 2 === 0 ? c - 1 : c }, { r: r + 1, c: r % 2 === 0 ? c : c + 1 },
      ];

      for (const n of neighbors) {
        if (n.r >= 0 && n.r < GRID_ROWS && n.c >= 0 && n.c < GRID_COLS) {
          const neighbor = currentGrid[n.r][n.c];
          if (neighbor && neighbor.color === color && !visited.has(`${n.r},${n.c}`)) {
            visited.add(`${n.r},${n.c}`);
            queue.push({ row: n.r, col: n.c });
          }
        }
      }
    }
    return cluster;
  };

  // Logic: Find Floating Balloons
  const findFloating = (currentGrid: (Balloon | null)[][]) => {
    const connectedToTop = new Set<string>();
    const queue: { row: number, col: number }[] = [];

    for (let c = 0; c < GRID_COLS; c++) {
      if (currentGrid[0][c]) {
        connectedToTop.add(`0,${c}`);
        queue.push({ row: 0, col: c });
      }
    }

    while (queue.length > 0) {
      const { row: r, col: c } = queue.shift()!;
      const neighbors = [
        { r, c: c - 1 }, { r, c: c + 1 },
        { r: r - 1, c: r % 2 === 0 ? c - 1 : c }, { r: r - 1, c: r % 2 === 0 ? c : c + 1 },
        { r: r + 1, c: r % 2 === 0 ? c - 1 : c }, { r: r + 1, c: r % 2 === 0 ? c : c + 1 },
      ];

      for (const n of neighbors) {
        if (n.r >= 0 && n.r < GRID_ROWS && n.c >= 0 && n.c < GRID_COLS) {
          if (currentGrid[n.r][n.c] && !connectedToTop.has(`${n.r},${n.c}`)) {
            connectedToTop.add(`${n.r},${n.c}`);
            queue.push({ row: n.r, col: n.c });
          }
        }
      }
    }

    const floating: { row: number, col: number }[] = [];
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        if (currentGrid[r][c] && !connectedToTop.has(`${r},${c}`)) {
          floating.push({ row: r, col: c });
        }
      }
    }
    return floating;
  };

  // Handle Collision
  const handleCollision = (proj: Projectile & { powerUp?: PowerUpType | null }) => {
    let bestSpot = { row: -1, col: -1, dist: Infinity };
    
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        if (!gridRef.current[r][c]) {
          const { x, y } = getBalloonPos(r, c);
          const d = Math.sqrt((proj.x - x) ** 2 + (proj.y - y) ** 2);
          if (d < bestSpot.dist) {
            bestSpot = { row: r, col: c, dist: d };
          }
        }
      }
    }

    if (bestSpot.row === -1) return;

    const now = Date.now();
    const targetRow = bestSpot.row;
    const targetCol = bestSpot.col;
    const { x: hitX, y: hitY } = getBalloonPos(targetRow, targetCol);

    const newGrid = [...gridRef.current.map(r => [...r])];
    
    // Add shockwave
    shockwavesRef.current.push({
      id: Math.random().toString(),
      x: hitX,
      y: hitY,
      startTime: now,
      color: proj.powerUp ? (proj.powerUp === 'bomb' ? '#333' : '#FFD700') : COLOR_MAP[proj.color]
    });

    // Normal placement if no powerup
    if (!proj.powerUp) {
      newGrid[targetRow][targetCol] = {
        id: `${targetRow}-${targetCol}-${Math.random()}`,
        row: targetRow,
        col: targetCol,
        color: proj.color,
        isPopping: false,
        popProgress: 0,
      };
    }

    let cluster: { row: number, col: number }[] = [];

    if (proj.powerUp === 'bomb') {
      shakeRef.current = 15;
      // Clear radius
      for (let r = targetRow - 2; r <= targetRow + 2; r++) {
        for (let c = targetCol - 2; c <= targetCol + 2; c++) {
          if (r >= 0 && r < GRID_ROWS && c >= 0 && c < GRID_COLS) {
            const b = newGrid[r][c];
            if (b) cluster.push({ row: r, col: c });
          }
        }
      }
    } else if (proj.powerUp === 'lightning') {
      shakeRef.current = 10;
      // Clear column
      for (let r = 0; r < GRID_ROWS; r++) {
        const b = newGrid[r][targetCol];
        if (b) cluster.push({ row: r, col: targetCol });
      }
    } else {
      cluster = getCluster(targetRow, targetCol, proj.color, newGrid);
    }

    if (cluster.length >= 3 || proj.powerUp) {
      if (soundEnabled) soundManager.playPop();
      
      // Combo logic
      const timeSinceLastPop = now - lastPopTimeRef.current;
      if (timeSinceLastPop < 1500) {
        comboRef.current += 1;
      } else {
        comboRef.current = 1;
      }
      lastPopTimeRef.current = now;
      setCombo(comboRef.current);

      cluster.forEach(p => {
        const b = newGrid[p.row][p.col];
        if (b) {
          poppingRef.current.push({ ...b, startTime: now });
          // Create particles
          const { x, y } = getBalloonPos(p.row, p.col);
          for (let i = 0; i < 6; i++) {
            particlesRef.current.push({
              id: Math.random().toString(),
              x, y,
              vx: (Math.random() - 0.5) * 8,
              vy: (Math.random() - 0.5) * 8,
              color: COLOR_MAP[b.color],
              size: Math.random() * 4 + 2,
              startTime: now,
              life: 500
            });
          }
        }
        newGrid[p.row][p.col] = null;
      });
      
      const floating = findFloating(newGrid);
      floating.forEach(p => {
        const b = newGrid[p.row][p.col];
        if (b) {
          poppingRef.current.push({ ...b, startTime: now });
          const { x, y } = getBalloonPos(p.row, p.col);
          for (let i = 0; i < 4; i++) {
            particlesRef.current.push({
              id: Math.random().toString(),
              x, y,
              vx: (Math.random() - 0.5) * 5,
              vy: (Math.random() - 0.5) * 5,
              color: COLOR_MAP[b.color],
              size: Math.random() * 3 + 1,
              startTime: now,
              life: 400
            });
          }
        }
        newGrid[p.row][p.col] = null;
      });

      const basePoints = cluster.length * 10 + floating.length * 20;
      const points = basePoints * comboRef.current;
      scoreRef.current += points;
      setScore(scoreRef.current);

      // Add score popup
      const { x, y } = getBalloonPos(targetRow, targetCol);
      popupsRef.current.push({
        id: Math.random().toString(),
        x, y,
        score: points,
        startTime: now
      });

      // Check for new powerup
      if (scoreRef.current - lastPowerUpScoreRef.current >= 500) {
        lastPowerUpScoreRef.current = Math.floor(scoreRef.current / 500) * 500;
        const type: PowerUpType = Math.random() > 0.5 ? 'bomb' : 'lightning';
        setPowerUps(prev => ({ ...prev, [type]: prev[type] + 1 }));
      }
    } else {
      // Reset combo on miss/non-pop
      comboRef.current = 0;
      setCombo(0);
    }

    // New Row Mechanic
    shotsRef.current += 1;
    setShotsFired(shotsRef.current);
    
    const shotsThreshold = difficultyRef.current === 'easy' ? 8 : difficultyRef.current === 'medium' ? 6 : 4;
    
    if (shotsRef.current % shotsThreshold === 0) {
      for (let r = GRID_ROWS - 1; r > 0; r--) {
        newGrid[r] = newGrid[r - 1].map(b => b ? { ...b, row: r } : null);
      }
      newGrid[0] = Array(GRID_COLS).fill(null).map((_, c) => ({
        id: `0-${c}-${Math.random()}`,
        row: 0,
        col: c,
        color: BALLOON_COLORS[Math.floor(Math.random() * BALLOON_COLORS.length)],
        isPopping: false,
        popProgress: 0,
      }));
    }

    setGrid(newGrid);
    gridRef.current = newGrid;
    setCurrentProjectile(null);
    projectileRef.current = null;

    if (newGrid[GRID_ROWS - 1].some(b => b !== null)) {
      if (soundEnabled) soundManager.playGameOver();
      setGameState('gameover');
    }
    
    if (newGrid.every(row => row.every(b => b === null))) {
      if (soundEnabled) soundManager.playWin();
      setGameState('won');
    }
  };

  // Shoot
  const shoot = () => {
    if (currentProjectile || gameState !== 'playing') return;

    let angle = Math.atan2(mousePos.y - SHOOTER_Y, mousePos.x - CANVAS_WIDTH / 2);
    
    // Clamp angle to always shoot upwards and prevent purely horizontal shots
    if (angle >= 0 && angle < Math.PI / 2) angle = -0.1;
    if (angle >= Math.PI / 2) angle = -Math.PI + 0.1;
    if (angle > -0.1) angle = -0.1;
    if (angle < -Math.PI + 0.1) angle = -Math.PI + 0.1;

    const vx = Math.cos(angle) * PROJECTILE_SPEED;
    const vy = Math.sin(angle) * PROJECTILE_SPEED;

    const newProj: Projectile & { powerUp?: PowerUpType | null } = {
      x: CANVAS_WIDTH / 2,
      y: SHOOTER_Y,
      vx,
      vy,
      color: readyColor,
      active: true,
      powerUp: activePowerUp
    };

    if (soundEnabled) soundManager.playShoot();
    recoilRef.current = 15;
    setRecoil(15);
    setTimeout(() => setRecoil(0), 100);
    setCurrentProjectile(newProj);
    projectileRef.current = newProj;

    if (activePowerUp) {
      setPowerUps(prev => ({ ...prev, [activePowerUp]: prev[activePowerUp] - 1 }));
      setActivePowerUp(null);
    } else {
      setReadyColor(nextColor);
      setNextColor(BALLOON_COLORS[Math.floor(Math.random() * BALLOON_COLORS.length)]);
    }
  };

  // Game Loop
  useEffect(() => {
    if (gameState !== 'playing') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;

    const render = () => {
      ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      const now = Date.now();

      // Draw Play Area Boundaries
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(2, CANVAS_HEIGHT);
      ctx.lineTo(2, 2);
      ctx.lineTo(CANVAS_WIDTH - 2, 2);
      ctx.lineTo(CANVAS_WIDTH - 2, CANVAS_HEIGHT);
      ctx.stroke();

      // Apply Screen Shake
      ctx.save();
      if (shakeRef.current > 0) {
        const sx = (Math.random() - 0.5) * shakeRef.current;
        const sy = (Math.random() - 0.5) * shakeRef.current;
        ctx.translate(sx, sy);
        shakeRef.current *= 0.9;
        if (shakeRef.current < 0.1) shakeRef.current = 0;
      }

      // Draw Trajectory Line
      if (!projectileRef.current) {
        let angle = Math.atan2(mousePos.y - SHOOTER_Y, mousePos.x - CANVAS_WIDTH / 2);
        
        // Clamp angle for trajectory line
        if (angle >= 0 && angle < Math.PI / 2) angle = -0.1;
        if (angle >= Math.PI / 2) angle = -Math.PI + 0.1;
        if (angle > -0.1) angle = -0.1;
        if (angle < -Math.PI + 0.1) angle = -Math.PI + 0.1;

        let tx = CANVAS_WIDTH / 2;
        let ty = SHOOTER_Y;
        let tvx = Math.cos(angle) * 8;
        let tvy = Math.sin(angle) * 8;

        const dotColor = activePowerUp ? (activePowerUp === 'bomb' ? '#333' : '#FFD700') : COLOR_MAP[readyColor];
        ctx.fillStyle = dotColor;
        
        for (let i = 0; i < 40; i++) {
          tx += tvx;
          ty += tvy;
          
          // Wall bounce
          if (tx < BALLOON_RADIUS) {
            tx = BALLOON_RADIUS;
            tvx *= -1;
          } else if (tx > CANVAS_WIDTH - BALLOON_RADIUS) {
            tx = CANVAS_WIDTH - BALLOON_RADIUS;
            tvx *= -1;
          }
          
          if (ty < 0) break;
          
          let hit = false;
          for (let r = 0; r < GRID_ROWS; r++) {
            for (let c = 0; c < GRID_COLS; c++) {
              if (gridRef.current[r][c]) {
                const { x, y } = getBalloonPos(r, c);
                const dist = Math.sqrt((tx - x) ** 2 + (ty - y) ** 2);
                if (dist < BALLOON_RADIUS * 1.8) { hit = true; break; }
              }
            }
            if (hit) break;
          }

          if (hit) {
            // Draw target indicator
            ctx.beginPath();
            ctx.arc(tx, ty, 5, 0, Math.PI * 2);
            ctx.strokeStyle = dotColor;
            ctx.lineWidth = 2;
            ctx.stroke();
            break;
          }

          // Draw animated dots
          const offset = (now / 50) % 20;
          if ((i * 10 + offset) % 20 < 10) {
            ctx.beginPath();
            ctx.arc(tx, ty, 2, 0, Math.PI * 2);
            ctx.globalAlpha = 0.3;
            ctx.fill();
            ctx.globalAlpha = 1;
          }
        }
      }

      // Draw Particles
      particlesRef.current = particlesRef.current.filter(p => {
        const elapsed = now - p.startTime;
        const progress = elapsed / p.life;
        if (progress >= 1) return false;

        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.2; // Gravity

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - progress), 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = 1 - progress;
        ctx.fill();
        ctx.globalAlpha = 1;
        return true;
      });

      // Draw Score Popups
      popupsRef.current = popupsRef.current.filter(p => {
        const elapsed = now - p.startTime;
        const progress = elapsed / 1000;
        if (progress >= 1) return false;

        ctx.fillStyle = `rgba(74, 74, 74, ${1 - progress})`;
        ctx.font = `bold ${16 + progress * 10}px Helvetica Neue`;
        ctx.textAlign = 'center';
        ctx.fillText(`+${p.score}`, p.x, p.y - progress * 50);
        return true;
      });

      // Draw Shockwaves
      shockwavesRef.current = shockwavesRef.current.filter(s => {
        const elapsed = now - s.startTime;
        const progress = elapsed / 600;
        if (progress >= 1) return false;

        ctx.beginPath();
        ctx.arc(s.x, s.y, progress * 100, 0, Math.PI * 2);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 4 * (1 - progress);
        ctx.globalAlpha = 1 - progress;
        ctx.stroke();
        ctx.globalAlpha = 1;
        return true;
      });

      // Draw Grid
      gridRef.current.forEach((row, r) => {
        row.forEach((balloon, c) => {
          if (balloon) {
            const { x, y } = getBalloonPos(r, c);
            ctx.beginPath();
            ctx.arc(x, y, BALLOON_RADIUS - 2, 0, Math.PI * 2);
            ctx.fillStyle = COLOR_MAP[balloon.color];
            ctx.fill();
            ctx.beginPath();
            ctx.arc(x - 5, y - 5, 5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
            ctx.fill();
          }
        });
      });

      // Draw Popping Animations
      poppingRef.current = poppingRef.current.filter(p => {
        const elapsed = now - p.startTime;
        const progress = elapsed / 300;
        if (progress >= 1) return false;

        const { x, y } = getBalloonPos(p.row, p.col);
        ctx.beginPath();
        ctx.arc(x, y, (BALLOON_RADIUS - 2) * (1 + progress * 0.5), 0, Math.PI * 2);
        ctx.fillStyle = COLOR_MAP[p.color];
        ctx.globalAlpha = 1 - progress;
        ctx.fill();
        ctx.globalAlpha = 1;
        return true;
      });

      // Update & Draw Projectile
      if (projectileRef.current) {
        const p = projectileRef.current as Projectile & { powerUp?: PowerUpType | null };
        p.x += p.vx;
        p.y += p.vy;

        if (p.x < BALLOON_RADIUS) {
          p.x = BALLOON_RADIUS;
          p.vx *= -1;
        } else if (p.x > CANVAS_WIDTH - BALLOON_RADIUS) {
          p.x = CANVAS_WIDTH - BALLOON_RADIUS;
          p.vx *= -1;
        }

        if (p.y < BALLOON_RADIUS) {
          handleCollision(p);
        } else {
          let collided = false;
          for (let r = 0; r < GRID_ROWS; r++) {
            for (let c = 0; c < GRID_COLS; c++) {
              const b = gridRef.current[r][c];
              if (b) {
                const { x, y } = getBalloonPos(r, c);
                const dist = Math.sqrt((p.x - x) ** 2 + (p.y - y) ** 2);
                if (dist < BALLOON_RADIUS * 1.8) {
                  collided = true;
                  break;
                }
              }
            }
            if (collided) break;
          }

          if (collided) {
            handleCollision(p);
          } else {
            ctx.beginPath();
            ctx.arc(p.x, p.y, BALLOON_RADIUS - 2, 0, Math.PI * 2);
            ctx.fillStyle = p.powerUp ? (p.powerUp === 'bomb' ? '#333' : '#FFD700') : COLOR_MAP[p.color];
            ctx.fill();
            
            if (p.powerUp) {
              ctx.fillStyle = 'white';
              ctx.font = 'bold 14px sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(p.powerUp === 'bomb' ? 'B' : 'L', p.x, p.y);
            } else {
              ctx.beginPath();
              ctx.arc(p.x - 5, p.y - 5, 5, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
              ctx.fill();
            }
          }
        }
      }

      ctx.beginPath();
      ctx.arc(CANVAS_WIDTH - 40, CANVAS_HEIGHT - 40, BALLOON_RADIUS - 5, 0, Math.PI * 2);
      ctx.fillStyle = COLOR_MAP[nextColor];
      ctx.fill();
      ctx.fillStyle = '#8E8E8E';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('NEXT', CANVAS_WIDTH - 40, CANVAS_HEIGHT - 10);

      animationFrameId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(animationFrameId);
  }, [gameState, mousePos, nextColor, readyColor]);

  const handleMouseMove = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    
    let clientX, clientY;
    if ('touches' in e) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
      // Prevent scrolling while aiming
      if (e.cancelable) e.preventDefault();
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }

    setMousePos({
      x: (clientX - rect.left) * (CANVAS_WIDTH / rect.width),
      y: (clientY - rect.top) * (CANVAS_HEIGHT / rect.height),
    });
  };

  return (
    <div className="h-screen w-screen relative flex items-center justify-center p-4 overflow-hidden select-text">
      <div className="sky-bg" />
      
      {/* Background Clouds */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <motion.div 
          animate={{ x: [0, 50, 0] }} 
          transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
          className="absolute top-[10%] left-[5%] w-[200px] h-[60px] bg-white rounded-full opacity-60" 
        />
        <motion.div 
          animate={{ x: [0, -40, 0] }} 
          transition={{ duration: 15, repeat: Infinity, ease: "linear" }}
          className="absolute top-[25%] right-[10%] w-[150px] h-[45px] bg-white rounded-full opacity-60" 
        />
        <motion.div 
          animate={{ x: [0, 30, 0] }} 
          transition={{ duration: 25, repeat: Infinity, ease: "linear" }}
          className="absolute bottom-[20%] left-[15%] w-[180px] h-[55px] bg-white rounded-full opacity-60" 
        />
      </div>

      <div className="relative z-10 flex flex-col lg:grid lg:grid-cols-[200px_1fr_200px] gap-3 lg:gap-4 w-full max-w-[1200px] h-full max-h-screen lg:max-h-[700px]">
        {/* Top Stats (Mobile Only) */}
        <div className="lg:hidden flex gap-2 w-full overflow-x-auto no-scrollbar pb-1">
          <div className="glass-card p-2 flex-1 min-w-[80px] flex flex-col items-center justify-center">
            <div className="text-[8px] uppercase font-bold text-[#888] select-text">Score</div>
            <div className="text-sm font-bold select-text">{score.toLocaleString()}</div>
          </div>
          <div className="glass-card p-2 flex-1 min-w-[80px] flex flex-col items-center justify-center">
            <div className="text-[8px] uppercase font-bold text-[#888] select-text">Combo</div>
            <div className="text-sm font-bold text-[#ff8e8e] select-text">x{combo}</div>
          </div>
          <div className="glass-card p-2 flex-1 min-w-[80px] flex flex-col items-center justify-center">
            <div className="text-[8px] uppercase font-bold text-[#888] select-text">Next</div>
            <div className="w-6 h-6 rounded-full" style={{ backgroundColor: COLOR_MAP[nextColor] }} />
          </div>
        </div>

        {/* Left Sidebar (Desktop Only) */}
        <motion.div 
          initial={{ x: -100, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          className="hidden lg:flex flex-col gap-6"
        >
          <motion.div className="glass-card p-4">
            <div className="stat-label">Difficulty</div>
            <div className="flex items-center gap-2">
              <Gauge size={16} className="text-[#888]" />
              <div className="stat-value capitalize text-lg">{difficulty}</div>
            </div>
          </motion.div>

          <motion.div className="glass-card p-4">
            <div className="stat-label">Current Score</div>
            <div className="stat-value text-2xl">{score.toLocaleString()}</div>
          </motion.div>
          
          <motion.div className="glass-card p-4">
            <div className="stat-label">Shots Fired</div>
            <div className="stat-value text-2xl">{shotsFired}</div>
            <div className="mt-2 h-2 w-full bg-black/5 rounded-full overflow-hidden">
              <motion.div 
                className="h-full bg-[#8ecaff]" 
                animate={{ width: `${(shotsFired % (difficulty === 'easy' ? 8 : difficulty === 'medium' ? 6 : 4)) * (100 / (difficulty === 'easy' ? 8 : difficulty === 'medium' ? 6 : 4))}%` }}
              />
            </div>
            <p className="text-[10px] mt-1 text-[#888] uppercase tracking-wider font-bold select-text">New row in {(difficulty === 'easy' ? 8 : difficulty === 'medium' ? 6 : 4) - (shotsFired % (difficulty === 'easy' ? 8 : difficulty === 'medium' ? 6 : 4))} shots</p>
          </motion.div>

          <motion.div className="mt-auto flex flex-col gap-2">
            <button 
              onClick={() => setSoundEnabled(!soundEnabled)} 
              className="btn-secondary flex items-center justify-center gap-2 py-2 text-sm"
            >
              {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
              {soundEnabled ? 'Sound On' : 'Sound Off'}
            </button>
            <button onClick={() => initGrid()} className="btn-primary py-2 text-sm">Restart</button>
          </motion.div>
        </motion.div>

        {/* Main Game Board */}
        <div className="glass-card relative flex-1 overflow-hidden flex flex-col items-center justify-start pt-4 lg:justify-center p-1 lg:p-4">
          <div className="relative origin-top scale-[0.6] min-[380px]:scale-[0.7] sm:scale-[0.85] md:scale-100" style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }}>
            <canvas
              ref={canvasRef}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              onMouseMove={handleMouseMove}
              onTouchMove={handleMouseMove}
              onTouchStart={(e) => {
                handleMouseMove(e);
              }}
              onTouchEnd={() => {
                shoot();
              }}
              onClick={shoot}
              className="cursor-crosshair block touch-none"
              aria-label="Sky Burst Game Board"
              role="img"
            />

            {/* DOM Shooter Overlay */}
            <div className="absolute inset-0 pointer-events-none">
              <motion.div 
                className="absolute"
                style={{ 
                  left: CANVAS_WIDTH / 2, 
                  top: SHOOTER_Y,
                }}
                animate={{ 
                  rotate: Math.atan2(mousePos.y - SHOOTER_Y, mousePos.x - CANVAS_WIDTH / 2) * (180 / Math.PI),
                }}
                transition={{ type: 'spring', stiffness: 300, damping: 20 }}
              >
                <motion.div 
                  className="relative"
                  animate={{ x: recoil > 0 ? -15 : 0 }}
                  transition={{ type: 'spring', stiffness: 500, damping: 15 }}
                >
                  {/* Cannon Body */}
                  <div 
                    className="w-[50px] h-[28px] bg-[#4a4a4a] rounded-lg -translate-y-1/2 shadow-lg" 
                    style={{ transformOrigin: '0 50%' }}
                  />
                  
                  {/* Ready Balloon */}
                  {!projectileRef.current && (
                    <motion.div 
                      key={activePowerUp || readyColor}
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 w-[34px] h-[34px] rounded-full shadow-xl flex items-center justify-center border-2 border-white/20"
                      style={{ backgroundColor: activePowerUp ? (activePowerUp === 'bomb' ? '#333' : '#FFD700') : COLOR_MAP[readyColor] }}
                    >
                      {activePowerUp && (
                        <span className="text-white text-[14px] font-black">
                          {activePowerUp === 'bomb' ? 'B' : 'L'}
                        </span>
                      )}
                      <div className="absolute top-1.5 left-2.5 w-2.5 h-2.5 bg-white/40 rounded-full" />
                    </motion.div>
                  )}
                </motion.div>
              </motion.div>
            </div>
          </div>

          <AnimatePresence>
            {gameState === 'start' && (
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 bg-white/40 backdrop-blur-md flex flex-col items-center justify-center p-4 text-center"
              >
                <div className="w-16 h-16 bg-white/80 rounded-2xl flex items-center justify-center mb-4 shadow-sm">
                  <Play size={32} fill="#4a4a4a" className="text-[#4a4a4a]" />
                </div>
                <h1 className="text-2xl font-bold mb-1 select-text">Sky Burst</h1>
                <p className="text-[#8E8E8E] mb-4 max-w-[240px] text-sm select-text">Match 3 or more balloons of the same color to clear the sky!</p>
                
                <div className="flex gap-2 mb-6">
                  {(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => (
                    <button
                      key={d}
                      onClick={() => setDifficulty(d)}
                      className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all ${
                        difficulty === d 
                          ? 'bg-[#4a4a4a] text-white shadow-md' 
                          : 'bg-white/50 text-[#888] hover:bg-white/80'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>

                <button 
                  onClick={() => {
                    toggleFullscreen(true);
                    initGrid();
                  }}
                  className="px-6 py-3 bg-[#4a4a4a] text-white rounded-xl font-bold shadow-lg hover:opacity-90 transition-all active:scale-95 text-sm"
                >
                  Start Game
                </button>
              </motion.div>
            )}

            {gameState === 'gameover' && (
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="absolute inset-0 bg-white/60 backdrop-blur-md flex flex-col items-center justify-center p-4 text-center"
              >
                <div className="w-16 h-16 bg-red-50 rounded-2xl flex items-center justify-center mb-4 text-red-400 shadow-sm">
                  <AlertCircle size={32} />
                </div>
                <h2 className="text-2xl font-bold mb-1 select-text">Game Over</h2>
                <p className="text-[#8E8E8E] mb-1 text-sm select-text">The balloons reached the bottom!</p>
                <p className="text-lg font-bold mb-6 select-text">Final Score: {score}</p>
                <button 
                  onClick={() => {
                    toggleFullscreen(true);
                    initGrid();
                  }}
                  className="px-6 py-3 bg-[#4a4a4a] text-white rounded-xl font-bold shadow-lg hover:opacity-90 transition-all active:scale-95 text-sm"
                >
                  Try Again
                </button>
              </motion.div>
            )}

            {gameState === 'won' && (
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="absolute inset-0 bg-white/60 backdrop-blur-md flex flex-col items-center justify-center p-4 text-center"
              >
                <div className="w-16 h-16 bg-yellow-50 rounded-2xl flex items-center justify-center mb-4 text-yellow-500 shadow-sm">
                  <Trophy size={32} />
                </div>
                <h2 className="text-2xl font-bold mb-1 select-text">Sky Cleared!</h2>
                <p className="text-[#8E8E8E] mb-1 text-sm select-text">You popped them all!</p>
                <p className="text-lg font-bold mb-6 select-text">Final Score: {score}</p>
                <button 
                  onClick={() => {
                    toggleFullscreen(true);
                    initGrid();
                  }}
                  className="px-6 py-3 bg-[#4a4a4a] text-white rounded-xl font-bold shadow-lg hover:opacity-90 transition-all active:scale-95 text-sm"
                >
                  Play Again
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Right Sidebar (Desktop) / Bottom Controls (Mobile) */}
        <motion.div 
          initial={{ x: 100, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          className="flex lg:flex-col gap-3 lg:gap-4"
        >
          {/* Desktop Only Stats */}
          <motion.div className="hidden lg:block glass-card p-4">
            <div className="stat-label">Up Next</div>
            <div className="flex justify-center py-2">
              <motion.div 
                key={nextColor}
                initial={{ scale: 0, rotate: -180 }}
                animate={{ scale: 1, rotate: 0 }}
                className="w-12 h-12 rounded-full shadow-inner relative"
                style={{ backgroundColor: COLOR_MAP[nextColor] }}
              >
                <div className="absolute top-1.5 left-2 w-3 h-3 bg-white/40 rounded-full" />
              </motion.div>
            </div>
            <div className="text-center text-[10px] text-[#888] uppercase tracking-wider font-bold">Tap to Swap</div>
          </motion.div>

          <motion.div className="hidden lg:block glass-card p-4">
            <div className="stat-label">Combo</div>
            <div className="flex items-center gap-2">
              <motion.div 
                key={combo}
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="stat-value text-[#ff8e8e] text-2xl"
              >
                x{combo}
              </motion.div>
              {combo > 1 && (
                <motion.div 
                  initial={{ scale: 0 }} 
                  animate={{ scale: [1, 1.2, 1] }} 
                  className="bg-[#ff8e8e] text-white text-[8px] font-bold px-1.5 py-0.5 rounded-full"
                >
                  HOT!
                </motion.div>
              )}
            </div>
          </motion.div>

          <motion.div className="hidden lg:block glass-card p-4">
            <div className="stat-label">Level</div>
            <div className="stat-value text-2xl">{Math.floor(score / 1000) + 1}</div>
          </motion.div>

          {/* Powerups (Visible on both, but different layout) */}
          <motion.div className="glass-card p-3 lg:p-4 flex-1 lg:mt-auto">
            <div className="stat-label hidden lg:block">Powerups</div>
            <div className="flex lg:grid lg:grid-cols-2 gap-2 mt-0 lg:mt-2 h-full lg:h-auto items-center justify-around lg:justify-start">
              <button 
                onClick={() => powerUps.bomb > 0 && setActivePowerUp(activePowerUp === 'bomb' ? null : 'bomb')}
                className={`w-12 h-12 lg:w-auto lg:aspect-square rounded-xl flex flex-col items-center justify-center transition-all ${
                  powerUps.bomb > 0 ? 'bg-black/5 hover:bg-black/10 cursor-pointer' : 'bg-black/5 grayscale opacity-50 cursor-not-allowed'
                } ${activePowerUp === 'bomb' ? 'ring-2 ring-black bg-black/10' : ''}`}
              >
                <Bomb size={16} className={activePowerUp === 'bomb' ? 'text-black' : 'text-[#888]'} />
                <span className="text-[10px] font-bold mt-1 select-text">{powerUps.bomb}</span>
              </button>
              <button 
                onClick={() => powerUps.lightning > 0 && setActivePowerUp(activePowerUp === 'lightning' ? null : 'lightning')}
                className={`w-12 h-12 lg:w-auto lg:aspect-square rounded-xl flex flex-col items-center justify-center transition-all ${
                  powerUps.lightning > 0 ? 'bg-black/5 hover:bg-black/10 cursor-pointer' : 'bg-black/5 grayscale opacity-50 cursor-not-allowed'
                } ${activePowerUp === 'lightning' ? 'ring-2 ring-black bg-black/10' : ''}`}
              >
                <Zap size={16} className={activePowerUp === 'lightning' ? 'text-black' : 'text-[#888]'} />
                <span className="text-[10px] font-bold mt-1 select-text">{powerUps.lightning}</span>
              </button>
              
              {/* Mobile Only Restart/Sound */}
              <button onClick={() => initGrid()} className="lg:hidden w-12 h-12 bg-black/5 rounded-xl flex items-center justify-center">
                <RotateCcw size={16} className="text-[#888]" />
              </button>
              <button onClick={() => setSoundEnabled(!soundEnabled)} className="lg:hidden w-12 h-12 bg-black/5 rounded-xl flex items-center justify-center">
                {soundEnabled ? <Volume2 size={16} className="text-[#888]" /> : <VolumeX size={16} className="text-[#888]" />}
              </button>
              <button onClick={() => toggleFullscreen()} className="lg:hidden w-12 h-12 bg-black/5 rounded-xl flex items-center justify-center">
                {isFullscreen ? <Minimize size={16} className="text-[#888]" /> : <Maximize size={16} className="text-[#888]" />}
              </button>
            </div>
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}
