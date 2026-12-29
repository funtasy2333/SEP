# 知识库索引

语料地图：先在这里确定该查哪个文件，再按需检索章节。

> [!IMPORTANT] 公开与个人知识隔离说明
> 下方 `raw/`（标准原文、书籍 OCR 全文、外部体系建设指南）**不随公开插件分发**，也不在 SEP 仓库内保存。
> 如需核对原文，请通过环境变量 `SES_KNOWLEDGE_DIR` 或 `~/.ses/plugin-config.json` 的 `knowledgeDir` 接入本地自有知识目录（可用 `node scripts/ses-knowledge.cjs status` 检查）。
> 未配置或缺失目标原文时，**必须明确提示“依据不足 / 未核对原文”**，严禁凭记忆编造条文编号或将未核实内容作为审查依据。

`concepts/` 目录为随插件分发的蒸馏概念页，可离线直接查阅。

## 外部本地语料映射：raw/标准/ —— 标准原文（18 份，不随包分发）

| 文件 | 内容 | 什么问题来查它 |
| --- | --- | --- |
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
| GB_T 1.2-2020.md | GB/T 1.2—2020 标准原文，以ISO/IEC标准化文件为基础起草国家标准化文件的规则：一致性程度（等同IDT/修改MOD/非等效NEQ）、双编号、结构调整与技术差异、起草步骤、要素编写 | 查采用国际标准怎么起草、一致性程度判定、双编号规则、助动词翻译规则 |

| GBT 10112-2019 术语工作 原则与方法.md | 客体、概念及其关系、概念体系、定义、指称、术语构成；以OCR为底本并校正已确认识别差异 | 查概念分析、内涵定义、属种与整体部分区别、循环定义、术语选定 |
| GB 3100-1993 国际单位制及其应用.md | SI构成、基本和导出单位、词头、倍数单位、单位名称和符号、并用单位；保留1993版边界 | 查单位选取、组合单位、词头、名称读法、符号书写；历史定义不直接当作最新SI定义 |
| GB 3101-1993 有关量、单位和符号的一般原则.md | 量值、量方程和数值方程、量纲、一贯单位制、字体下标、修约；原PDF标识GB 3101—93，现登记GB/T 3101—1993 | 查量与数值区别、公式单位条件、正斜体、数值与单位间隔、修约规则 |

三项标准的原始OCR和PDF保存在 `raw/标准/原始文件/`；外部知识目录中的入库校核说明（`raw/标准/校核记录/三项基础标准入库校核说明.md`）记录已确认OCR差异、原PDF异常、版本登记与未全量校勘边界。


## raw/书籍/ —— 书籍与资料（23 份）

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

- **标准化战略的理论与实践研究（邝兵）.md** —— 邝兵著（武汉大学出版社，2011），国内较早系统研究标准化战略的专著。全书八章：标准及标准化基本理论→标准化从基础走向战略→基于战略管理理论的标准化战略→企业标准化战略（价值链分析）→国家标准化战略（国际比较）→中国标准化问题及成因→中国实施标准化战略的对策→深圳实践案例。查：标准化战略理论基础、企业/国家标准化战略分析、中国标准化战略对策、战略管理视角下的标准化、标准化对经济贡献的定量评价。

- **The Aims and Principles of Standardization.md** —— 桑德斯（T.R.B. Sanders）著，ISO/STACO 标准化原理经典（英文）。查：标准化的目的（简化/互换性/沟通/符号与代码/总体经济/安全/消费者利益/共同体利益/贸易壁垒）、标准化的七项原则、标准化的主体/方面/级别、标准与质量术语定义。
- **标准化是一门新学科 (（印）魏尔曼（C.Verman）著；中国科学技术情报研究所编辑) .md** —— 魏尔曼著，曾任印度标准学会领导人、ISO 副主席，1980 中文版。查：标准化空间三维模型（专业/内容/级别）、利益团体四类、标准化的内容十类、标准分级体系（个别/企业/行业/国家/国际+地区级）、标准的贯彻实施、质量检定标志、说明性标签、装船前检查、消费者标准、发展中国家标准化、超标准化。
- **Standards Recipes for Reality (Lawrence Busch).md** —— Busch 著（MIT Press 2011），STS 领域标准研究代表作。查：标准的四种类型（奥林匹克/过滤器/等级/分类）、可通约性与耦合、标准—测试—指标三分、标准层级、标准的客观性（五种观念）、标准与制裁（连续谱）、三方认证体制 TSR、标准与量化、标准的权力（匿名/自然化/顺手性）。
- **World Development Report 2025-STANDARDS for DEVELOPMENT.md** —— 世界银行 2025 旗舰报告。查：适应—对齐—主导框架（Adapt-Align-Author）、雄心—能力匹配模型、标准作为发展的核心基础设施、质量基础设施（计量/标准化/合格评定/认可/市场监督）、标准的政策工具箱（五种用法）、分层标准、基于标准的治理、东亚三国标准战略、标准类型学、国际标准治理失衡与改革建议。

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

