# DOCX 预处理降级与国家标准现行性查询补充

## 1. DOCX 预处理降级路径

当 `references/preprocess-docx.py` 不存在或不可用时，不要停止审查。建议采用双轨提取：

1. 用 pandoc 提取正文和表格：

```bash
pandoc --track-changes=all input.docx -t markdown -o parsed_pandoc.md
```

2. 用 `python-docx` 直接遍历段落、表格和样式名，生成 `*_docx.md` 与 `*_meta.json`：
   - 段落输出样式名，可帮助识别标准模板中的章标题、条标题、附录标识、术语条等；
   - 表格转 Markdown，保留行列结构；
   - zip 层检查 `word/document.xml`、`word/comments.xml`、`word/media/`、`word/embeddings/`；
   - 统计是否存在批注、修订、媒体、嵌入对象、零宽字符。

3. 审查时以 `python-docx` 样式化结果校正 pandoc 的编号失真，以 pandoc 结果辅助查看目录、表格和图片引用。

注意：缺少 `python-docx` 属于环境状态，不应形成“不可用”的结论。可安装后重试，或仅采用 pandoc + zip 元数据降级审查。

## 2. 国家标准现行性查询 API

当 web 搜索或搜索引擎被验证码阻挡时，可直接查询国家标准信息公共服务平台接口：

```text
https://std.samr.gov.cn/gb/search/gbQueryPage?pageNumber=1&pageSize=10&searchText=GB/T%2035273
```

返回 JSON 中重点字段：

- `C_STD_CODE`：标准编号，可能含 `<sacinfo>` 高亮标签，使用前应去除；
- `C_C_NAME`：标准名称；
- `STATE`：现行、废止、即将实施等；
- `ISSUE_DATE`：发布日期；
- `ACT_DATE`：实施日期。

审查意见中应写明“经国家标准信息平台查询”，并列出标准编号、名称、状态和版本。若接口无结果或结果与文本不一致，应标注“需进一步核实”，不凭经验断言。

## 3. 适用场景

适用于标准审查中：

- 用户提供 `.docx` 标准送审稿、征求意见稿、编制说明；
- 技能内预处理脚本缺失；
- 需要核查规范性引用文件的国家标准现行有效性；
- 搜索引擎或国家数字标准馆搜索入口不可用。