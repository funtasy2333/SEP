# 知识库索引

语料地图：先在这里确定该查哪个文件，再按需检索章节。

> [!IMPORTANT] 公开与个人知识隔离说明
> 下方 `raw/`（标准原文、书籍 OCR 全文、外部体系建设指南）**不随公开插件分发**，也不在 SEP 仓库内保存。
> 如需核对原文，请通过环境变量 `SES_KNOWLEDGE_DIR` 或 `~/.ses/plugin-config.json` 的 `knowledgeDir` 接入本地自有知识目录（可用 `node scripts/ses-knowledge.cjs status` 检查）。
> 未配置或缺失目标原文时，**必须明确提示“依据不足 / 未核对原文”**，严禁凭记忆编造条文编号或将未核实内容作为审查依据。

`concepts/` 目录为随插件分发的蒸馏概念页，可离线直接查阅。

## 外部本地语料映射：raw/标准/ —— 标准原文（14 份，不随包分发）

| 文件 | 内容 | 什么问题来查它 |
|---|---|---|
| GBT 1.1-2020 标准化工作导则 第1部分：标准化文件的结构和起草规则.md | 标准化文件的结构、要素编写、条款表述（"应/宜/可/能/必须"助动词）、规范性引用、附录规则 | 标准怎么写、章节怎么编排、某要素是否必备、措辞规范 |
| GBT 20000.1-2014 标准化工作指南 第1部分：标准化和相关活动的通用术语.md | 标准化领域通用术语的规范定义 | 任何标准化术语的准确定义（标准、规范、规程、合格评定等） |
| GBT 13016-2018 标准体系构建原则和要求.md | 标准体系概念、构建原则、标准体系结构图、标准明细表、编制说明 | 构建标准体系、画体系结构图、编标准明细表 |
| GBT 20001.5-2017 标准编写规则 第5部分：规范标准.md | 规范标准（要求+证实方法）的结构与编写 | 起草"规范"类标准 |
| GBT 20001.6-2017 标准编写规则 第6部分：规程标准.md | 规程标准（程序确立+程序指示）的结构与编写 | 起草"规程"类标准 |
| GBT 20001.7-2017 标准编写规则 第7部分：指南标准.md | 指南标准（总则+需考虑的因素）的结构与编写 | 起草"指南"类标准 |
| GBT 20001.10-2014 标准编写规则 第10部分：产品标准.md | 产品标准的技术要素选择、技术要求、试验方法、检验规则 | 起草产品标准 |
| GBT+37967-2019.pdf_by_PaddleOCR-VL-1.6.md | GB/T 37967-2019 标准原文（OCR处理） | 查阅该标准具体内容 |
| GBT 28222-2011 服务标准编写通则.md | 服务标准的编写规则、服务质量特性 | 起草服务标准 |
| GBT 15624-2011 服务标准化工作指南.md | 服务标准化的工作指南 | 服务标准化工作的总体规划 |

| GBT 220322021 系统与软件工程 系统生存周期过程.md | GB/T 22032—2021 标准原文，系统生存周期过程、过程组、过程剪裁、过程参考模型、系统/使能系统/架构等概念 | 查系统工程生命周期过程、过程组、确认验证、SOI、架构视图等 |
| GBT 262402010 系统工程 系统工程过程的应用和管理.md | GB/T 26240—2010 标准原文，系统工程过程 SEP、需求分析、功能分析、合成、验证、控制、SBS、MOE/MOP/TPM 等 | 查系统工程过程应用、系统工程管理、规约树、系统分解结构、技术评审等 |
| GBT+15496-2017 企业标准体系 要求.md | GB/T 15496—2017 标准原文，企业标准体系总体要求、构建、运行、评价与改进 | 查企业标准体系构建、产品实现/基础保障/岗位标准体系、标准明细表、体系编制说明 |
| GBT+24421.2-2023 服务业组织标准化工作指南 第2部分：标准体系构建.md | GB/T 24421.2—2023 标准原文，服务业组织标准体系构建原则、方法、结构及内容 | 查服务业组织标准体系、服务通用基础/服务提供/服务保障/岗位标准体系、标准体系表 |

