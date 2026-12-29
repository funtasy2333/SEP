---
name: standard-system-construct
description: 标准体系构建专家助手。当用户需要构建标准体系、编制标准体系表、画标准体系结构图、编标准明细表、规划企业/行业/领域的标准体系框架时，必须使用本 skill。触发关键词：标准体系、体系构建、体系表、体系结构图、标准明细表、标准规划、体系框架、标准化规划。
---

# 标准体系构建（standard-system-construct）

## 插件与独立技能兼容

若本技能随插件安装，先读取上两级目录的 [PLUGIN.md](../../PLUGIN.md)，按其中约定解析知识库、同包流程和成果路径。插件缓存只读；专家纪要与候选规则按插件约定保存到用户可写经验库。若独立复制本技能且该文件不存在，继续按本技能的独立使用流程执行。

按以下 SOP 构建标准体系。方法依据 GB/T 13016—2018《标准体系构建原则和要求》，其可执行规则已蒸馏到本技能的 references/ 中（逐条带条款号）：

- [references/construction-rules.md](references/construction-rules.md)——术语、四项基本原则、构建五步法
- [references/system-table-rules.md](references/system-table-rules.md)——结构图画法符号约定、明细表/统计表栏目、编制说明十项内容、交付物核对单
- [references/systems-engineering.md](references/systems-engineering.md)——系统工程方法（GB/T 22032、GB/T 26240、钱学森《论系统工程》）：总体设计部角色、需求追溯链、生存周期与四过程组检查表、反馈与动态维护
- [references/org-system-patterns.md](references/org-system-patterns.md)——组织级体系规则（GB/T 15496—2017 企业、GB/T 24421.2—2023 服务业组织）：需求分析两张表、结构模板、岗位标准体系、编号双轨制、法规转化三步法
- [references/industry-guide-patterns.md](references/industry-guide-patterns.md)——行业级标准体系建设指南范式（从物联网/人工智能/车联网/低空经济/服务型制造/数据六份国家级指南归纳）：文档结构、量化目标、结构图与框架图、一级划分六种模式

引用条款时按 references 中标注的条款号给出出处；若所在项目配有标准原文库（如 `wiki/raw/标准/`），涉及条文原文措辞时回原文核对，不得凭记忆。

## SOP

### 第 1 步：判断体系类型，明确边界与需求

**先判断体系类型，不同类型走不同模板**：

| 类型 | 典型委托方 | 依据与范式 |
|---|---|---|
| 行业/产业级（标准体系建设指南） | 部委、行业主管部门、标委会 | GB/T 13016 + [references/industry-guide-patterns.md](references/industry-guide-patterns.md) |
| 企业标准体系 | 制造类企业 | GB/T 15496—2017，见 [references/org-system-patterns.md](references/org-system-patterns.md) |
| 服务业组织标准体系 | 服务业组织 | GB/T 24421.2—2023，见 [references/org-system-patterns.md](references/org-system-patterns.md) |
| 区域/专项领域体系 | 地方政府、园区、工程项目 | GB/T 13016 通用方法，参照行业级范式裁剪 |

再确认：体系覆盖范围、建设目标、现有标准存量、上位政策和上位标准体系的约束。对应构建五步法的"确定标准化方针目标"和"调查研究"（见 [references/construction-rules.md](references/construction-rules.md) 第 3 节）。组织级体系从需求分析两张表起步（相关方需求和期望、标准化现状，见 [references/org-system-patterns.md](references/org-system-patterns.md) 第 2 节）。以"总体设计部"的角色定位开展工作：先画上下文——本体系是哪个更大体系的组成部分、与哪些平行体系通过相关标准衔接，再向内划分（见 [references/systems-engineering.md](references/systems-engineering.md) 第 1、2 节）。

### 第 2 步：确定构建原则与结构维度

