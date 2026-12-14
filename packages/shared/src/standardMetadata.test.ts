import { describe, expect, it } from 'vitest'
import {
  checkCcsCodeFormat,
  checkIcsCodeFormat,
  isPublishAfterImplement,
  isRealDate,
  normalizeCcsCode,
  normalizeIcsCode,
  parseStandardDate,
  validateDateParts,
} from './standardMetadata'

describe('standardMetadata 日期与分类号工具', () => {
  it('严格校验真实日历日期（含闰年与大小月）', () => {
    expect(isRealDate('2026-10-01')).toBe(true)
    expect(isRealDate('2024-02-29')).toBe(true)
    expect(isRealDate('2000-02-29')).toBe(true)
    expect(isRealDate('1900-02-29')).toBe(false)
    expect(isRealDate('2025-02-29')).toBe(false)
    expect(isRealDate('2026-02-30')).toBe(false)
    expect(isRealDate('2026-04-31')).toBe(false)
    expect(isRealDate('2026-13-01')).toBe(false)
    expect(isRealDate('2026-1-1')).toBe(false)
    expect(isRealDate('2026/10/01')).toBe(false)
  })

  it('解析标准日期、空值与历史非标准日期并给出规范化建议', () => {
    expect(parseStandardDate('')).toEqual({ kind: 'empty' })
    expect(parseStandardDate('   ')).toEqual({ kind: 'empty' })
    expect(parseStandardDate('2026-10-01')).toEqual({
      kind: 'iso',
      year: '2026',
      month: '10',
      day: '01',
      value: '2026-10-01',
    })
    expect(parseStandardDate('2026/10/1')).toEqual({
      kind: 'legacy',
      raw: '2026/10/1',
      suggested: { year: '2026', month: '10', day: '01', value: '2026-10-01' },
    })
    expect(parseStandardDate('2026.5.9')).toEqual({
      kind: 'legacy',
      raw: '2026.5.9',
      suggested: { year: '2026', month: '05', day: '09', value: '2026-05-09' },
    })
    expect(parseStandardDate('2026年3月5日')).toEqual({
      kind: 'legacy',
      raw: '2026年3月5日',
      suggested: { year: '2026', month: '03', day: '05', value: '2026-03-05' },
    })
    expect(parseStandardDate('2026-02-30')).toEqual({
      kind: 'legacy',
      raw: '2026-02-30',
    })
    expect(parseStandardDate('待定')).toEqual({
      kind: 'legacy',
      raw: '待定',
    })
  })

  it('分段日期校验与补零输出 YYYY-MM-DD', () => {
    expect(validateDateParts({ year: '', month: '', day: '' })).toEqual({ status: 'empty', value: '' })
    expect(validateDateParts({ year: '2026', month: '', day: '' })).toMatchObject({ status: 'incomplete' })
    expect(validateDateParts({ year: '26', month: '10', day: '1' })).toMatchObject({ status: 'invalid' })
    expect(validateDateParts({ year: '2026', month: '13', day: '1' })).toMatchObject({ status: 'invalid' })
    expect(validateDateParts({ year: '2026', month: '02', day: '30' })).toEqual({
      status: 'invalid',
      message: '2026 年 2 月有效日期为 1–28 日',
    })
    expect(validateDateParts({ year: '2026', month: '3', day: '5' })).toEqual({
      status: 'valid',
      value: '2026-03-05',
    })
  })

  it('检测发布日期是否晚于实施日期', () => {
    expect(isPublishAfterImplement('2026-10-01', '2026-09-01')).toBe(true)
    expect(isPublishAfterImplement('2026-10-01', '2026-10-01')).toBe(false)
    expect(isPublishAfterImplement('2026-10-01', '2027-04-01')).toBe(false)
    expect(isPublishAfterImplement('2026/10/01', '2026-09-01')).toBe(false)
    expect(isPublishAfterImplement('', '2026-09-01')).toBe(false)
  })

  it('校验与归一化 ICS 与 CCS 分类号格式', () => {
    expect(normalizeIcsCode(' 35 . 240 . 99 ')).toBe('35.240.99')
    expect(checkIcsCodeFormat('')).toEqual({ valid: true })
    expect(checkIcsCodeFormat('35')).toEqual({ valid: true, level: 1 })
    expect(checkIcsCodeFormat('35.240')).toEqual({ valid: true, level: 2 })
    expect(checkIcsCodeFormat('35.240.99')).toEqual({ valid: true, level: 3 })
    expect(checkIcsCodeFormat('35.24')).toMatchObject({ valid: false })
    expect(checkIcsCodeFormat('35240')).toMatchObject({ valid: false })

    expect(normalizeCcsCode('L70')).toBe('L 70')
    expect(normalizeCcsCode('l 70')).toBe('L 70')
    expect(normalizeCcsCode('I 10')).toBeNull()
    expect(normalizeCcsCode('O 10')).toBeNull()

    expect(checkCcsCodeFormat('')).toEqual({ valid: true })
    expect(checkCcsCodeFormat('L 70')).toEqual({ valid: true, normalized: 'L 70' })
    expect(checkCcsCodeFormat('L70')).toMatchObject({
      valid: false,
      normalized: 'L 70',
      needsSpacing: true,
    })
    expect(checkCcsCodeFormat('l 70')).toMatchObject({
      valid: false,
      normalized: 'L 70',
      needsSpacing: true,
    })
    expect(checkCcsCodeFormat('I 10')).toMatchObject({ valid: false })
  })
})