## raw/书籍/ —— 书籍与资料（18 份）

### 标准研制、编写与审查（实务首选）

- **标准研制与审查.md** —— 国家标准技术审查部组织编写的标准起草人和审查人培训教材。查：标准研制流程、技术审查要点、审查实务。
- **编辑谈标准编写.md** —— 从编辑视角剖析标准编写的操作实例与常见错误。查：编写细节、易错点、实例对照。

### 标准实施效果与效益评估

- **标准实施效果评估方法及参考案例资料.md** —— 九种评估方法及部委推荐案例：模糊综合评价法、综合指数评估法、层次分析法、价值链分析法、层次分析法+价值链分析法、层次分析法+熵权法、DASO 全生命周期评估法、KPI 对比+利益相关方调查法、全链条价值分解法。查：标准实施后怎么评估、选哪种评估方法。**首选**。
- **标准化效益评价及案例.md** —— 上海市标准化研究院编译（2007），国外效益评价方法与案例。查：国外评价实践。
- **标准化的经济效益.md** —— ISO《标准的经济效益——全球案例研究》中译本（深圳）。查：ISO 方法论、全球企业案例。

### 理论与教材

- **标准化概论（第6版）.md** —— 李春田主编的经典教材。查：标准化基本原理、方法（简化/统一/协调/优化）、基础概念的系统讲解。
- **标准学——标准的科学理论.md** —— 麦绿波著。标准的元理论：标准属性、分类、形成机理。
- **标准化学——标准化的科学理论.md** —— 麦绿波著（注意与上一本是两本书）。标准化的元理论：原理、定律、标准化熵、通用化/系列化/模块化/组合化、标准化系统工程、标准化指标体系与效益评价方法。
- **标准经济学——理论、证据与政策.md** —— Knut Blind 著中译本。查：标准对创新、贸易、市场的定量影响，标准化政策的经济学依据。
- **论系统工程（新世纪版）.md** —— 钱学森等著，系统工程奠基文集。重点篇目：《组织管理的技术——系统工程》（1978，总体设计部、系统工程定义）、《标准化和标准学研究》（1979，标准化是一门系统工程、标准学）、《什么叫系统工程》（附录，系统工程分门别类与共性方法）。查：系统工程基本思想、总体设计部方法、标准化的系统工程定位、定性定量相结合。

### 标准体系结构设计方法

- **标准体系设计方法对比与分析_李国强.md** —— 对标准化系统工程六维模型、WBS、平行分解法、属种/过程划分法、分类法、DoDAF 等标准体系设计方法进行对比。查：标准体系设计方法选择、适用对象、适用时机。
- **标准体系结构设计模型研究_李国强.md** —— 提出标准体系结构设计模型，覆盖设计要素、需求分析、适用性分析、构建方法、构建模式/维度/层级、评价改进。查：复杂标准体系结构设计流程。
- **标准体系结构设计方法探索与实践_湛希.md** —— 从系统工程和工程设计视角提出复杂对象标准体系结构设计模型，并以国际合作卫星标准体系为案例。查：标准体系结构设计实践、体系框架与明细表形成。
- **基于DoDAF的通用航空医疗救援标准体系研究_徐毓蔓.md** —— 运用 DoDAF 视图产品构建通用航空医疗救援标准体系。查：DoDAF 在标准体系设计中的应用、服务需求导向分类。

### 标准化与治理、国际政治经济学

- **标准化与治理（第一辑）.md** / **标准化与治理（第二辑）.md** —— 侯俊军主编论文集（21+23 篇）。查：标准化与治理的理论机制、实践案例、文献综述。
- **The Power of Standards - Hybrid Authority and the Globalisation of Services（Graz）.md** —— 标准作为混合权威，服务全球化中的标准角色（英文）。
- **Beyond Rentiership - Standardisation, Intangibles and Value Capture in Global Production（Baglioni 等，2021）.md** —— 标准化、无形资产与全球生产中的价值捕获（英文论文）。

## raw/体系建设指南/ —— 国家级行业标准体系建设指南（6 份）

