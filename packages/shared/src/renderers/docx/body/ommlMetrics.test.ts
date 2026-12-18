import { describe, expect, it } from 'vitest'
import { estimateOmmlMetrics } from './ommlMetrics'

describe('estimateOmmlMetrics', () => {
  it('识别单行块级公式与行内公式（含上下标与括号）为 1 行并给出正宽度', () => {
    const htFormula = '<m:oMathPara><m:oMath><m:sSub><m:sSubPr><m:ctrlPr/></m:sSubPr><m:e><m:r><m:t>H</m:t></m:r></m:e><m:sub><m:r><m:t>t</m:t></m:r></m:sub></m:sSub><m:r><m:t>=</m:t></m:r><m:sSub><m:e><m:r><m:t>H</m:t></m:r></m:e><m:sub><m:r><m:t>r</m:t></m:r></m:sub></m:sSub><m:r><m:t>+</m:t></m:r><m:d><m:dPr><m:begChr m:val="("/><m:endChr m:val=")"/></m:dPr><m:e><m:sSub><m:e><m:r><m:t>H</m:t></m:r></m:e><m:sub><m:r><m:t>m</m:t></m:r></m:sub></m:sSub><m:r><m:t>−</m:t></m:r><m:sSub><m:e><m:r><m:t>H</m:t></m:r></m:e><m:sub><m:r><m:t>r</m:t></m:r></m:sub></m:sSub></m:e></m:d><m:r><m:t>×k</m:t></m:r></m:oMath></m:oMathPara>'
    const hmFormula = '<m:oMathPara><m:oMath><m:sSub><m:e><m:r><m:t>H</m:t></m:r></m:e><m:sub><m:r><m:t>m</m:t></m:r></m:sub></m:sSub><m:r><m:t>=207−0.7A</m:t></m:r></m:oMath></m:oMathPara>'
    const inlineK = '<m:oMath><m:r><m:t>k</m:t></m:r></m:oMath>'

    expect(estimateOmmlMetrics(htFormula, true)).toMatchObject({ lines: 1 })
    expect(estimateOmmlMetrics(htFormula, true)!.widthChars).toBeGreaterThan(8)
    expect(estimateOmmlMetrics(hmFormula, true)).toMatchObject({ lines: 1 })
    expect(estimateOmmlMetrics(inlineK, false)).toMatchObject({ lines: 1 })
    expect(estimateOmmlMetrics(inlineK, false)!.widthChars).toBeCloseTo(0.52, 2)
  })

  it('块级简单单层分式估算为 2 行，线性分式为 1 行，行内堆叠分式回退 undefined', () => {
    const stackedFrac = '<m:oMathPara><m:oMath><m:f><m:num><m:r><m:t>a+b</m:t></m:r></m:num><m:den><m:r><m:t>c</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara>'
    const linearFrac = '<m:oMath><m:f><m:fPr><m:type m:val="lin"/></m:fPr><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath>'
    const nestedFrac = '<m:oMathPara><m:oMath><m:f><m:num><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:num><m:den><m:r><m:t>c</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara>'

    expect(estimateOmmlMetrics(stackedFrac, true)?.lines).toBe(2)
    expect(estimateOmmlMetrics(stackedFrac, false)).toBeUndefined()
    expect(estimateOmmlMetrics(linearFrac, false)?.lines).toBe(1)
    expect(estimateOmmlMetrics(linearFrac, true)?.lines).toBe(1)
    expect(estimateOmmlMetrics(nestedFrac, true)).toBeUndefined()
  })

  it('复杂结构、嵌套上下标、空桩与非法 XML 一律返回 undefined', () => {
    const nestedScript = '<m:oMath><m:sSub><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sub><m:sSup><m:e><m:r><m:t>i</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:sub></m:sSub></m:oMath>'
    const matrix = '<m:oMath><m:m><m:mr><m:e><m:r><m:t>1</m:t></m:r></m:e></m:mr></m:m></m:oMath>'
    const nary = '<m:oMath><m:nary><m:e><m:r><m:t>x</m:t></m:r></m:e></m:nary></m:oMath>'
    const eqArr = '<m:oMathPara><m:oMath><m:r><m:t>a</m:t></m:r></m:oMath><m:oMath><m:r><m:t>b</m:t></m:r></m:oMath></m:oMathPara>'
    const limLow = '<m:oMath><m:limLow><m:e><m:r><m:t>lim</m:t></m:r></m:e><m:lim><m:r><m:t>x</m:t></m:r></m:lim></m:limLow></m:oMath>'

    for (const omml of [nestedScript, matrix, nary, eqArr, limLow, '<m:oMath/>', '<m:oMath><m:r><m:t></m:t></m:r></m:oMath>', '<m:oMath><m:r>']) {
      expect(estimateOmmlMetrics(omml, true)).toBeUndefined()
      expect(estimateOmmlMetrics(omml, false)).toBeUndefined()
    }
  })
})
