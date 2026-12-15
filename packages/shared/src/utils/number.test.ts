import { describe, expect, it } from 'vitest'
import * as shared from '../index'
import { clamp } from './number'

describe('clamp', () => {
  it('clamps values within [min, max]', () => {
    expect(clamp(5, 0, 10)).toBe(5)
    expect(clamp(-3, 0, 10)).toBe(0)
    expect(clamp(15, 0, 10)).toBe(10)
    expect(clamp(0, 0, 10)).toBe(0)
    expect(clamp(10, 0, 10)).toBe(10)
    expect(clamp(-5, -10, -2)).toBe(-5)
    expect(clamp(-20, -10, -2)).toBe(-10)
    expect(clamp(0.35, 0.1, 0.8)).toBe(0.35)
    expect(clamp(5, 3, 3)).toBe(3)
  })
})

describe('shared index re-export', () => {
  it('re-exports clamp', () => {
    expect(shared.clamp).toBe(clamp)
  })
})
