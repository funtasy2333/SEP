import { describe, expect, it } from 'vitest'
import * as shared from '../index'
import { escapeAttr, escapeHtml } from './escape'

describe('escapeHtml', () => {
  it('escapes &, <, and > while preserving quotes and whitespace', () => {
    expect(escapeHtml('')).toBe('')
    expect(escapeHtml('GB/T 1.1 标准')).toBe('GB/T 1.1 标准')
    expect(escapeHtml('a & b < c > d & e')).toBe('a &amp; b &lt; c &gt; d &amp; e')
    expect(escapeHtml('&amp;')).toBe('&amp;amp;')
    expect(escapeHtml(`"quoted" 'single'\t\n\r`)).toBe(`"quoted" 'single'\t\n\r`)
  })
})

describe('escapeAttr', () => {
  it('escapes &, <, >, and " by default while preserving single quotes and whitespace', () => {
    expect(escapeAttr('')).toBe('')
    expect(escapeAttr(`a & b < c > "d" 'e'\t\n\r`)).toBe(`a &amp; b &lt; c &gt; &quot;d&quot; 'e'\t\n\r`)
    expect(escapeAttr(`a & b < c > "d"\t\n\r`, { escapeWhitespace: false })).toBe(
      `a &amp; b &lt; c &gt; &quot;d&quot;\t\n\r`,
    )
    expect(escapeAttr('\\frac{a}{b}\n<x & "y">')).toBe('\\frac{a}{b}\n&lt;x &amp; &quot;y&quot;&gt;')
  })

  it('additionally encodes \\t, \\n, and \\r when escapeWhitespace is true', () => {
    expect(escapeAttr(`a & b < c > "d" 'e'\t\n\r`, { escapeWhitespace: true })).toBe(
      `a &amp; b &lt; c &gt; &quot;d&quot; 'e'&#9;&#10;&#13;`,
    )
    expect(escapeAttr('line1\r\nline2\tcol', { escapeWhitespace: true })).toBe('line1&#13;&#10;line2&#9;col')
  })
})

describe('shared index re-export', () => {
  it('re-exports escapeHtml and escapeAttr', () => {
    expect(shared.escapeHtml).toBe(escapeHtml)
    expect(shared.escapeAttr).toBe(escapeAttr)
  })
})