部委发布的行业级标准体系建设规划，是"为某行业编制标准体系建设指南"任务的范本语料。共性范式已蒸馏到 concepts/industry-standard-system-guide.md 和 standard-system-construct 技能。

| 文件 | 发布信息 | 体系结构特点 |
|---|---|---|
| 物联网标准体系建设指南（2024版）.md | 工信部等，2024 | 基础/技术/建设运维/应用四段式 |
| 国家人工智能产业综合标准化体系建设指南（2024版）.md | 工信部、国标委等，2024 | 基础共性/基础支撑/关键技术/智能产品与服务/赋能新型工业化/行业应用/安全治理七段式 |
| 国家车联网产业标准体系建设指南（智能网联汽车）（2023版）.md | 工信部、国标委，2023 | "三横两纵"技术逻辑架构，3 一级/14 二级/23 三级分类，分两阶段目标 |
| 低空经济标准体系建设指南（2025年版）.md | 市场监管总局等，2025 | 产业链对象式五段（航空器/基础设施/空管/安全监管/应用场景），附带状态列的完整标准体系表 |
| 服务型制造标准体系建设指南（2024）.md | 工信部，2024 | 基础通用/核心要素/业务类型/融合业态应用要素式 |
| 国家数据标准体系建设指南（2024）.md | 国家数据局等，2024 | "供得出、流得动、用得好、保安全"业务主线式七段 |

## concepts/ —— 概念页（190 页，增量生长）

### 基础概念（GB/T 20000.1-2014 术语）

- [标准化的定义](concepts/standardization-definition.md) —— 为获得最佳秩序、促进共同效益而确立条款和编制应用文件的活动
- [标准的定义](concepts/standard-definition.md) —— 经协商一致制定、供共同使用和重复使用的文件
- [标准化文件](concepts/standardizing-document.md) —— 通过标准化活动制定的文件
- [规范性文件](concepts/normative-document.md) —— 提供规则、指南或特性的文件（标准、规范、规程、法规的通称）
- [规程（文件）](concepts/code-of-practice.md) —— 为全生命周期有关阶段推荐良好惯例或程序的文件
- [法规与技术法规](concepts/regulation-and-technical-regulation.md) —— 权力机关通过的有约束力的法律性文件及其与标准的关系
- [技术法规](concepts/technical-regulation.md) —— 直接规定或引用标准提供技术要求的法规
- [标准化对象](concepts/subject-of-standardization.md) —— 需要标准化的主题
- [标准化领域](concepts/field-of-standardization.md) —— 一组相关的标准化对象
- [标准化层次](concepts/level-of-standardization.md) —— 标准化所涉及的地理、政治或经济区域范围
- [国际标准](concepts/international-standard.md) —— 由国际标准化组织或国际标准组织通过并公开发布的标准
- [协商一致](concepts/consensus.md) —— 普遍同意，无重要利益相关方坚持反对
- [最佳秩序与共同效益](concepts/best-order-and-common-benefit.md) —— 标准化的核心目标
- [适用性](concepts/fitness-for-purpose.md) —— 产品、过程或服务适合规定用途的能力
- [兼容性](concepts/compatibility.md) —— 一起使用时不引起不可接受的相互干扰的能力
- [互换性](concepts/interchangeability.md) —— 能代替另一产品并满足同样要求的能力

### 标准的类别与分类

- [标准的分类](concepts/standard-classification.md) —— 按对象、功能、层级等维度对标准的分类
- [强制性标准与推荐性标准](concepts/mandatory-recommended-standard.md) —— 按实施约束力划分的两类标准
- [公标准与私标准](concepts/public-standard-private-standard.md) —— 按制定宗旨划分的两大标准类别
- [基础标准与通用标准](concepts/basic-and-general-standard.md) —— 按适用范围和功能划分的两类标准
- [共性标准与个性标准](concepts/common-and-particular-standard.md) —— 标准体系层次结构中按对象特征的划分

### 条款与助动词

