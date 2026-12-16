const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
}

const ATTR_ESCAPES: Record<string, string> = {
  ...HTML_ESCAPES,
  '"': '&quot;',
}

const ATTR_WHITESPACE_ESCAPES: Record<string, string> = {
  ...ATTR_ESCAPES,
  '\t': '&#9;',
  '\n': '&#10;',
  '\r': '&#13;',
}

/** 转义 HTML/XML 文本中的基本特殊字符（& < >）。 */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>]/g, (ch) => HTML_ESCAPES[ch]!)
}

export interface EscapeAttrOptions {
  /**
   * 是否同时将 \t / \n / \r 编码为数字字符引用（&#9; / &#10; / &#13;）。
   * XML 1.0 解析器会对属性值中的裸空白做归一化，需要保真时设为 true；
   * 默认 false，仅转义 & < > "（与 HTML5 属性及 katex-prerender 的 unescapeAttr 保持一致）。
   */
  escapeWhitespace?: boolean
}

/** 转义双引号包裹的 HTML/XML 属性值。 */
export function escapeAttr(text: string, options?: EscapeAttrOptions): string {
  if (options?.escapeWhitespace) {
    return text.replace(/[&<>"\t\n\r]/g, (ch) => ATTR_WHITESPACE_ESCAPES[ch]!)
  }
  return text.replace(/[&<>"]/g, (ch) => ATTR_ESCAPES[ch]!)
}
