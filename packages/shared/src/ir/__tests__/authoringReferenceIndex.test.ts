import { describe, expect, it } from 'vitest'
import reference from '../../../../../docs/wp9-authoring-reference.md?raw'
import {
  AUTHORING_REFERENCE_TOPICS,
  MAX_AUTHORING_TOPICS_PER_CALL,
  buildAuthoringReferenceIndex,
  getAuthoringReferenceContent,
  sliceAuthoringReference,
} from '../authoringReferenceIndex'

describe('authoringReferenceIndex', () => {
  it('index 体积小于 4KB 且列出全部主题', () => {
    const index = buildAuthoringReferenceIndex(reference)
    expect(Buffer.byteLength(index, 'utf8')).toBeLessThan(4096)
    for (const topic of AUTHORING_REFERENCE_TOPICS) {
      if (topic === 'index') continue
      expect(index, `index 缺少主题 ${topic}`).toContain(`\`${topic}\``)
    }
  })

  it('无参默认返回 index，topic=full 与原文逐字一致', () => {
    expect(getAuthoringReferenceContent(reference)).toBe(buildAuthoringReferenceIndex(reference))
    expect(getAuthoringReferenceContent(reference, { topic: 'full' })).toBe(reference)
  })

  it('每个主题均非空且显著小于全文（除 full 外）', () => {
    const fullBytes = Buffer.byteLength(reference, 'utf8')
    for (const topic of AUTHORING_REFERENCE_TOPICS) {
      const content = sliceAuthoringReference(reference, topic)
      expect(content.trim().length, `主题 ${topic} 不应为空`).toBeGreaterThan(50)
      if (topic !== 'full') {
        expect(Buffer.byteLength(content, 'utf8'), `主题 ${topic} 应小于全文`).toBeLessThan(fullBytes * 0.5)
      }
    }
  })

  it('关键主题包含对应章节标题', () => {
    expect(sliceAuthoringReference(reference, 'overview')).toContain('## 1. 什么是写作片段')
    expect(sliceAuthoringReference(reference, 'overview')).toContain('## 2. 通用规则')
    expect(sliceAuthoringReference(reference, 'context')).toContain('## 3. 上下文')
    expect(sliceAuthoringReference(reference, 'paragraph')).toContain('### 4.1 段落')
    expect(sliceAuthoringReference(reference, 'list')).toContain('### 4.2 列项')
    expect(sliceAuthoringReference(reference, 'table')).toContain('### 4.3 表')
    expect(sliceAuthoringReference(reference, 'table')).toContain('## 9. 局部表格操作')
    expect(sliceAuthoringReference(reference, 'figure')).toContain('### 4.4 图')
    expect(sliceAuthoringReference(reference, 'formula')).toContain('### 4.5 公式')
    expect(sliceAuthoringReference(reference, 'note')).toContain('### 4.6 注')
    expect(sliceAuthoringReference(reference, 'clause')).toContain('### 4.7 条')
    expect(sliceAuthoringReference(reference, 'clause')).toContain('### 4.9 章')
    expect(sliceAuthoringReference(reference, 'clause')).toContain('### 4.10 附录')
    expect(sliceAuthoringReference(reference, 'term')).toContain('### 4.8 术语条目')
    expect(sliceAuthoringReference(reference, 'bibliography')).toContain('### 4.11 参考文献条目')
    expect(sliceAuthoringReference(reference, 'issues')).toContain('## 5. 问题与代码')
    expect(sliceAuthoringReference(reference, 'conventions')).toContain('## 6. 写作约定')
    expect(sliceAuthoringReference(reference, 'replace')).toContain('## 7. 替换节点')
    expect(sliceAuthoringReference(reference, 'template')).toContain('## 8. 模板创作')
    expect(sliceAuthoringReference(reference, 'patch_table')).toContain('## 9. 局部表格操作')
  })

  it('topics 支持去重拼接，含 full 返回全文，同时传 topic/topics 或超上限报错', () => {
    const merged = getAuthoringReferenceContent(reference, { topics: ['paragraph', 'paragraph', 'list'] })
    expect(merged.match(/### 4\.1 段落/g)).toHaveLength(1)
    expect(merged).toContain('### 4.2 列项')
    expect(getAuthoringReferenceContent(reference, { topics: ['paragraph', 'full'] })).toBe(reference)
    expect(() => getAuthoringReferenceContent(reference, { topic: 'paragraph', topics: ['list'] })).toThrow()
    expect(() =>
      getAuthoringReferenceContent(reference, {
        topics: ['overview', 'context', 'paragraph', 'list', 'table', 'figure', 'formula'].slice(0, MAX_AUTHORING_TOPICS_PER_CALL + 1),
      }),
    ).toThrow()
  })
})
