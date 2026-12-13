import { describe, expect, it } from 'vitest';
import { Inertia, VelocityTracker, pinchStep, wheelToAction } from '../src/core/gestures';

describe('wheelToAction', () => {
  it('vertical wheel zooms: scrolling up zooms in', () => {
    const up = wheelToAction(0, -100, 0, false, false);
    const down = wheelToAction(0, 100, 0, false, false);
    expect(up).toMatchObject({ kind: 'zoom' });
    expect((up as { factor: number }).factor).toBeGreaterThan(1);
    expect((down as { factor: number }).factor).toBeLessThan(1);
  });

  it('horizontal swipe and shift+wheel pan', () => {
    expect(wheelToAction(50, 5, 0, false, false)).toEqual({ kind: 'pan', dx: -50 });
    expect(wheelToAction(0, 30, 0, false, true)).toEqual({ kind: 'pan', dx: -30 });
  });

  it('treats line and page delta modes as bigger steps', () => {
    const px = wheelToAction(0, 3, 0, false, false) as { factor: number };
    const lines = wheelToAction(0, 3, 1, false, false) as { factor: number };
    expect(lines.factor).toBeLessThan(px.factor);
  });

  it('ctrl+wheel (trackpad pinch) is more sensitive', () => {
    const plain = wheelToAction(0, -10, 0, false, false) as { factor: number };
    const pinch = wheelToAction(0, -10, 0, true, false) as { factor: number };
    expect(pinch.factor).toBeGreaterThan(plain.factor);
  });

  it('caps a single huge wheel event', () => {
    const a = wheelToAction(0, -100000, 0, false, false) as { factor: number };
    expect(a.factor).toBeCloseTo(Math.E, 9);
  });

  it('ignores an empty event', () => {
    expect(wheelToAction(0, 0, 0, false, false)).toBeNull();
  });
});

describe('pinchStep', () => {
  it('spreading fingers zooms in around their midpoint', () => {
    const s = pinchStep({ x: 100, y: 0 }, { x: 200, y: 0 }, { x: 50, y: 0 }, { x: 250, y: 0 });
    expect(s.factor).toBe(2);
    expect(s.anchorX).toBe(150);
    expect(s.dx).toBe(0);
  });

  it('moving both fingers sideways pans', () => {
    const s = pinchStep({ x: 100, y: 0 }, { x: 200, y: 0 }, { x: 130, y: 0 }, { x: 230, y: 0 });
    expect(s.factor).toBe(1);
    expect(s.dx).toBe(30);
  });

  it('a vertical pinch does not zoom time, and tiny distances do not explode', () => {
    const vertical = pinchStep({ x: 100, y: 0 }, { x: 100, y: 100 }, { x: 100, y: -50 }, { x: 100, y: 150 });
    expect(vertical.factor).toBe(1);
    const tiny = pinchStep({ x: 100, y: 0 }, { x: 101, y: 0 }, { x: 100, y: 0 }, { x: 103, y: 0 });
    expect(tiny.factor).toBe(1);
  });
});

describe('VelocityTracker', () => {
  it('measures px/ms over the last 100 ms only', () => {
    const v = new VelocityTracker();
    v.add(0, 0); // too old by the time we ask
    v.add(200, 0);
    v.add(250, 50);
    expect(v.velocity(260)).toBe(1);
  });

  it('is 0 with fewer than two samples', () => {
    const v = new VelocityTracker();
    v.add(0, 0);
    expect(v.velocity(10)).toBe(0);
  });
});

describe('Inertia', () => {
  it('decays to a stop and travels a bounded distance', () => {
    const i = new Inertia();
    i.start(2);
    let total = 0;
    let frames = 0;
    while (i.active && frames < 1000) {
      total += i.step(16);
      frames++;
    }
    expect(i.active).toBe(false);
    expect(frames).toBeLessThan(200);
    expect(total).toBeGreaterThan(300);
    expect(total).toBeLessThan(2 * 325 + 50); // v * time constant
  });

  it('a slow release does not fling, a crazy one is capped', () => {
    const i = new Inertia();
    i.start(0.05);
    expect(i.active).toBe(false);
    i.start(100);
    expect(i.step(10)).toBe(Inertia.MAX_SPEED * 10);
  });

  it('stop() halts immediately', () => {
    const i = new Inertia();
    i.start(-3);
    i.stop();
    expect(i.step(16)).toBe(0);
  });
});
