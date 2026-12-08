import { describe, expect, it } from 'vitest';
import { cssHeight, fillsCell, gridRows, heightPx } from '../src/size';

describe('heightPx', () => {
  it('reads pixel heights and leaves other CSS lengths alone', () => {
    expect(heightPx(500)).toBe(500);
    expect(heightPx('500')).toBe(500);
    expect(heightPx(' 640px ')).toBe(640);
    expect(heightPx('60vh')).toBeUndefined();
    expect(heightPx(0)).toBeUndefined();
    expect(heightPx(undefined)).toBeUndefined();
  });
});

describe('cssHeight', () => {
  it('passes CSS lengths through and defaults to 420 px', () => {
    expect(cssHeight(500)).toBe('500px');
    expect(cssHeight('500')).toBe('500px');
    expect(cssHeight('calc(100vh - 200px)')).toBe('calc(100vh - 200px)');
    expect(cssHeight(undefined)).toBe('420px');
    expect(cssHeight('  ')).toBe('420px');
  });
});

describe('gridRows', () => {
  it('turns a pixel height into whole 56 px rows with 8 px gaps', () => {
    // 7 rows = 7 × 64 − 8 = 440 px, the smallest that holds the default 420 px.
    expect(gridRows(undefined, false)).toBe(7);
    expect(gridRows(1000, false)).toBe(16);
    expect(gridRows(440, false)).toBe(7);
    expect(gridRows(441, false)).toBe(8);
  });

  it('makes room for the title', () => {
    expect(gridRows(420, true)).toBe(8);
  });

  it('never asks for fewer than 4 rows', () => {
    expect(gridRows(100, false)).toBe(4);
  });

  it('asks for auto rows when the height is not in pixels', () => {
    expect(gridRows('70vh', false)).toBe('auto');
  });
});

describe('fillsCell', () => {
  it('fills a panel, and a grid cell with a fixed number of rows', () => {
    expect(fillsCell('panel', undefined)).toBe(true);
    expect(fillsCell('grid', 7)).toBe(true);
    expect(fillsCell('grid', 'auto')).toBe(false);
    expect(fillsCell(undefined, 7)).toBe(false);
    expect(fillsCell('masonry', 7)).toBe(false);
  });
});
