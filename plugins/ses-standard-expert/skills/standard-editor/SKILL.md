---
name: standard-editor
description: 标准起草专家助手。当用户需要起草标准、编写标准草案、新建标准化文件（规范、规程、指南、产品标准）、确定标准结构框架、或修改完善标准草稿的结构和措辞时，必须使用本 skill。触发关键词：起草标准、编写标准、标准草案、标准框架、标准结构、写一份标准、制定标准、标准模板。
---

# 标准起草（standard-editor）

## 插件与独立技能兼容

若本技能随插件安装，先读取上两级目录的 [PLUGIN.md](../../PLUGIN.md)，按其中约定解析知识库、同包流程和成果路径。插件缓存只读；专家纪要与候选规则按插件约定保存到用户可写经验库。若独立复制本技能且该文件不存在，继续按本技能的独立使用流程执行。

按以下 SOP 起草标准化文件。结构和措辞规则依据 GB/T 1.1—2020 及 GB/T 20001 系列，其可执行规则已蒸馏到本技能的 references/ 中（逐条带条款号）：

- [references/structure-rules.md](references/structure-rules.md)——文件名称、整体/部分、层次与编号、要素分类与选择
- [references/elements-rules.md](references/elements-rules.md)——封面到索引各要素的编写规则（含前言/范围/规范性引用文件的固定措辞和禁区）
- [references/wording-rules.md](references/wording-rules.md)——条款类型与助动词全表、常用词搭配禁忌、数值公差写法、引用规则
- [references/figures-tables-annexes.md](references/figures-tables-annexes.md)——附录、图、表、公式、示例、注、脚注规则
- [references/functional-types.md](references/functional-types.md)——功能类型判定，规范/规程/指南/产品标准的结构与核心要素编写
- [references/drafting-checklist.md](references/drafting-checklist.md)——起草完成后的逐项自查清单
- [references/systems-engineering.md](references/systems-engineering.md)——系统工程方法（GB/T 22032、GB/T 26240、钱学森《论系统工程》）：需求转化链、条款质量六准则、验证与确认之辨、生存周期完整性检查

引用条款时按 references 中标注的条款号给出出处；若所在项目配有标准原文库（如 `wiki/raw/标准/`），涉及条文原文措辞时回原文核对，不得凭记忆。

## SOP

### 第 1 步：明确标准定位

向用户确认（或从材料中判断）：

- 标准层级：国家/行业/地方/团体/企业标准
- 功能类型：规范、规程、指南、产品标准，还是术语、符号、分类、试验等基础类型——判定依据见 [references/functional-types.md](references/functional-types.md) 第 1 节
- 标准化对象和适用范围；整体编制还是分为部分——判断规则见 [references/structure-rules.md](references/structure-rules.md) 第 2 节
- 用系统工程视角完成需求分析：对象向上属于什么更大系统、要与谁协调，向内怎么分解；标准化目的→文件使用者→拟标准化特性的转化链——见 [references/systems-engineering.md](references/systems-engineering.md) 第 1、2 节

### 第 2 步：选择编写规则

| 类型 | 依据 | 核心结构特征 |
|---|---|---|
| 所有类型（总规则） | GB/T 1.1—2020 | 资料性要素（封面、目次、前言、引言）+ 规范性要素（范围、规范性引用文件、术语和定义、核心技术要素、附录） |
| 规范标准 | GB/T 20001.5—2017 | 要求 + 证实方法（⚠️ 分两类：技术类规范→独立的试验方法/测试方法章；服务/管理类规范→"评价与改进"章构成证实闭环，不要求设独立证实方法章） |
| 规程标准 | GB/T 20001.6—2017 | 程序确立 + 程序指示 + 追溯/证实方法 |
| 指南标准 | GB/T 20001.7—2017 | （总则 +）需考虑的因素 |
| 产品标准 | GB/T 20001.10—2014 | 分类标记编码、技术要求、取样、试验方法、检验规则、标志包装运输贮存 |

各类型的必备要素、名称规则、范围典型句式、核心要素编写规则见 [references/functional-types.md](references/functional-types.md) 第 3—6 节。

### 第 3 步：搭框架

按 [references/structure-rules.md](references/structure-rules.md)（层次与编号、要素选择）输出章节框架：固定章序为"1 范围、2 规范性引用文件、3 术语和定义"，核心技术要素按所选功能类型展开。文件名称按三元素规则拟定并给出英文译名。框架交用户确认后再填内容。

### 第 4 步：起草条款

- 助动词按 GB/T 1.1—2020 附录 C：要求"应/不应"，推荐"宜/不宜"，允许"可/不必"，能力"能/不能"，可能性"可能/不可能"；禁止用"必须""不得"表达文件要求——全表及搭配禁忌见 [references/wording-rules.md](references/wording-rules.md)。
- 前言、范围、规范性引用文件、术语和定义使用固定引导语和句式，各要素的禁区见 [references/elements-rules.md](references/elements-rules.md)。
- 引用其他标准时先判定注日期/不注日期、规范性/资料性（判定规则见 [references/wording-rules.md](references/wording-rules.md) 第 6 节）；被引用标准的编号、名称、现行状态需逐个核实，不得凭记忆引用。
- 图、表、公式、注、脚注的编号和编排按 [references/figures-tables-annexes.md](references/figures-tables-annexes.md)。

### 第 5 步：自查

⚠️ **起草规范标准时的常见陷阱**：不要对服务/管理类规范机械套用技术类规范的"要求章 + 证实方法章"结构模板。服务/管理类规范通过"评价与改进"章完成证实闭环，不要求设置独立的"试验方法"或"证实方法"章。正确的做法是先判断规范子类型，再选择对应的结构模式（详见 [references/functional-types.md](references/functional-types.md) §3.1 三层架构和 §3.6 证实方法）。

对照 [references/drafting-checklist.md](references/drafting-checklist.md) 逐项核对：结构与编号、必备要素、引用双向一致性、条款措辞、图表数值、内容边界。再用系统工程的两把尺子复核内容质量：条款逐条过"无歧义、一致、完备、可行、可验证、可追踪"六准则；技术要素按"概念—开发—生产—使用—保障—退役"六阶段核对覆盖完整性，未覆盖的阶段应是有意识的决定（见 [references/systems-engineering.md](references/systems-engineering.md) 第 3、5 节）。建议用户随后运行 `/standard-review` 做技术审查、`/doc-format-review` 做格式审查（如已安装）。

## 沉淀（可选，适用于配有知识库的项目）

起草中形成的可复用结论（如某类标准的框架模板、常见错误清单），写入项目知识库（如 `wiki/concepts/`）并在索引中登记，每条注明出处。