## concepts/ —— 概念页（287 页，增量生长）

### 术语工作与概念分析（GB/T 10112—2019）

- [客体（术语学）](concepts/object-in-terminology.md) —— 术语工作所处理的可感知或可想象的事物
- [概念（术语学）](concepts/concept-in-terminology.md) —— 术语工作中，概念是特定语境或专业领域内客体在人们心理上的反映，也是组织专业知识的知识单元
- [一般概念](concepts/general-concept.md) —— 反映两个或多个客体的概念，这些客体因具有某些共同性质而归为同一类别
- [个体概念](concepts/individual-concept.md) —— 反映单一客体的概念；客体虽由多个部分构成，但在所讨论语境中作为单一整体处理时，也可对应个体概念
- [概念特征](concepts/characteristic-of-concept.md) —— 由客体性质抽象而得、参与形成概念的认识成分
- [概念内涵](concepts/concept-intension.md) —— 作为整体构成某个概念的一组特征
- [概念外延](concepts/concept-extension.md) —— 被抽象为某个概念的客体集合
- [属种关系](concepts/generic-relation.md) —— 概念之间的一种层级关系：种概念继承属概念的全部特征，并具有用于区分的附加特征
- [整体与部分关系](concepts/partitive-relation.md) —— 上位概念表示整体、下位概念表示该整体组成部分的一种层级关系
- [关联关系（术语学）](concepts/associative-relation.md) —— 借助经验在概念之间建立的非层级关系
- [概念体系](concepts/concept-system.md) —— 依据概念之间的关系形成的结构化概念集合，反映特定专业领域的知识组织
- [内涵定义](concepts/intensional-definition.md) —— 通过直接上位概念与区别特征界定概念的定义形式
- [定义替代原则](concepts/definition-substitution-principle.md) —— 通过以定义替换文本中的相应指称，检验替换后是否发生意义改变或信息丢失的定义检查方法
- [循环定义](concepts/circular-definition.md) —— 定义依赖自身或相互依赖的定义而无法有效揭示概念特征的情况
- [外延定义](concepts/extensional-definition.md) —— 通过列举相应下位概念界定上位概念的定义形式
- [指称](concepts/designation.md) —— 以语言或非语言形式表示概念的表达手段
- [术语与概念的对应](concepts/term-concept-correspondence.md) —— 在给定专业领域、语言和语境中管理术语与概念的对应关系，以降低异义、同义和准同义引起的沟通歧义
- [术语构成原则](concepts/term-formation-principles.md) —— 创制或选择术语和名称时，使表达与概念体系、语言规律和实际沟通需要相协调的原则
- [术语资源](concepts/terminological-resource.md) —— 包含独立条目、以专门语言记录概念，并使用一种或多种人类语言提供相关数据的文本或数据资源
- [约定定义](concepts/stipulative-definition.md) —— 为特定目的、在限定场合下赋予某一词汇特定含义的定义

### 国际单位制及单位应用（GB 3100—1993）

- [国际单位制（SI）](concepts/international-system-of-units.md) —— 由基本单位、导出单位及其十进倍数和分数单位构成的国际单位体系
- [SI基本单位](concepts/si-base-unit.md) —— 国际单位制中与所选七个基本量对应的基本单位
- [SI导出单位](concepts/si-derived-unit.md) —— 由SI基本单位按代数形式表示的单位
- [SI词头](concepts/si-prefix.md) —— 加在单位之前、用于构成十进倍数和分数单位的名称与符号
- [单位的倍数与分数单位](concepts/multiples-and-submultiples-of-units.md) —— 由词头与单位结合形成的十进倍数单位或分数单位，用于使量的数值在特定应用中便于表达和比较
- [单位名称](concepts/unit-name.md) —— 用于口述和叙述性文字的计量单位语言名称
- [单位符号](concepts/unit-symbol.md) —— 表示计量单位的规定符号
- [可与SI并用的非SI单位](concepts/non-si-units-used-with-si.md) —— 处于国际单位制以外，但在规定范围和条件下可与SI单位并用的单位

### 量、符号与数字表达（GB/T 3101—1993）

