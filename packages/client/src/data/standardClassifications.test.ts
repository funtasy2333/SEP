import { describe, expect, it } from 'vitest'
import { CCS_CODE_CANONICAL_PATTERN, ICS_CODE_PATTERN } from '@ses/shared'
import {
  findClassificationByNormalized,
  findClassificationEntry,
  findClassificationPath,
  getCatalogTotalCount,
  getClassificationMajors,
  getClassificationTree,
  searchClassifications,
} from './standardClassifications'

describe('standardClassifications 内置目录与检索', () => {
  it('内置完整的 ICS 与 CCS 目录并符合编码格式规范', () => {
    const icsMajors = getClassificationMajors('ics')
    const ccsMajors = getClassificationMajors('ccs')
    expect(icsMajors.length).toBe(40)
    expect(ccsMajors.length).toBe(24)
    expect(getCatalogTotalCount('ics')).toBe(1400)
    expect(getCatalogTotalCount('ccs')).toBe(1608)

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
    expect(findClassificationEntry('ics', '77.150.20')?.name).toBe('镁产品')
    expect(findClassificationEntry('ics', '29.130')?.name).toBe('开关装置和控制器')
    expect(findClassificationEntry('ics', '17.040.10')?.name).toBe('极限和配合')
    expect(findClassificationEntry('ics', '21.010')?.name).toBe('机械系统和通用件综合')
    expect(findClassificationEntry('ics', '31.030')?.name).toBe('电子技术专用材料')
    expect(findClassificationEntry('ics', '43.040.15')?.name).toBe('车用信息技术、车载计算机系统')
    expect(findClassificationEntry('ics', '77.010')?.name).toBe('冶金综合')
    expect(findClassificationEntry('ics', '91.110')?.name).toBe('建材设备')
    expect(findClassificationEntry('ccs', 'H 96')).toBeUndefined()
    expect(findClassificationEntry('ccs', 'H 98')).toBeUndefined()
    expect(findClassificationEntry('ccs', 'H 99')).toBeUndefined()
    expect(findClassificationByNormalized('ccs', 'L70')?.code).toBe('L 70')
  })

  it('构建 ICS 与 CCS 三级分类树及路径反向定位', () => {
    const icsTree = getClassificationTree('ics')
    expect(icsTree.length).toBe(40)
    const ics01 = icsTree.find((node) => node.code === '01')
    expect(ics01).toMatchObject({ code: '01', level: 1, selectable: true })
    const ics01040 = ics01?.children?.find((node) => node.code === '01.040')
    expect(ics01040).toMatchObject({ code: '01.040', level: 2, selectable: true })
    expect(ics01040?.children?.some((node) => node.code === '01.040.01' && node.selectable)).toBe(true)
    const ics01120 = ics01?.children?.find((node) => node.code === '01.120')
    expect(ics01120?.children).toBeUndefined()

    const ccsTree = getClassificationTree('ccs')
    expect(ccsTree.length).toBe(24)
    const ccsL = ccsTree.find((node) => node.code === 'L')
    expect(ccsL).toMatchObject({ code: 'L', level: 1, selectable: false })
    const ccsGroup = ccsL?.children?.find((node) => node.code === 'L 70/84')
    expect(ccsGroup).toMatchObject({ code: 'L 70/84', level: 2, selectable: false })
    expect(ccsGroup?.children?.some((node) => node.code === 'L 70' && node.selectable)).toBe(true)

    expect(findClassificationPath('ics', '35.240.99').map((n) => n.code)).toEqual(['35', '35.240', '35.240.99'])
    expect(findClassificationPath('ics', '43.040.15').map((n) => n.code)).toEqual(['43', '43.040', '43.040.15'])
    expect(findClassificationPath('ics', '01.120').map((n) => n.code)).toEqual(['01', '01.120'])
    expect(findClassificationPath('ccs', 'L70').map((n) => n.code)).toEqual(['L', 'L 70/84', 'L 70'])
    expect(findClassificationPath('ics', '999.999')).toEqual([])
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
