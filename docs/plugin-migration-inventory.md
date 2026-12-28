# SES 标准化专家一体化插件迁移台账（Issue #179）

> 唯一迁移基准：Codex 已安装的 `standard-expert@standard-expert-marketplace`（`0.1.0`）。
> 本地只读快照保存在工作区外的对话 scratch 目录，已执行 `chmod -R a-w`。
> 快照文件总数：282 个，总体积：12,921,106 字节。

## 外部依赖与运行前置

| 模块 | 脚本/能力 | 外部依赖 | 缺失时行为 |
| --- | --- | --- | --- |
| `doc-format-review` | `scripts/extract_format.py` | Python 3 + `python-docx` | 明确报错并提示安装 `python-docx`，不影响其他技能 |
| `doc-format-review` | `scripts/pdf_to_images.py` | Python 3 + `pdf2image` + `poppler-utils` (`pdftoppm`) | 明确报错并提示安装依赖，不影响 DOCX 格式审查 |
| `ses-editor` / `ses-plugin-mcp` | MCP 桥接与批处理 | Node.js >= 20.19.0（便携版 SES 内置 Node） | 缺失或版本不兼容时保留离线发现，业务调用返回结构化 503 |

## 分类统计

- `adapted`：6 个文件
- `adapted-relocated-user-writable`：1 个文件
- `excluded-metadata`：1 个文件
- `excluded-restricted`：38 个文件
- `migrated`：231 个文件
- `replaced-by-multi-host-manifest`：4 个文件
- `replaced-by-repo`：1 个文件

## 逐项迁移清单

