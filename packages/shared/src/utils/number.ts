/** 将数值限制在 [min, max] 闭区间内。 */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