- [物理量](concepts/physical-quantity.md) —— 用于定量描述物理现象的量
- [量值与数值](concepts/quantity-value.md) —— 一个量可用数值与单位的乘积表达
- [量方程式](concepts/quantity-equation.md) —— 以量符号表示量之间关系的方程式，其形式不依赖所选单位
- [数值方程式](concepts/numerical-value-equation.md) —— 描述以特定单位表示的量的数值之间关系的方程式
- [量的量纲](concepts/dimension-of-quantity.md) —— 在选定量制中，以基本量的量纲乘方之积表达某一量与基本量之间关系的形式
- [一贯单位制](concepts/coherent-system-of-units.md) —— 相对于给定量制和方程组，各导出单位由基本单位按相应代数关系组成、且单位方程不引入非1数字因数的单位制
- [量的符号](concepts/quantity-symbol.md) —— 用于在公式及叙述中表示量的字母符号，通常采用单个拉丁或希腊字母，也可带下标或其他说明标记
- [量符号的下标](concepts/quantity-subscript.md) —— 附于量符号，用以区分不同量、应用条件或不同取值的标记
- [量纲一的量](concepts/dimension-one-quantity.md) —— 在给定量制中，所有基本量纲指数均为零、量纲积为1的量
- [数的修约](concepts/numerical-rounding.md) —— 用所选修约区间的某个整数倍替代已知数的数据处理方法
- [物理量命名用语](concepts/physical-quantity-naming.md) —— 通过“系数”“因数”“比”“比量”“密度”“摩尔”等用语，提示物理量之间关系与运算结构的命名方法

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
- [规范类标准编写知识](concepts/规范类标准编写知识.md) —— 基于 9 份 GB/T 规范标准归纳的规范类标准结构骨架与编写实务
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
- [一致性程度](concepts/consistency-degree.md) —— 国家标准化文件与ISO/IEC文件一致性程度的三个等级（IDT/MOD/NEQ）及判定规则
- [双编号](concepts/double-numbering.md) —— 等同采用时「GB/T xxxx—20xx/ISO xxxxx:20xx」的双编号格式
- [反之亦然原则](concepts/vice-versa-principle.md) —— 等同采用时符合国标即符合ISO/IEC文件的双向等效原则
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
- [标准化战略](concepts/standardization-strategy.md) —— 将标准化提升至战略高度、获取持续竞争优势的全局性谋划（企业/国家层面）
- [标准化作用的定量评价](concepts/standardization-quantitative-evaluation.md) —— 德国/英国/中国的标准化对经济增长贡献率实证研究及邝兵的评述
- [企业标准化战略（价值链视角）](concepts/enterprise-standardization-strategy-value-chain.md) —— 运用波特价值链理论分析标准化在企业九种价值活动中的战略作用和五个战略意义
- [中国标准化战略对策](concepts/china-standardization-strategy-measures.md) —— 邝兵提出的指导思想、四大发展取向与六大工程
- [从经济学角度对标准化作用的再认识](concepts/standardization-economic-perspective.md) —— 邝兵从技术创新/交易成本/国际贸易/可持续发展四维度阐述标准化战略的经济学基础
- [战略管理理论视角下的标准化战略](concepts/standardization-strategic-management.md) —— 从战略管理理论的演变轨迹论证标准化成为战略的必然性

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

### 标准的社会学研究（Busch《Standards: Recipes for Reality》）

- [标准的四种类型](concepts/four-types-of-standards.md) —— 奥林匹克式/过滤器/等级/分类四类型及模糊集合关系
- [可通约性与耦合](concepts/commensurability-and-coupling.md) —— 标准间可换算程度、物理连接与通信捆绑形成的耦合与路径依赖
- [标准、测试与指标](concepts/standards-tests-and-indicators.md) —— 标准、测试、指标三分及测试的七特征
- [标准与隐喻](concepts/standards-and-metaphors.md) —— 标准是"测量过的比较"、物质化隐喻
- [标准层级](concepts/layers-of-standardization.md) —— 多重标准化嵌套网络、任一环节缺失动摇整体有效性
- [标准的客观性](concepts/objectivity-of-standards.md) —— 五种客观性观念、客观性是"社会克隆的胜利"
- [标准与制裁](concepts/standards-and-sanctions.md) —— 制裁连续谱（required/prescribed/noted/proscribed/prohibited）与软法
- [三方认证体制](concepts/tripartite-standards-regime.md) —— 标准+认证+认可的替代治理模式、第一/二/三方认证
- [标准与量化](concepts/quantification-and-standards.md) —— 量化利弊、量化四害、统计治国术
- [标准的权力](concepts/power-of-standards.md) —— 标准权力的匿名性、自然化与顺手性

### 标准化原理与实务（Verman《标准化是一门新学科》）