- [条款](concepts/provision.md) —— 规范性文件内容的表述方式（陈述、指示、推荐、要求）
- [条款类型与助动词用法](concepts/provision-types-and-modal-verbs.md) —— 五种条款类型（要求/指示/推荐/允许/陈述）与对应助动词
- [助动词与条款类型](concepts/modal-verbs.md) —— 应/宜/可/不必/能/可能等助动词的规范用法（GB/T 1.1—2020 附录 C）
- [要求](concepts/requirement.md) —— 表达需要满足准则的条款（使用"应"）
- [推荐](concepts/recommendation.md) —— 表达建议或指导的条款（使用"宜"）
- [指示](concepts/instruction.md) —— 表达应执行的行动的条款（祈使句）
- [陈述](concepts/statement.md) —— 表达信息的条款

### 标准的功能类型

- [规范标准](concepts/specification-standard.md) —— 规定要求及证实方法的标准
- [规程标准](concepts/code-of-practice-standard.md) —— 推荐良好惯例或程序的标准
- [指南标准](concepts/guide-standard.md) —— 提供一般性、方向性信息的标准
- [产品标准](concepts/product-standard.md) —— 规定产品要求以保证适用性的标准
- [服务标准](concepts/service-standard.md) —— 规定服务要求以保证适用性的标准
- [术语标准](concepts/terminology-standard.md) —— 界定概念的指称及其定义的标准
- [接口标准](concepts/interface-standard.md) —— 规定互连部位兼容性要求的标准
- [证实方法](concepts/verification-method.md) —— 判定是否满足要求的方法
- [服务质量特性](concepts/service-quality-characteristics.md) —— 描述和量化服务质量的指标

### 标准化文件的结构与编写

- [标准化文件的结构](concepts/structure-of-standard.md) —— 文件的要素、层次、排列方式
- [文件的层次结构](concepts/document-hierarchy.md) —— 部分、章、条、段、列项
- [文件要素的分类](concepts/element-classification.md) —— 要素按功能和性质的多维分类
- [规范性要素与资料性要素](concepts/normative-informative-elements.md) —— 要素的性质分类
- [规范性引用文件](concepts/normative-reference.md) —— 引用其他文件构成规范性内容
- [术语和定义](concepts/terminology-and-definitions.md) —— 界定术语及其含义的章节
- [附录](concepts/annex.md) —— 正文之外的补充内容（规范性/资料性）
- [程序指示](concepts/indication-of-procedure.md) —— 规程标准中提供具体步骤的条款
- [标准名称起草](concepts/standard-name-drafting.md) —— 引导元素、主体元素、补充元素的构成规则
- [标准编写](concepts/standard-writing.md) —— 按规定规则起草标准化文件的过程

### 技术要素选择原则

- [目的导向原则](concepts/purpose-oriented-principle.md) —— 以编制目的为导向识别拟标准化的内容
- [性能特性原则](concepts/performance-principle.md) —— 优先规定性能特性而非设计特性
- [可证实性原则](concepts/verifiability-principle.md) —— 所有要求都应能被证实或验证
- [可追溯/可证实性原则](concepts/traceability-principle.md) —— 规程标准中程序履行应可溯源证实

### 标准体系

- [标准体系](concepts/standard-system.md) —— 标准按内在联系形成的科学有机整体
- [标准体系表](concepts/standard-system-diagram.md) —— 标准体系的结构图与明细表表达
- [标准体系的层次结构](concepts/standard-system-hierarchy.md) —— 标准按覆盖面划分的层次关系
- [行业标准体系建设指南范式](concepts/industry-standard-system-guide.md) —— 部委级行业体系指南的文档结构、量化目标、一级划分六种模式
- [组织级标准体系](concepts/organization-standard-system.md) —— 企业（GB/T 15496）与服务业组织（GB/T 24421.2）的体系模板与构建链条

### 标准体系设计方法

