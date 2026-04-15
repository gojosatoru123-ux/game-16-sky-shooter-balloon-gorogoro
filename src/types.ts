export type BalloonColor = 'red' | 'blue' | 'green' | 'yellow' | 'purple' | 'orange';

export interface Balloon {
  id: string;
  row: number;
  col: number;
  color: BalloonColor;
  isPopping: boolean;
  popProgress: number; // 0 to 1
}

export interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: BalloonColor;
  active: boolean;
}

export type PowerUpType = 'bomb' | 'lightning';

export interface ScorePopup {
  id: string;
  x: number;
  y: number;
  score: number;
  startTime: number;
}

export interface Particle {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  startTime: number;
  life: number;
}

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface Shockwave {
  id: string;
  x: number;
  y: number;
  startTime: number;
  color: string;
}

export interface GameState {
  grid: (Balloon | null)[][];
  score: number;
  currentProjectile: Projectile | null;
  nextColor: BalloonColor;
  readyColor: BalloonColor;
  isGameOver: boolean;
  isWon: boolean;
  powerUps: Record<PowerUpType, number>;
  activePowerUp: PowerUpType | null;
}

export const BALLOON_COLORS: BalloonColor[] = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'];

export const COLOR_MAP: Record<BalloonColor, string> = {
  red: '#ff8e8e',
  blue: '#8ecaff',
  green: '#a2e3c4',
  yellow: '#ffe6a2',
  purple: '#d4b3ff',
  orange: '#ffb38e',
};
