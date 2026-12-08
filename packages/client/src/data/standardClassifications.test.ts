import { describe, expect, it } from 'vitest'
import { CCS_CODE_CANONICAL_PATTERN, ICS_CODE_PATTERN } from '@ses/shared'
import {
  findClassificationByNormalized,
  findClassificationEntry,
  getCatalogTotalCount,
  getClassificationMajors,
  searchClassifications,
} from './standardClassifications'

describe('standardClassifications 内置目录与检索', () => {
  it('内置完整的 ICS 与 CCS 目录并符合编码格式规范', () => {
    const icsMajors = getClassificationMajors('ics')
    const ccsMajors = getClassificationMajors('ccs')
    expect(icsMajors.length).toBe(40)
    expect(ccsMajors.length).toBe(24)
    expect(getCatalogTotalCount('ics')).toBeGreaterThan(1300)
    expect(getCatalogTotalCount('ccs')).toBeGreaterThan(1600)

    const allIcs = searchClassifications('ics', { limit: 5000 })
    const icsCodes = new Set<string>()
    for (const item of allIcs.items) {
      expect(item.code).toMatch(ICS_CODE_PATTERN)
      expect(item.name.length).toBeGreaterThan(0)
      expect(icsCodes.has(item.code)).toBe(false)
      icsCodes.add(item.code)
    }

    const allCcs = searchClassifications('ccs', { limit: 5000 })
    const ccsCodes = new Set<string>()
    for (const item of allCcs.items) {
      expect(item.code).toMatch(CCS_CODE_CANONICAL_PATTERN)
      expect(item.name.length).toBeGreaterThan(0)
      expect(ccsCodes.has(item.code)).toBe(false)
      ccsCodes.add(item.code)
    }
  })

  it('精确查询关键标准分类号（01.120、35.240.99、A 00、L 70、L 72、K 22、D 50）', () => {
    expect(findClassificationEntry('ics', '01.120')?.name).toBe('标准化总则')
    expect(findClassificationEntry('ics', '35.240.99')).toMatchObject({
      code: '35.240.99',
      name: '信息技术在其他领域中的应用',
      majorCode: '35',
    })
    expect(findClassificationEntry('ccs', 'A 00')?.name).toBe('标准化、质量管理')
    expect(findClassificationEntry('ccs', 'L 70')).toMatchObject({
      code: 'L 70',
      name: '信息处理技术综合',
      majorCode: 'L',
    })
    expect(findClassificationEntry('ccs', 'L 72')?.name).toBeTruthy()
    expect(findClassificationEntry('ccs', 'K 22')?.name).toBe('异步电机')
    expect(findClassificationEntry('ccs', 'D 50')?.name).toBe('非金属矿综合')
    expect(findClassificationByNormalized('ccs', 'L70')?.code).toBe('L 70')
  })

  it('支持分类号、无空格 CCS 及中文关键词检索与大类过滤', () => {
    const icsByCode = searchClassifications('ics', { query: '35.240.99' })
    expect(icsByCode.items[0]?.code).toBe('35.240.99')

    const icsByName = searchClassifications('ics', { query: '信息技术', majorCode: '35' })
    expect(icsByName.totalMatched).toBeGreaterThan(5)
    expect(icsByName.items.every((item) => item.majorCode === '35')).toBe(true)

    const ccsNoSpace = searchClassifications('ccs', { query: 'L70' })
    expect(ccsNoSpace.items[0]?.code).toBe('L 70')

    const ccsByName = searchClassifications('ccs', { query: '软件工程' })
    expect(ccsByName.items.some((item) => item.code === 'L 77')).toBe(true)

    const withSelected = searchClassifications('ccs', { selectedCode: 'Z 60', limit: 20 })
    expect(withSelected.items[0]?.code).toBe('Z 60')
  })
})