- [标准体系结构](concepts/standard-system-architecture.md) —— 标准体系中各要素按内在联系形成整体的组织关系
- [标准体系结构设计](concepts/standard-system-architecture-design.md) —— 围绕建设目标形成体系框架、明细表和编制说明的设计过程
- [标准体系设计方法组合](concepts/standard-system-design-methods.md) —— 综合使用六维模型、WBS、平行分解、分类法、DoDAF 等方法
- [标准化系统工程六维模型](concepts/standardization-systems-engineering-six-dimensional-model.md) —— 面向标准项目级别和类别确定的多维方法论模型
- [工作分解结构法](concepts/work-breakdown-structure-method.md) —— 将复杂对象逐层分解并映射标准体系结构的方法
- [平行分解法](concepts/parallel-decomposition-method.md) —— 将依存主体层次结构平行转化为标准体系结构的方法
- [属种划分法与过程划分法](concepts/genus-species-and-process-division-method.md) —— 按概念类别或过程规律构建专业标准体系的方法
- [标准体系分类法](concepts/classification-method-for-standard-system.md) —— 按级别、性质、对象、专业领域等特征组织标准类目
- [DoDAF在标准体系设计中的应用](concepts/dodaf-for-standard-system-design.md) —— 用体系结构框架对复杂标准化对象进行多视角分析
- [标准体系视图产品](concepts/standard-system-view-products.md) —— AV-1、OV-1、OV-5a、SvcV-1、StdV-1 等用于体系描述的模型成果
- [服务需求导向的标准体系构建](concepts/service-demand-oriented-standard-system.md) —— 从任务服务需求出发确定标准分类和项目位置
- [标准体系结构设计模型](concepts/standard-system-design-model.md) —— 按要求定义、需求分析、产品设计、产品实现、产品验证推进的设计模型
- [标准体系建设目标](concepts/standard-system-development-objectives.md) —— 标准体系设计的顶层牵引和后续设计基准
- [标准体系需求分析](concepts/standard-system-demand-analysis.md) —— 将标准化对象目标、任务和环境转化为标准需求的过程
- [相关标准体系适用性分析](concepts/related-standard-system-applicability-analysis.md) —— 对现有标准体系或标准群进行覆盖、差异和改进分析
- [标准体系构建原则](concepts/standard-system-construction-principles.md) —— 适用性、系统性、完整性、协调性、先进性等设计准则
- [标准体系构建模式](concepts/standard-system-construction-mode.md) —— 自上而下、自下而上及二者结合的体系形成路径
- [标准体系构建维度](concepts/standard-system-construction-dimensions.md) —— 时间周期、业务领域、技术指标、产品类别等体系展开角度
- [标准体系构建层级](concepts/standard-system-construction-levels.md) —— 标准体系内部层次递进关系及其设置要求
- [标准体系评价与改进](concepts/standard-system-evaluation-and-improvement.md) —— 体系运行后的适用性评价、结构调整和项目优化

### 标准化过程

- [标准的制定过程](concepts/standard-development-process.md) —— 起草、编制、制定、复审、修正、修订等活动
- [标准化技术组织](concepts/standardizing-technical-organization.md) —— TC、SC、WG 等负责标准起草的组织
- [标准的协调](concepts/standard-harmonization.md) —— 不同标准之间的协调关系
- [规范性文件的采用](concepts/adoption-of-standard.md) —— 以另一文件为基础编制文件（等同/修改/非等效）
- [标准化的目的](concepts/standardization-purpose.md) —— 品种控制、兼容性、安全、环保等
- [标准化三角形](concepts/standardization-triangle.md) —— 制定—实施—信息反馈的基本过程模式
- [标准化金字塔](concepts/standardization-pyramid.md) —— 标准化三角形循环迁升的发展模型
- [标准化过程控制](concepts/standardization-process-control.md) —— 以信息反馈为关键环节的过程管理

### 标准化的基本形式

- [标准化的形式](concepts/standardization-forms.md) —— 标准化内容的存在方式总览
- [简化](concepts/simplification.md) —— 缩减类型数目以满足一般需要
- [统一化](concepts/unification.md) —— 把多种表现形态归并为一种
- [通用化](concepts/generalization.md) —— 选择和确定具有互换性的功能单元
- [系列化](concepts/serialization.md) —— 按数列合理排列产品规格
- [组合化](concepts/combination.md) —— 用通用单元拼合不同用途的物品
- [模块化](concepts/modularization.md) —— 用功能模块组合成多种变型产品
- [参数选择和参数分级](concepts/parameter-selection.md) —— 产品标准的核心内容
- [优先数系](concepts/preference-number-system.md) —— 国际统一的基础数值标准
- [模数制](concepts/modular-system.md) —— 在模数基础上制定的尺寸协调标准