- [标准化空间](concepts/standardization-space.md) —— 专业（领域）/内容/级别三维模型与第五属性时间
- [利益团体](concepts/interest-groups.md) —— 生产者/商人/消费者/技术人员四类标准利益团体
- [标准化的内容](concepts/standardization-content.md) —— 标准化空间Y轴的十类内容与基础标准
- [标准分级体系](concepts/standard-level-system.md) —— 个别/企业/行业/国家/国际五级+地区级、双向渠道
- [个别级标准](concepts/individual-level-standard.md) —— 为特殊需要专门制订的基本级别标准
- [标准的贯彻实施](concepts/standard-implementation.md) —— 宣传、教育、政府采购、法律纳入等贯彻手段
- [质量检定标志](concepts/certification-marking.md) —— 第三者保证、检定商标、质量管理制度与费用
- [说明性标签](concepts/informative-label.md) —— 如实标注实测性能、与检定标志的并存共荣
- [装船前检查](concepts/pre-shipment-inspection.md) —— 出口国强制装船前质量数量检查制度
- [消费者标准](concepts/consumer-standard.md) —— 用性能评判质量、消费者四权与配套制度
- [发展中国家标准化](concepts/standardization-in-developing-countries.md) —— 标准化作为基础结构、四步采用次序
- [超标准化](concepts/over-standardization.md) —— 超标准化比低标准化更危险、六种典型情形

### 标准化的目的与原理（ISO/STACO 桑德斯《The Aims and Principles of Standardization》）

- [桑德斯七原则](concepts/sanders-seven-principles.md) —— 简化/协商一致/实施/选择与固定/定期复审/要求与试验方法匹配/强制实施七原则
- [标准化的六大目的](concepts/standardization-six-aims.md) —— 简化/沟通/总体经济性/安全健康/消费者与社区利益/消除贸易壁垒
- [标准的选择与固定](concepts/standard-selection-and-fixing.md) —— 桑德斯原则4：选择最适当对象并在一段时期内固定
- [标准的定期复审与修订](concepts/standards-review-and-revision.md) —— 桑德斯原则5：五年检查、十年内可能实质性修订
- [要求与试验方法的匹配](concepts/requirement-and-test-method.md) —— 桑德斯原则6：规格须含符合性判定方法与试验说明
- [标准化方面](concepts/standardization-aspect.md) —— 对象须满足的一组要求/条件，对象—方面—级别三维之Y轴
- [功能互换性](concepts/functional-interchangeability.md) —— 影响操作的特性标准化到必要精度即可互换
- [作为管理工具的标准化](concepts/standardization-as-management-tool.md) —— 轮毂—轮辐模型、价值分析、优先级记点法与经验曲线
- [消费者与标准化](concepts/consumer-and-standardization.md) —— 消费者运动、认证标志、信息标签、比较试验
- [质量、质量控制与可靠性](concepts/quality-and-reliability.md) —— 质量/质控/质量保证定义、统计抽样与可靠性量化
- [标准的沟通功能](concepts/communication-function-of-standards.md) —— 制造者与顾客的沟通手段、符号与代码、设计数据库
- [法规援用标准原则](concepts/reference-to-standards-principle.md) —— 立法援用标准而非分立技术法规、标准缺失本身即贸易壁垒
- [企业标准手册](concepts/company-standards-book.md) —— 企业标准化的成文载体、设计部门为轮毂、品种收缩版
- [国际标准制定程序](concepts/international-standard-development-process.md) —— DP→DIS→理事会、75%赞成票、五年复审

### 标准与发展（世界银行《World Development Report 2025》）

- [适应—对齐—主导框架](concepts/adapt-align-author-framework.md) —— 国家标准战略演进三阶段、雄心—能力平衡
- [标准作为发展的核心基础设施](concepts/standards-as-development-infrastructure.md) —— 计量/兼容/质量三大功能与四个发展杠杆
- [标准与福祉：健康与教育](concepts/standards-for-human-capital.md) —— 投入/过程/测量标准、能力匹配逐步提高门槛
- [标准与金融、环境稳定](concepts/standards-for-stability.md) —— 金融与环境标准作为风险管理工具
- [基于标准的治理](concepts/standards-based-governance.md) —— 预算/招聘/采购三类治理标准、从经验治理到标准治理
- [质量基础设施](concepts/quality-infrastructure.md) —— 计量/标准化/合格评定/认可/市场监督系统与建设顺序
- [标准的政策工具箱](concepts/standards-as-policy-toolbox.md) —— 五种标准用法光谱、"法律写结果、标准写细节"
- [分层标准](concepts/tiered-standards.md) —— 同一标准分层级、通往国际标准的"扶梯"
- [东亚标准战略比较](concepts/east-asia-standard-strategy.md) —— 日韩中三国从标准接受者到标准制定者
- [标准的历史演进视角](concepts/history-of-standards.md) —— 计量/质量/兼容三类标准的演进与精度阶梯
- [标准类型学](concepts/standards-typology.md) —— WDR 定义四要素、六维分类、三类核心功能标准
- [标准的国际治理与合作](concepts/international-standards-governance.md) —— ISO/IEC/ITU 体系、参与失衡与全球共同体建议
