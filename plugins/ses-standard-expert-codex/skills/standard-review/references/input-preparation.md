## 第0步：文档预处理（.docx / PDF 文件）

> **为什么需要这一步**：Claude 的 Read 工具直接读取 .docx 时，**表格结构会丢失**，**图片和嵌入对象（如 Visio 图）完全不可见**。PDF 文件虽然常有文本层，但标准草案中的架构图、流程图、附录示例图通常文字密集，单纯 `pdftotext` 容易丢失图文关系。预处理应把标准拆解为可审读的 Markdown、表格和图片。

### 触发条件

当用户提供的标准文件为 `.docx` 格式时，**必须在开始审查前**执行 docx 预处理。若用户提供 PDF，应先判断是否需要转为 Markdown：当用户希望“方便阅读”、后续要逐条审查，或 PDF 含图、表、扫描页时，优先使用 PDF/OCR 预处理；纯文本可跳过此步骤。

### 执行步骤

### PDF/OCR 预处理（PDF 标准草案推荐）

当用户提供 PDF，尤其是征求意见稿、送审稿、含图表的标准草案时，**优先使用 PaddleOCR MCP 进行识别**，再用 PDF 文本层提取结果作辅助校核。用户已明确偏好 PaddleOCR MCP，认为其对标准草案的识别精度更高。

1. **使用 PaddleOCR MCP 进行版面识别（优先步骤）**：
   - 对 PDF 调用 PaddleOCR MCP，优先选择 detailed 输出；若仅需快速形成审查文本，可先用 simple 输出获取完整正文。
   - 建议开启方向分类、文档矫正、文本行方向识别等参数。
   - 对图中文字密集、置信度低或布局复杂的页面，不宜把 OCR 结果直接改写为正文结论；应保留原页图片，并用“识别要点/审读提示”说明结构。

2. **检查 PDF 基本信息和文本层（辅助校核）**：
   - 用 `pdfinfo` 确认页数、是否加密、是否扫描件。
   - 用 `pdftotext -layout` 抽取文本层，用于核对章条结构、正文断行、页码和 OCR 疑点。
   - 若 Python 环境缺少 `pypdf` 等库，不要把“缺库”作为结论；优先使用系统已有的 `pdftotext`/`pdfinfo`，或使用 OCR 工具。

3. **生成可审读 Markdown**：
   - 正文章节以 PDF 文本层为主，结合 OCR 修正明显断行。
   - 图、表、附录示例应保留图片链接，并补充简要结构说明。
   - 对疑似原稿错误或 OCR/文本层异常，用“审读提示”标明，不擅自改成确定事实。
   - 生成文件时使用可追溯路径，例如 `standard-review-output/标准名称-征求意见稿.md`，并确保图片文件实际存在。

4. **最少校核**：
   - 抽查 Markdown 是否包含范围、主要技术章节、附录和图片链接。
   - 对重要审查意见仍应回看原 PDF 或页面图片，不仅依赖 OCR 文本。

### docx 预处理

1. **运行预处理脚本**：

```bash
# 将 /absolute/path/to/standard-review 替换为当前加载的 SKILL.md 所在实际目录。
# 不要搜索全局技能目录后取第一个结果，避免调用另一份同名技能。
SKILL_DIR="/absolute/path/to/standard-review/references"

python "$SKILL_DIR/preprocess-docx.py" "/path/to/标准文件.docx" "/tmp/standard-parsed"
```

若 `preprocess-docx.py` 不存在或不可用，不要停止审查。使用通用降级路径：

```bash
pandoc --track-changes=all "/path/to/标准文件.docx" -t markdown -o /tmp/standard-parsed.md
```

必要时再用 `python-docx` 提取段落和表格，确保表格中的评分项、分值、序号等核心信息不丢失。评价类标准尤其要完整读取附录评价表。

2. **读取解析结果**：
   - 用 Read 工具读取 `/tmp/standard-parsed/content.md`——这是完整的正文+Markdown 表格
   - 表格已转为 Markdown 格式，保留了行列结构

2.1 **降级解析增强（preprocess 脚本不可用或 pandoc 编号失真时）**：
   - 先用 `pandoc --track-changes=all input.docx -t markdown -o parsed.md` 获取正文与表格。
   - 再用 `python-docx` 直接遍历段落、表格、样式名、编号属性和 section/page setup，另存一份 `*_docx.md` 与 `*_meta.json`。原因：pandoc 容易把标准模板中的章条编号、术语编号、附录编号和列项层级解析失真，python-docx 的样式名可帮助识别真实结构。
   - 同时检查 docx zip 内 `word/document.xml` 是否包含 `<w:ins`、`<w:del`，以及是否存在 `word/comments.xml`；若有修订痕迹或批注，审查意见中应提示发布征求意见稿前形成清洁版。
   - 对全文统计零宽字符（如 U+200C、U+200D）等不可见字符。标准草案从模板或协同编辑导出时常残留隐藏字符，应列为编辑性或格式问题，建议发布前统一清理。
   - 如同时加载了 `doc-format-review`，可运行其 `scripts/extract_format.py` 提取页边距、页眉页脚、字体字号等底层格式信息，重点核查封面、页眉模板残留、页码、附录标识和正文样式。
   - 详细降级做法与国家标准现行性查询接口见 `references/docx-preprocess-fallback-and-standard-status.md`。

3. **查看图片**（关键！）：
   - 用 Read 工具逐个查看 `/tmp/standard-parsed/images/` 下的 PNG 文件
   - Claude 具备视觉能力，可以识别图片中的流程图、示意图、结构图等
   - 审查时需要**结合图片内容**检查图文一致性（如：正文描述的流程与流程图是否匹配）

4. **处理 Visio 等嵌入对象**：
   - 若 `content.md` 末尾有"嵌入对象"提示，说明文档中包含 Visio 等 OLE 对象
   - 这些对象已提取到 `images/` 目录（.bin/.vsdx 等格式），但**无法自动转为图片**
   - 向用户说明：「文档中包含 N 个 Visio 嵌入图，建议您用 Visio 打开后导出为 PNG，我可以帮您进一步审查图中内容」
   - 若用户后续提供了导出的 PNG，用 Read 工具查看后纳入审查

5. **审查图片内容的要点**：
   - 图片中的文字是否与正文一致（特别注意术语一致性）
   - 流程图的步骤是否与正文描述的流程对应
   - 图表数据是否与正文中的指标数值一致
   - 图片编号和题注是否齐全（配合模块 C6 检查）

> **注意**：预处理后的 `content.md` 是审查的主要文本来源，后续所有模块都基于此文件工作。

------