### 标准化原理与系统管理

- [标准化原理](concepts/standardization-principles.md) —— 简化、统一、协调、优化四大基本原理
- [系统效应原理](concepts/system-effect-principle.md) —— 系统效应超过个体效应的总和
- [结构优化原理](concepts/structure-optimization-principle.md) —— 要素合理组合产生较好系统效应
- [有序原理](concepts/ordering-principle.md) —— 保持有序性是提高系统功能的基础
- [反馈控制原理](concepts/feedback-control-principle.md) —— 标准系统演化与保持适应性的内在机制
- [综合标准化](concepts/comprehensive-standardization.md) —— 建立标准综合体并贯彻实施的方法
- [标准的双刃剑特征](concepts/standardization-double-edged-sword.md) —— 标准可能产生正面或负面作用

### 标准研制实务

- [标准研制的原则](concepts/standard-drafting-principles.md) —— 七大原则：需求导向、技术先进、安全环保等
- [标准的前期研究](concepts/standard-preliminary-research.md) —— 需求分析、政策分析、协调性分析等
- [标准审查](concepts/standard-examination.md) —— 资料齐全性、程序合法性、内容协调性等审查要点
- [技术审查](concepts/technical-review.md) —— 送审稿审查的会审与函审两种形式

### 企业与服务业组织标准体系

- [企业标准体系总体要求](concepts/enterprise-standard-system-overall-requirements.md) —— 企业标准体系按 PDCA 构建、运行、评价与改进的总体要求
- [企业标准体系需求分析](concepts/enterprise-standard-system-demand-analysis.md) —— 基于相关方需求、标准化现状和适用要求识别企业标准化对象
- [企业标准体系结构](concepts/enterprise-standard-system-structure.md) —— 产品实现、基础保障和岗位标准体系构成的企业标准体系结构
- [产品实现标准体系](concepts/product-realization-standards-system.md) —— 围绕产品和服务实现过程建立的标准子体系
- [基础保障标准体系](concepts/fundamental-supportive-standards-system.md) —— 支撑企业运行和产品实现的基础保障类标准子体系
- [岗位标准体系](concepts/position-standards-system.md) —— 以岗位作业为组成要素、支撑标准落地的标准体系
- [标准明细表](concepts/list-of-standards.md) —— 反映标准在体系中位置及管理信息的标准清单
- [体系编制说明](concepts/system-preparation-explanation.md) —— 说明标准体系构建依据、目标、层次划分和协调关系的文件
- [体系运行](concepts/standard-system-operation.md) —— 标准体系发布后的计划、准备、实施、沟通和持续跟踪活动
- [服务业组织标准体系构建原则](concepts/service-organization-standard-system-construction-principles.md) —— 服务业组织按过程方法、PDCA/SDCA和合规风险思维构建体系的原则
- [标准化方针与目标](concepts/standardization-policy-and-objectives.md) —— 服务业组织开展标准化工作的指导思想和阶段性成果目标
- [服务业组织标准体系表](concepts/service-organization-standard-system-table.md) —— 由结构图、明细表、统计表和编制说明组成的体系表达文件
- [服务通用基础标准体系](concepts/service-general-basic-standard-system.md) —— 服务业组织内普遍使用并具有基础指导意义的标准体系
- [服务提供标准体系](concepts/service-provision-standard-system.md) —— 规范服务供方与顾客接触活动过程的标准体系
- [服务保障标准体系](concepts/service-guarantee-standard-system.md) —— 保障服务和管理有序开展、支撑服务有效提供的标准体系

### 系统与软件工程生命周期过程

