# 专家知识库 — 使用说明

本目录由 `/standard-review-trainer` skill 自动维护。

## 目录结构

```
expert-knowledge/
├── README.md                  # 本文件
├── sessions/                  # 每场评审会的归档记录
│   └── YYYY-MM-DD-[标准简称].md
├── accumulated-patterns.md    # 跨评审积累的通用经验（核心文件，供审查时自动加载）
└── proposed-rule-updates.md  # 候选规则（经人工确认后，合并入正式审查清单）
```

## 使用说明

### 录入新会议纪要
发送评审会议纪要给 AI，触发 `/standard-review-trainer`，AI 会自动解析并更新本目录。

### 做标准审查
直接使用 `/standard-review`，AI 会自动加载 `accumulated-patterns.md` 中的内容作为额外审查项（模块 F）。

### 提炼正式规则
当 `proposed-rule-updates.md` 中积累了足够多的候选条目，可以告诉 AI "提炼规则"，由 AI 辅助将其合并入对应的 `references/` 文件。

## 文件说明

### accumulated-patterns.md
- 这是最重要的文件，每次评审后自动更新
- 按审查模块分类（模块 A/B/C/D/E）
- 每条规律标注"来源评审次数"，出现越多优先级越高
- `/standard-review` 在审查时自动读取此文件

### sessions/
- 每场评审会的完整原始提取记录
- 用于溯源和复查
- 不直接影响 `/standard-review` 的行为

### proposed-rule-updates.md
- 筛选出的"高置信度"候选规则
- 需人工确认后才合并入正式清单
- 合并后状态标记为"已合并"