按四项基本原则（目标明确、全面成套、层次适当、划分清楚）框定方案，特别注意：同一标准不得列入两个子体系；子体系按专业性质而非行政机构划分；共性标准上提至高层次（见 [references/construction-rules.md](references/construction-rules.md) 第 2 节）。结构维度从层次结构、序列结构（生命周期/价值链/生产/信息服务/项目管理五种参考序列）、组合结构中选择（见 [references/system-table-rules.md](references/system-table-rules.md) 第 1 节）。

### 第 3 步：绘制标准体系结构图

按符号约定绘制：矩形方框、下划线标题框、实线表层次/序列关系、虚线连相关标准（见 [references/system-table-rules.md](references/system-table-rules.md) 1.2 的逐条核对表）。注意区分"标准级别"与"体系层次"两个概念。

分流要点：行业级体系惯例是**结构图 + 框架图两图配套**（结构图表组成关系，框架图向下映射为分类全集），一级划分参考六种模式选型，基础通用在底、安全独立成块、应用在顶（见 [references/industry-guide-patterns.md](references/industry-guide-patterns.md) 第 4、5 节）；复杂技术领域宜先建技术逻辑模型再导出框架（车联网"三横两纵"做法）。组织级直接套用国标结构模板，自我设计时须在编制说明中给出与国标结构的对应关系（见 [references/org-system-patterns.md](references/org-system-patterns.md) 第 4 节）。

### 第 4 步：编制标准明细表

按九栏表头编制（序号、标准体系编号、子体系名称、标准名称、引用标准编号、归口部门、宜定级别、实施日期、备注），同时包含现有、应有和拟制定的标准，并与结构图图号对应（见 [references/system-table-rules.md](references/system-table-rules.md) 第 2 节）。行业级明细表每行标注状态（标准号/计划号/编制中/拟研制），"拟研制"项即制修订规划的输入；组织级采用编号双轨制（体系代码定位 + 无含义流水号），表头按对应国标调整（见 [references/industry-guide-patterns.md](references/industry-guide-patterns.md) 第 6 节、[references/org-system-patterns.md](references/org-system-patterns.md) 第 6 节）。涉及的外部标准（国家/行业标准）的编号、名称、现行状态需逐个核实，不得凭记忆填写。

### 第 5 步：编制统计表与编制说明

统计表按级别和类型两个维度给出应有数/现有数，用于暴露体系缺口；编制说明覆盖十项内容，重点写好子体系划分依据、与其他体系的交叉处理、差距分析和制修订规划建议（见 [references/system-table-rules.md](references/system-table-rules.md) 第 3、4 节）。

### 第 6 步：自查与评审

对照 [references/system-table-rules.md](references/system-table-rules.md) 第 5 节"交付物完整性核对单"逐项自查，再做三项系统工程复核（见 [references/systems-engineering.md](references/systems-engineering.md) 第 3—5 节）：
- 追溯检查：明细表每项标准能向上追溯到子体系和业务目标，每项业务目标能向下找到支撑标准；
- 生存周期检查：按"概念—开发—生产—使用—保障—退役"六阶段核对覆盖，退役/处置阶段最易缺失；
- 四过程组检查：技术标准之外，技术管理类（配置/风险/质量）、组织使能类（人员/设施/知识）、协定类（采购/供应）标准是否有安排；子体系之间的接口/数据交换标准是否显式占位。

体系内单项标准的起草可衔接 `standard-editor` 技能；体系文件评审可用 `/standard-review`（如已安装）。同时提示用户：标准体系是动态系统，统计表就是它的测量仪表，应约定"规划→实施→统计→修订"的反馈机制（见 [references/systems-engineering.md](references/systems-engineering.md) 第 7 节）。

## 沉淀（可选，适用于配有知识库的项目）

构建中形成的可复用结论（如某行业的典型体系框架、维度选择经验），写入项目知识库（如 `wiki/concepts/`）并在索引中登记，每条注明出处。