- [所关注的系统（SOI）](concepts/system-of-interest.md) —— 系统生存周期过程所围绕分析和管理的目标系统
- [系统元素](concepts/system-element.md) —— 组成系统并能实施以完成特定需求的元素
- [使能系统](concepts/enabling-system.md) —— 在系统生存周期内为 SOI 提供必要服务的系统
- [系统生存周期模型](concepts/system-life-cycle-model.md) —— 表达系统概念、开发、生产、使用、保障和退役的过程框架
- [系统生存周期阶段](concepts/system-life-cycle-stage.md) —— 与系统状态和里程碑决策相关的生存周期期间
- [系统生存周期过程](concepts/system-life-cycle-process.md) —— 用于定义和实施系统生存周期的过程集合
- [过程描述属性](concepts/process-description-attributes.md) —— 用标题、目的、输出、活动和任务描述过程的属性集合
- [过程剪裁](concepts/process-tailoring.md) —— 根据组织和项目条件对标准过程进行选择和调整
- [过程参考模型](concepts/process-reference-model.md) —— 用于过程能力评估的高层级过程目的和输出模型
- [协定过程组](concepts/agreement-process-group.md) —— 组织之间建立和履行产品或服务协定的过程组
- [组织的项目使能过程组](concepts/organizational-project-enabling-process-group.md) —— 组织为项目提供资源、过程和环境支持的过程组
- [技术管理过程组](concepts/technical-management-process-group.md) —— 管理项目技术计划、评估、决策、风险和配置等活动的过程组
- [技术过程组](concepts/technical-process-group.md) —— 将利益相关方需要转化为产品和服务并贯穿全生命周期的过程组
- [过程的并发、迭代与递归应用](concepts/concurrent-iterative-recursive-process-application.md) —— 生命周期过程中过程并发、重复求精和层级递归应用的方式
- [确认与验证](concepts/validation-vs-verification.md) —— 分别确认满足预期用途和验证满足规定要求的活动
- [架构、架构视图与架构视角](concepts/architecture-view-viewpoint.md) —— 系统架构描述中的基本概念及其关系

### 系统工程过程应用与管理

- [系统工程过程（SEP）](concepts/systems-engineering-process.md) —— 贯穿产品生存周期的通用问题解决过程
- [系统工程总体要求](concepts/systems-engineering-overall-requirements.md) —— 规划、实施和控制集成技术工作的总体要求
- [功能体系结构](concepts/functional-architecture.md) —— 功能、子功能及其接口和流条件的编排
- [需求基线](concepts/requirements-baseline.md) —— 经确认并用于后续功能分析和设计控制的需求集合
- [功能需求](concepts/functional-requirement.md) —— 产品或过程为产生所需行为或结果而必须实现的陈述
- [性能需求](concepts/performance-requirement.md) —— 标识功能质量属性或功能性需求实现程度的可测量准则
- [接口规约](concepts/interface-specification.md) —— 描述系统元素公共边界需求和约束的规约
- [集成资源库](concepts/integrated-repository.md) —— 存储所有 SEP 相关信息的资源库
- [集成数据包](concepts/integrated-data-package.md) —— 支持产品生产、测试、分发、运行、支持和处置的数据集合
- [规约树](concepts/specification-tree.md) —— 由规约元素及接口规约组成的层次结构
- [制图树](concepts/drawing-tree.md) —— 表达工程图样或设计图样层次关系的结构
- [系统分解结构（SBS）](concepts/system-breakdown-structure.md) —— 由元素、生存周期过程和人员组成的层次结构
- [有效性测度（MOE）](concepts/measure-of-effectiveness.md) —— 需方用于衡量产品满意程度的度量指标
- [性能测度（MOP）](concepts/measure-of-performance.md) —— 满足有效性测度所需的工程性能测度
- [技术性能测度（TPM）](concepts/technical-performance-measure.md) —— 用于跟踪技术进展和性能风险的技术测度
- [需求分析](concepts/requirements-analysis.md) —— 将利益相关方需求转化为可用于系统设计的需求过程
- [需求确认](concepts/requirements-validation.md) —— 确认需求完整、正确并反映利益相关方期望的过程
- [功能分析](concepts/functional-analysis.md) —— 将需求分解并转化为功能和功能体系结构的过程
- [功能验证](concepts/functional-verification.md) —— 验证功能体系结构满足需求基线的过程
- [合成](concepts/synthesis.md) —— 将需求和功能体系结构转化为设计方案的过程
- [设计验证](concepts/design-verification.md) —— 验证设计方案满足需求和功能体系结构的过程
- [系统分析](concepts/systems-analysis.md) —— 运用分析方法支持权衡、风险和决策的过程
- [控制](concepts/systems-engineering-control.md) —— 对技术活动、基线、接口、风险和数据进行控制的过程
- [并行工程](concepts/concurrent-engineering.md) —— 跨职能并行开展系统工程活动以缩短周期和提高协调性的方式

