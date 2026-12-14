/**
 * 标准化文件元数据（发布/实施日期、ICS/CCS 分类号）的解析、归一化与校验工具。
 */

export interface DateParts {
  year: string
  month: string
  day: string
}

export type ParsedStandardDate =
  | { kind: 'empty' }
  | { kind: 'iso'; year: string; month: string; day: string; value: string }
  | { kind: 'legacy'; raw: string; suggested?: { year: string; month: string; day: string; value: string } }

export type DatePartsValidation =
  | { status: 'empty'; value: '' }
  | { status: 'valid'; value: string }
  | { status: 'incomplete'; message: string }
  | { status: 'invalid'; message: string }

export const ICS_CODE_PATTERN = /^\d{2}(?:\.\d{3}(?:\.\d{2})?)?$/
export const CCS_CODE_CANONICAL_PATTERN = /^[A-HJ-NP-Z] \d{2}$/

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const LEGACY_DATE_RE = /^(\d{4})[./\-年](\d{1,2})[./\-月](\d{1,2})日?$/
const CCS_FLEX_RE = /^([A-HJ-NP-Z])\s*(\d{2})$/i

export function daysInMonth(year: number, month: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!
}

/** 严格校验 `YYYY-MM-DD` 是否为真实日历日期。 */
export function isRealDate(text: string): boolean {
  const match = ISO_DATE_RE.exec(text)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12 || day < 1) return false
  return day <= daysInMonth(year, month)
}

/** 解析已存日期字符串：区分空值、标准 `YYYY-MM-DD` 与历史非标准格式。 */
export function parseStandardDate(raw: string): ParsedStandardDate {
  const trimmed = raw.trim()
  if (trimmed === '') return { kind: 'empty' }

  const isoMatch = ISO_DATE_RE.exec(trimmed)
  if (isoMatch && isRealDate(trimmed)) {
    return {
      kind: 'iso',
      year: isoMatch[1]!,
      month: isoMatch[2]!,
      day: isoMatch[3]!,
      value: trimmed,
    }
  }

  const legacyMatch = LEGACY_DATE_RE.exec(trimmed)
  if (legacyMatch) {
    const year = legacyMatch[1]!
    const month = legacyMatch[2]!.padStart(2, '0')
    const day = legacyMatch[3]!.padStart(2, '0')
    const candidate = `${year}-${month}-${day}`
    if (isRealDate(candidate)) {
      return {
        kind: 'legacy',
        raw: trimmed,
        suggested: { year, month, day, value: candidate },
      }
    }
  }

  return { kind: 'legacy', raw: trimmed }
}

/** 校验 `[年]-[月]-[日]` 分段输入并自动补零输出标准 `YYYY-MM-DD`。 */
export function validateDateParts(parts: DateParts): DatePartsValidation {
  const year = parts.year.trim()
  const month = parts.month.trim()
  const day = parts.day.trim()

  if (year === '' && month === '' && day === '') {
    return { status: 'empty', value: '' }
  }
  if (year === '' || month === '' || day === '') {
    return { status: 'incomplete', message: '请完整填写年、月、日，或全部留空表示未知日期' }
  }
  if (!/^\d{4}$/.test(year) || Number(year) < 1) {
    return { status: 'invalid', message: '年份需为 4 位有效数字（如 2026）' }
  }
  if (!/^\d{1,2}$/.test(month) || Number(month) < 1 || Number(month) > 12) {
    return { status: 'invalid', message: '月份需在 1–12 之间' }
  }
  if (!/^\d{1,2}$/.test(day) || Number(day) < 1) {
    return { status: 'invalid', message: '日期需为有效数字' }
  }

  const yearNum = Number(year)
  const monthNum = Number(month)
  const dayNum = Number(day)
  const maxDay = daysInMonth(yearNum, monthNum)
  if (dayNum > maxDay) {
    return { status: 'invalid', message: `${yearNum} 年 ${monthNum} 月有效日期为 1–${maxDay} 日` }
  }

  return {
    status: 'valid',
    value: `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`,
  }
}

/** 当发布日期和实施日期均为合法 `YYYY-MM-DD` 且发布晚于实施时返回 `true`。 */
export function isPublishAfterImplement(publishDate: string, implementDate: string): boolean {
  const pub = publishDate.trim()
  const impl = implementDate.trim()
  if (!isRealDate(pub) || !isRealDate(impl)) return false
  return pub > impl
}

/** 去除 ICS 分类号两端及小数点两侧的多余空白。 */
export function normalizeIcsCode(raw: string): string {
  return raw.trim().replace(/\s*\.\s*/g, '.')
}

/** 将 `L70`、`l 70` 等 CCS 分类号归一化为 GB/T 1.1 标准格式 `L 70`；不匹配时返回 `null`。 */
export function normalizeCcsCode(raw: string): string | null {
  const match = CCS_FLEX_RE.exec(raw.trim())
  if (!match) return null
  return `${match[1]!.toUpperCase()} ${match[2]!}`
}

export function checkIcsCodeFormat(raw: string): { valid: boolean; level?: 1 | 2 | 3; message?: string } {
  const trimmed = raw.trim()
  if (trimmed === '') return { valid: true }
  if (ICS_CODE_PATTERN.test(trimmed)) {
    const level = trimmed.split('.').length as 1 | 2 | 3
    return { valid: true, level }
  }
  return {
    valid: false,
    message: 'ICS 分类号规范格式为 XX、XX.YYY 或 XX.YYY.ZZ（如 35.240.99）',
  }
}

export function checkCcsCodeFormat(raw: string): {
  valid: boolean
  normalized?: string
  needsSpacing?: boolean
  message?: string
} {
  const trimmed = raw.trim()
  if (trimmed === '') return { valid: true }
  if (CCS_CODE_CANONICAL_PATTERN.test(trimmed)) {
    return { valid: true, normalized: trimmed }
  }
  const normalized = normalizeCcsCode(trimmed)
  if (normalized) {
    return {
      valid: false,
      normalized,
      needsSpacing: true,
      message: `建议按 GB/T 1.1 格式写作「${normalized}」（大写字母 + 空格 + 两位数字）`,
    }
  }
  return {
    valid: false,
    message: 'CCS 分类号规范格式为「大写字母 + 空格 + 两位数字」（不含 I、O，如 L 70）',
  }
}