| 原相对路径 | 字节数 | SHA-256 (前12位) | 迁移状态 | 去向与说明 |
| --- | ---: | --- | --- | --- |
| `.agents/plugins/marketplace.json` | 391 | `edb3cafefb5c` | `replaced-by-multi-host-manifest` | 重构为 5 规范（Codex / Claude Code / Antigravity / WorkBuddy / Open Agent Plugins v1.1.0）清单与市场文件 |
| `.claude-plugin/marketplace.json` | 459 | `f40a730ef0b8` | `replaced-by-multi-host-manifest` | 重构为 5 规范（Codex / Claude Code / Antigravity / WorkBuddy / Open Agent Plugins v1.1.0）清单与市场文件 |
| `.claude-plugin/plugin.json` | 373 | `6cc188bb8ca7` | `replaced-by-multi-host-manifest` | 重构为 5 规范（Codex / Claude Code / Antigravity / WorkBuddy / Open Agent Plugins v1.1.0）清单与市场文件 |
| `.codex-marketplace-install.json` | 198 | `1d5728c86dcf` | `excluded-metadata` | Codex 安装缓存元数据，不纳入源码或发行包 |
| `.codex-plugin/plugin.json` | 856 | `a8bfffe541a2` | `replaced-by-multi-host-manifest` | 重构为 5 规范（Codex / Claude Code / Antigravity / WorkBuddy / Open Agent Plugins v1.1.0）清单与市场文件 |
| `.gitignore` | 51 | `98c18ea5a514` | `replaced-by-repo` | 由 SEP 根 .gitignore 统一管理 |
| `AGENTS.md` | 5,426 | `eb7b5554fadf` | `adapted` | 适配 SEP 一体化插件、外部只读知识目录、用户可写经验库与多宿主说明 |
| `PLUGIN.md` | 2,344 | `35c34346c0dc` | `adapted` | 适配 SEP 一体化插件、外部只读知识目录、用户可写经验库与多宿主说明 |
| `README.md` | 8,652 | `c64cd00a65fe` | `adapted` | 适配 SEP 一体化插件、外部只读知识目录、用户可写经验库与多宿主说明 |
| `skills/doc-format-review/SKILL.md` | 7,728 | `582610d0f13b` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/doc-format-review/references/contract_rules.md` | 2,480 | `e7ba21370e6c` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/doc-format-review/references/gongwen_rules.md` | 2,867 | `dbe6150021e1` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/doc-format-review/references/report_rules.md` | 2,498 | `f47797bb59ff` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/doc-format-review/references/standard_rules.md` | 2,913 | `00923a752715` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/doc-format-review/scripts/extract_format.py` | 16,964 | `912cb82b3653` | `migrated` | Python 辅助脚本；外部可选依赖 python-docx / pdf2image + poppler |
| `skills/doc-format-review/scripts/pdf_to_images.py` | 2,576 | `47dd1bd54e25` | `migrated` | Python 辅助脚本；外部可选依赖 python-docx / pdf2image + poppler |
| `skills/standard-editor/SKILL.md` | 6,917 | `60922d134f5b` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-editor/references/drafting-checklist.md` | 6,368 | `734fd3ef5823` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-editor/references/elements-rules.md` | 9,102 | `b0aead9262d1` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-editor/references/figures-tables-annexes.md` | 5,976 | `1bed749f9a87` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-editor/references/functional-types.md` | 19,822 | `baac98be7237` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-editor/references/structure-rules.md` | 7,501 | `3190e88f85bd` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-editor/references/systems-engineering.md` | 7,299 | `07f89f465e2a` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-editor/references/wording-rules.md` | 7,603 | `343ee0acda8e` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-expert/SKILL.md` | 1,162 | `72ef4038030c` | `adapted` | 升级为统一轻量入口，路由标准化知识、专业流程与新增 ses-editor |
| `skills/standard-review/SKILL.md` | 27,923 | `836105457911` | `adapted` | 接入审查→授权筛选→身份版本核对→SES写入→校验→回读复核→对账报告闭环 |
| `skills/standard-review/references/compile-explanation-review.md` | 5,680 | `14bf745abf34` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/docx-preprocess-fallback-and-standard-status.md` | 2,130 | `d593d5df1643` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/domain-agriculture.md` | 1,230 | `b4f5a96c6379` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/domain-industrial.md` | 1,365 | `cb6ab7c49a17` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/domain-it.md` | 1,738 | `47710e61b4e3` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/domain-public.md` | 1,692 | `507bf5ae295e` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/domain-service-industry.md` | 1,364 | `dd38c840f6ea` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/evaluation-standard-review.md` | 3,577 | `0aa8f0caaf43` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/gb-t1-1-checklist.md` | 35,769 | `52e2bbe06c5e` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/ics-ccs-codes.md` | 16,306 | `b626d2d8fdc1` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/pdf-ocr-markdown.md` | 1,910 | `6149debbdcea` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/type-guideline.md` | 15,682 | `d40ada092bfb` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/type-management.md` | 2,140 | `3de74deb8dfa` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/type-normative.md` | 21,731 | `3cfb52fa0d52` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/type-procedure.md` | 9,452 | `56be6ed8715e` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/type-product.md` | 8,922 | `35d6681e4eb8` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review/references/type-service.md` | 2,604 | `f947d007d12c` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review-trainer/SKILL.md` | 11,993 | `78ff26db1684` | `adapted-relocated-user-writable` | 改为写入用户可写目录（SES_USER_KNOWLEDGE_DIR / ~/.ses/standard-expert/），插件缓存保持只读 |
| `skills/standard-review-trainer/expert-knowledge-README.md` | 1,579 | `1e18eaab8d87` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-review-trainer/standard-review-patch.md` | 1,262 | `0193ca53e34a` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-system-construct/SKILL.md` | 8,212 | `62b054ac6875` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-system-construct/references/construction-rules.md` | 3,900 | `fc1a13690d17` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-system-construct/references/industry-guide-patterns.md` | 7,609 | `da696149989c` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-system-construct/references/org-system-patterns.md` | 8,764 | `849178381ad0` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-system-construct/references/system-table-rules.md` | 5,089 | `83b9a77b610e` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `skills/standard-system-construct/references/systems-engineering.md` | 7,919 | `89f9e61fb0a2` | `migrated` | 可分发专业技能与参考资料（修复包内相对路径） |
| `wiki/INDEX.md` | 33,569 | `fa175370c76c` | `adapted` | 保留 concepts 索引与语料映射，明确 raw/ 外置及缺失时提示依据不足 |
| `wiki/concepts/adoption-of-standard.md` | 1,006 | `48e676f4e51c` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/agreement-process-group.md` | 1,321 | `8eda7866c6b3` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/ahp-evaluation.md` | 1,433 | `f699fe40f20d` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/analytic-hierarchy-process.md` | 869 | `56578da29cb9` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/annex.md` | 995 | `08c3a570f83f` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/architecture-view-viewpoint.md` | 1,930 | `1aec947dd8a4` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/basic-and-general-standard.md` | 1,224 | `d6a8076be8bd` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/best-order-and-common-benefit.md` | 920 | `97b2cacd0037` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/classification-method-for-standard-system.md` | 1,354 | `c48192d131a0` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/code-of-practice-standard.md` | 1,162 | `026b9467ed9b` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/code-of-practice.md` | 662 | `fe7d7f8536ec` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/combination.md` | 811 | `ff0f17dec30a` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/common-and-particular-standard.md` | 1,237 | `37aca4bd17d0` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/compatibility-standards.md` | 2,231 | `bbbe4ee2e8db` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/compatibility.md` | 709 | `6ac61deed531` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/comprehensive-index-evaluation.md` | 736 | `e6957a9798d0` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/comprehensive-standardization.md` | 837 | `d9fe96f52f6d` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/concurrent-engineering.md` | 1,152 | `32a08103660a` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/concurrent-iterative-recursive-process-application.md` | 1,823 | `d1063265af7a` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/conformity-assessment.md` | 941 | `66009bce8e9f` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/consensus.md` | 803 | `bed1e90e81f7` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/daso-lifecycle-assessment.md` | 2,155 | `7119a22c4006` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/design-verification.md` | 1,194 | `6522b1585039` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/document-hierarchy.md` | 1,299 | `7dc4abd1af27` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/dodaf-for-standard-system-design.md` | 1,743 | `b7779d01adca` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/drawing-tree.md` | 920 | `97aed4a81bcb` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/economic-benefits-of-standardization.md` | 2,385 | `9ea048126eb3` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/element-classification.md` | 2,117 | `d24144e44c9c` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/enabling-system.md` | 1,293 | `325a8a3eae91` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/enterprise-standard-system-demand-analysis.md` | 1,387 | `4f8153a59162` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/enterprise-standard-system-overall-requirements.md` | 1,323 | `309c69185cb0` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/enterprise-standard-system-structure.md` | 1,284 | `a0e27b245372` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/entropy-weight-method.md` | 1,929 | `342fd348f369` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/feedback-control-principle.md` | 1,301 | `cef76561fed1` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/field-of-standardization.md` | 593 | `86a724227708` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/fitness-for-purpose.md` | 779 | `c09101ee25f6` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/full-chain-value-decomposition.md` | 2,228 | `4b392ff9181a` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/functional-analysis.md` | 1,030 | `784dcd0324a7` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/functional-architecture.md` | 1,082 | `4ed48f12b2b2` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/functional-requirement.md` | 998 | `94c4592f417c` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/functional-verification.md` | 1,122 | `3128a83df87f` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/fundamental-supportive-standards-system.md` | 1,201 | `15f7fe807ed0` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/fuzzy-comprehensive-evaluation.md` | 960 | `9fed34513dff` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/generalization.md` | 886 | `4d0b253f3022` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/genus-species-and-process-division-method.md` | 1,322 | `3879d2376516` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/guide-standard.md` | 1,061 | `0153f2bf5bdc` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/hybrid-authority.md` | 2,291 | `10ec8c6e7dc0` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/indication-of-procedure.md` | 733 | `155618314a40` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/industry-standard-system-guide.md` | 2,279 | `311d311fa905` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/information-asymmetry-and-standards.md` | 2,476 | `2839a20753aa` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/instruction.md` | 816 | `c4d33ebcb619` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/integrated-data-package.md` | 1,121 | `c6a675ab2b47` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/integrated-repository.md` | 1,400 | `03b1d2d4382e` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/interchangeability.md` | 680 | `f52ffdb251ee` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/interface-specification.md` | 1,101 | `91071f036a08` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/interface-standard.md` | 503 | `65632c2f37e8` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/international-standard.md` | 731 | `47eb8a89299c` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/iso-economic-benefits-methodology.md` | 2,434 | `7fbd08ace7cd` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/kpi-comparison-method.md` | 1,979 | `78ecb81382e1` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/level-of-standardization.md` | 981 | `ac46fad9de39` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/list-of-standards.md` | 1,719 | `dfcc6d7b9c84` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/mandatory-recommended-standard.md` | 1,468 | `97fa5574a155` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/measure-of-effectiveness.md` | 1,075 | `6460b88b8fde` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/measure-of-performance.md` | 960 | `1d2526511d7c` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/minimum-quality-standards.md` | 2,224 | `2616c948a17a` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/modal-verbs.md` | 1,598 | `0f6a6e459cea` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/modular-system.md` | 1,113 | `5d122c55daea` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/modularization.md` | 898 | `dba620e0d101` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/network-effects.md` | 2,298 | `cd25ca05e56a` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/normative-document.md` | 735 | `a0de2966aece` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/normative-informative-elements.md` | 986 | `2725a124862a` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/normative-reference.md` | 1,173 | `21fc4210a00f` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/ordering-principle.md` | 872 | `35712efa0725` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/organization-standard-system.md` | 2,385 | `635f0ece9a93` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/organizational-project-enabling-process-group.md` | 1,498 | `5deb5cf8a087` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/parallel-decomposition-method.md` | 1,292 | `a4cd87a00da4` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/parameter-selection.md` | 1,261 | `d18cc0361d50` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/performance-principle.md` | 989 | `17d6d8efc0a8` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/performance-requirement.md` | 1,099 | `af52a5911fb8` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/position-standards-system.md` | 1,827 | `01e893e06b83` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/preference-number-system.md` | 1,126 | `2869f8da1da4` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/process-description-attributes.md` | 1,085 | `e5307b77f3fb` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/process-reference-model.md` | 1,298 | `7754317ce5ea` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/process-tailoring.md` | 1,448 | `a6458266b336` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/product-realization-standards-system.md` | 972 | `289b19340529` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/product-standard.md` | 1,334 | `bf8d37ca8e51` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/provision-types-and-modal-verbs.md` | 2,509 | `ac2206b6ec90` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/provision.md` | 890 | `b701bb095805` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/public-standard-private-standard.md` | 1,289 | `3e30ff8c51d1` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/purpose-oriented-principle.md` | 1,177 | `bcc6fb1d36a8` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/recommendation.md` | 829 | `614b5e76f3a8` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/regulation-and-technical-regulation.md` | 1,112 | `d0d1a1ecc5f6` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/related-standard-system-applicability-analysis.md` | 1,328 | `2f7a2ec5d1d2` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/requirement.md` | 932 | `a9d476942e62` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/requirements-analysis.md` | 1,096 | `fcd4f85f5336` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/requirements-baseline.md` | 1,359 | `764b78ee361c` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/requirements-validation.md` | 1,108 | `9d68c723a5e2` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/self-organization-standardization.md` | 2,388 | `0c733ea7841c` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/serialization.md` | 937 | `fc67c9988b73` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/service-demand-oriented-standard-system.md` | 1,402 | `84c6c3889bb5` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/service-general-basic-standard-system.md` | 1,676 | `2cb526c915a8` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/service-guarantee-standard-system.md` | 1,636 | `353f7b056c98` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/service-organization-standard-system-construction-principles.md` | 1,544 | `c0c0750b4d16` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/service-organization-standard-system-table.md` | 1,701 | `bc783a11631d` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/service-provision-standard-system.md` | 1,598 | `a7a8932983ae` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/service-quality-characteristics.md` | 885 | `c4dc749ce498` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/service-standard.md` | 1,125 | `49f1e0301ce1` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/simplification.md` | 1,038 | `a391fffb8cc2` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/specification-standard.md` | 1,293 | `7bbf6c8c00bc` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/specification-tree.md` | 1,077 | `52948ba74301` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-classification.md` | 1,759 | `0a32a2d6887d` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-definition.md` | 1,265 | `9c9d1ad13ea7` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-development-process.md` | 1,206 | `cd736acff850` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-drafting-principles.md` | 1,206 | `5b2d144c5b27` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-economics.md` | 969 | `5dae47a939a0` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-examination.md` | 870 | `a43384aacf78` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-harmonization.md` | 982 | `f012a2ae1549` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-implementation-evaluation.md` | 1,544 | `e95f9fef1a4f` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-name-drafting.md` | 1,275 | `a8df424b5ca6` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-preliminary-research.md` | 915 | `af239ef7be7e` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-architecture-design.md` | 1,448 | `ae93d002a303` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-architecture.md` | 1,414 | `4a881f3e48d4` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-construction-dimensions.md` | 1,345 | `80c8b9d31c76` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-construction-levels.md` | 1,236 | `cd7968d62765` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-construction-mode.md` | 1,351 | `882ef73acf22` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-construction-principles.md` | 1,518 | `66f597ee851b` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-demand-analysis.md` | 1,358 | `a7dd5af3039f` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-design-methods.md` | 1,633 | `bb5a0eff161d` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-design-model.md` | 1,444 | `fd00656ff7bc` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-development-objectives.md` | 1,313 | `0e821433f66e` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-diagram.md` | 856 | `a7c44bd3363e` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-evaluation-and-improvement.md` | 1,342 | `2056f450d515` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-hierarchy.md` | 820 | `9ca2d9f05a76` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-operation.md` | 1,428 | `40b4faff6a36` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system-view-products.md` | 1,442 | `49bcd8a6e108` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-system.md` | 1,064 | `3b08ec7c9186` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standard-writing.md` | 1,026 | `8cea3f4088f2` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-and-governance.md` | 2,518 | `05906024ba7c` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-and-intangibles.md` | 2,470 | `03c4e072481b` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-as-control.md` | 2,459 | `3f346fda861e` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-definition.md` | 1,029 | `a1eae643d434` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-double-edged-sword.md` | 1,313 | `6b5ee426008d` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-forms.md` | 1,311 | `7ce8d1a38208` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-policy-and-objectives.md` | 1,817 | `b7df2aba8a5d` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-principles.md` | 2,318 | `5cb46aa18b32` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-process-control.md` | 1,351 | `8ec8ce614a52` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-purpose.md` | 1,125 | `d578c69c1b87` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-pyramid.md` | 1,104 | `5c9f946aaa88` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-systems-engineering-six-dimensional-model.md` | 1,409 | `df1509d18b4b` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardization-triangle.md` | 1,088 | `72a314622736` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardizing-document.md` | 928 | `e3b919434bb6` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standardizing-technical-organization.md` | 915 | `b9c8d8daf86b` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standards-and-economic-growth.md` | 2,284 | `81f7962394d7` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standards-and-innovation.md` | 2,634 | `4b7f4feb5068` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standards-and-services-globalization.md` | 2,327 | `7685814e2f04` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standards-and-trade.md` | 2,245 | `324efb08eb1b` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/standards-as-regulation.md` | 2,203 | `bd0c546ea49f` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/statement.md` | 788 | `fc339c9a5ac9` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/structure-of-standard.md` | 1,116 | `66b39eb4df70` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/structure-optimization-principle.md` | 759 | `0b299e87abe7` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/subject-of-standardization.md` | 813 | `150cfa445c88` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/synthesis.md` | 1,057 | `14f8331925a4` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/system-breakdown-structure.md` | 1,190 | `87d5aadfe0b2` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/system-effect-principle.md` | 987 | `9c77884ad8c7` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/system-element.md` | 1,405 | `bed6ed9489fc` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/system-life-cycle-model.md` | 1,435 | `da6241ac295b` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/system-life-cycle-process.md` | 1,672 | `161737413604` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/system-life-cycle-stage.md` | 1,377 | `30f7a773a86e` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/system-of-interest.md` | 1,462 | `a351298c969a` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/system-preparation-explanation.md` | 1,624 | `0023baad6914` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/systems-analysis.md` | 1,241 | `69f6293fbffc` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/systems-engineering-control.md` | 1,215 | `bb50e1f61797` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/systems-engineering-overall-requirements.md` | 1,218 | `c829b391c2ea` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/systems-engineering-process.md` | 1,289 | `6f586ee9a1cf` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/technical-management-process-group.md` | 1,561 | `b8c346718489` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/technical-performance-measure.md` | 1,130 | `15d61f52477f` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/technical-process-group.md` | 1,733 | `ad6e30c918c2` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/technical-regulation.md` | 859 | `28b947ef089f` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/technical-review.md` | 1,246 | `2974eef41f6c` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/technology-lock-in.md` | 2,011 | `32c1a767afeb` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/terminology-and-definitions.md` | 1,107 | `06b9c2e73e0a` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/terminology-standard.md` | 1,460 | `9851b28b9dbd` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/traceability-principle.md` | 977 | `95780b1d89c2` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/unification.md` | 976 | `30cda6b2058d` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/validation-vs-verification.md` | 1,772 | `6e2535cd98a8` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/value-chain-analysis.md` | 729 | `68bdb804aead` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/variety-reduction-standards.md` | 2,339 | `ba75c1d39750` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/verifiability-principle.md` | 991 | `bd2a61e7c4ce` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/verification-method.md` | 1,162 | `021783c04531` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/work-breakdown-structure-method.md` | 1,364 | `f327c54e0246` | `migrated` | 可分发概念蒸馏页 |
| `wiki/concepts/规范类标准编写知识.md` | 12,189 | `0666a6eada0f` | `migrated` | 可分发概念蒸馏页 |
| `wiki/raw/书籍/Beyond Rentiership - Standardisation, Intangibles and Value Capture in Global Production（Baglioni 等，2021）.md` | 73,434 | `a6fc41e0ee84` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/The Power of Standards - Hybrid Authority and the Globalisation of Services（Graz）.md` | 750,723 | `e9c69037d7aa` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/基于DoDAF的通用航空医疗救援标准体系研究_徐毓蔓.md` | 22,729 | `279cfa43a690` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准体系结构设计方法探索与实践_湛希.md` | 17,419 | `74a80b5ab474` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准体系结构设计模型研究_李国强.md` | 16,097 | `24814e56ffa8` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准体系设计方法对比与分析_李国强.md` | 22,634 | `1be0cb88b451` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准化与治理（第一辑）.md` | 802,984 | `d871c6ea1aaa` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准化与治理（第二辑）.md` | 695,187 | `c74c72d32b22` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准化学——标准化的科学理论.md` | 1,535,002 | `c1b7ad87c0b5` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准化效益评价及案例.md` | 407,977 | `92e57e64f482` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准化概论（第6版）.md` | 1,156,861 | `e343dc2560de` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准化的经济效益.md` | 510,198 | `0b549ac6b374` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准学——标准的科学理论.md` | 1,659,957 | `2013ae267020` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准实施效果评估方法及参考案例资料.md` | 119,724 | `6688b4418536` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准研制与审查.md` | 625,439 | `743c2735d525` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/标准经济学——理论、证据与政策.md` | 1,086,037 | `0d6a42dc5c03` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/编辑谈标准编写.md` | 253,508 | `dae8e97dc680` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/书籍/论系统工程（新世纪版）.md` | 1,143,620 | `9c75d51cfa4c` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/体系建设指南/低空经济标准体系建设指南（2025年版）.md` | 152,303 | `cc65b7c66f5f` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/体系建设指南/国家人工智能产业综合标准化体系建设指南（2024版）.md` | 17,537 | `f1ca3961c2aa` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/体系建设指南/国家数据标准体系建设指南（2024）.md` | 19,613 | `27a293bfdc82` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/体系建设指南/国家车联网产业标准体系建设指南（智能网联汽车）（2023版）.md` | 63,535 | `3fc9b5164534` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/体系建设指南/服务型制造标准体系建设指南（2024）.md` | 20,492 | `83f3e811a200` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/体系建设指南/物联网标准体系建设指南（2024版）.md` | 13,165 | `d3de03370329` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT 1.1-2020 标准化工作导则 第1部分：标准化文件的结构和起草规则.md` | 174,278 | `4ff6bcdc1337` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT 13016-2018 标准体系构建原则和要求.md` | 27,608 | `12c3024cc54a` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT 15624-2011 服务标准化工作指南.md` | 9,496 | `be2ceb4fd5e6` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT 20000.1-2014 标准化工作指南 第1部分：标准化和相关活动的通用术语.md` | 47,046 | `bbaeefd52d56` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT 20001.10-2014 标准编写规则 第10部分：产品标准.md` | 38,021 | `95778909ccdb` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT 20001.5-2017 标准编写规则 第5部分：规范标准.md` | 46,880 | `c0fb86f891cd` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT 20001.6-2017 标准编写规则 第6部分：规程标准.md` | 24,809 | `83ee308764e3` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT 20001.7-2017 标准编写规则 第7部分：指南标准.md` | 37,214 | `c7f3fda75af4` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT 220322021 系统与软件工程 系统生存周期过程.md` | 305,601 | `79ceb3cb2ad3` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT 262402010 系统工程 系统工程过程的应用和管理.md` | 210,706 | `ec977755ae2f` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT 28222-2011 服务标准编写通则.md` | 24,490 | `d9eee8f63aab` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT+15496-2017 企业标准体系 要求.md` | 46,138 | `e9eb30ca7d68` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT+24421.2-2023 服务业组织标准化工作指南 第2部分：标准体系构建.md` | 39,829 | `4c1f31a9fb9e` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
| `wiki/raw/标准/GBT+37967-2019.pdf_by_PaddleOCR-VL-1.6.md` | 56,112 | `ac40fd88e896` | `excluded-restricted` | 受版权或再分发限制的标准原文/书籍OCR/外部指南，不随公开插件分发；通过外部本地知识目录按需接入 |