### 标准实施效益评估

- [标准实施效果评估](concepts/standard-implementation-evaluation.md) —— 对经济、社会、生态效益进行系统评价的方法论
- [模糊综合评价法](concepts/fuzzy-comprehensive-evaluation.md) —— 基于模糊数学的定性转定量评价方法
- [层次分析法](concepts/analytic-hierarchy-process.md) —— 多层次权重确定的通用方法
- [层次分析法评估](concepts/ahp-evaluation.md) —— 层次分析法在标准实施效果评估中的应用（GB/T 3533.2）
- [综合指数评估法](concepts/comprehensive-index-evaluation.md) —— 多指标综合为一个指数的评估方法
- [熵权法](concepts/entropy-weight-method.md) —— 基于信息熵的客观赋权方法
- [KPI对比法](concepts/kpi-comparison-method.md) —— KPI 对比+利益相关方调查的定量定性结合方法
- [DASO全生命周期评估法](concepts/daso-lifecycle-assessment.md) —— 数据采集—模型计算—结果反馈—优化措施评估闭环
- [价值链分析法](concepts/value-chain-analysis.md) —— 沿价值链各环节分解评估标准效益
- [全链条价值分解法](concepts/full-chain-value-decomposition.md) —— 在价值链分析法基础上优化的评估方法
- [ISO标准经济效益评价方法论](concepts/iso-economic-benefits-methodology.md) —— ISO 与罗兰贝格开发的企业层面评价方法
- [标准化的经济效益](concepts/economic-benefits-of-standardization.md) —— 标准制定实施带来的直接和间接经济利益分类

### 标准化经济学

- [标准经济学](concepts/standard-economics.md) —— 标准对创新、贸易、经济增长的影响
- [网络效应](concepts/network-effects.md) —— 产品价值随用户数量增加而增加的现象
- [技术锁定](concepts/technology-lock-in.md) —— 市场被锁定在特定技术标准上难以转换
- [标准与信息不对称](concepts/information-asymmetry-and-standards.md) —— 标准在解决信息不对称中的作用
- [最低限度质量与安全标准](concepts/minimum-quality-standards.md) —— 为解决信息不对称而制定的一类标准
- [兼容性与接口标准](concepts/compatibility-standards.md) —— 确保产品系统协同工作的标准及其经济效应
- [品种简化标准](concepts/variety-reduction-standards.md) —— 通过缩减类型实现规模经济的标准
- [标准与技术创新](concepts/standards-and-innovation.md) —— 标准对创新的促进与抑制双重作用
- [标准与国际贸易](concepts/standards-and-trade.md) —— 标准对贸易的促进与壁垒双重作用
- [标准与经济增长](concepts/standards-and-economic-growth.md) —— 标准对宏观经济增长贡献的定量研究

### 标准化与治理

- [标准化与治理](concepts/standardization-and-governance.md) —— 标准化作为治理形式的理论机制
- [标准作为规制](concepts/standards-as-regulation.md) —— 自愿性标准事实上的规制功能
- [跨国混合权威](concepts/hybrid-authority.md) —— Graz 论标准作为公私混合的跨国权威
- [标准化与服务全球化](concepts/standards-and-services-globalization.md) —— 标准在服务全球化中的角色
- [标准化与无形资产](concepts/standardization-and-intangibles.md) —— 标准化与全球生产中的价值捕获
- [标准化作为控制手段](concepts/standardization-as-control.md) —— 标准化作为分工控制的结构性权力机制
- [标准化自组织](concepts/self-organization-standardization.md) —— 市场主体自发开展标准化活动的机制

### 合格评定

- [合格评定](concepts/conformity-assessment.md) —— 认证、认可、检验、检测等活动
