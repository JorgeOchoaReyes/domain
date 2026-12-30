/**
 * Keeping the office smooth on whatever computer it's on. When frames run
 * slow, the picture is drawn a little coarser — a change you hardly see, made
 * in one frame — and finer again once there's room. Only when that isn't
 * enough is a whole quality level dropped (which you do see).
 */
export const FINEST = 1;
export const COARSEST = 0.7;
const STEP = 0.1;
/** Frames looked at before deciding. */
export const LOOK = 60;
/** Slower than this (ms a frame, about 50 fps) is too slow… */
const SLOW = 20;
/** …and this is as good as a 60 Hz screen gets. */
const SMOOTH = 17.6;
/** Good looks in a row before trying a finer picture. */
const PATIENCE = 6;

export class Pace {
  /** How finely it's drawn: a share of the quality's own resolution. */
  scale = FINEST;
  private times: number[] = [];
  private good = 0;
  private slow = 0;
  /** The finest that held up here: not tried past again until the quality changes. */
  private ceiling = FINEST;
  private raised = false;

  /** A frame took this long. What to change now, if anything. */
  frame(ms: number): "scale" | "drop" | null {
    // A hidden tab, or something loading: not how fast this computer draws.
    if (ms > 250) return null;
    this.times.push(ms);
    if (this.times.length < LOOK) return null;
    const median = this.times.sort((a, b) => a - b)[LOOK >> 1];
    this.times = [];
    if (median > SLOW) {
      this.good = 0;
      // Finer was too much: remember that, so it doesn't go back and forth.
      if (this.raised) this.ceiling = Math.max(COARSEST, round(this.scale - STEP));
      this.raised = false;
      if (this.scale > COARSEST) {
        this.scale = Math.max(COARSEST, round(this.scale - STEP));
        return "scale";
      }
      return ++this.slow >= 4 ? "drop" : null;
    }
    this.slow = 0;
    this.good = median <= SMOOTH ? this.good + 1 : 0;
    if (this.good < PATIENCE) return null;
    this.good = 0;
    this.raised = false;
    if (this.scale >= this.ceiling) return null;
    this.scale = Math.min(this.ceiling, round(this.scale + STEP));
    this.raised = true;
    return "scale";
  }

  /** Another quality level (or graphics card): start over. */
  reset(): void {
    this.scale = this.ceiling = FINEST;
    this.times = [];
    this.good = this.slow = 0;
    this.raised = false;
  }
}

const round = (n: number) => Math.round(n * 100) / 100;
