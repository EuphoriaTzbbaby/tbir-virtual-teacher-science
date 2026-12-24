# TBIR 教学行为中间表示规范（v0.1）

> TBIR = **T**eaching **B**ehavior **I**ntermediate **R**epresentation
> 作用：把"教学决策"翻译成"数字人可执行的行为计划"，是系统的**稳定接口**。
> 实现：`src/tbir.js`（定义 + 校验），`src/engine.js`（生成）。

---

## 1. 设计目标

| 目标 | 体现 |
|---|---|
| 结构化 | 全部字段可被 JSON Schema 描述，禁止自由文本混入控制字段 |
| 可执行 | 每个动作单元都有起止时间、通道、优先级，执行端无需再"理解语义" |
| 可校验 | 枚举、范围、引用完整性、时间一致性四类检查 |
| 可干预 | 人工可改手势/时长/表情，不必重新生成整段 |
| 可评估 | 冲突率、指向准确率、同步误差可在本层直接计算 |

---

## 2. 字段规范

### 2.1 顶层

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `tbir_id` | string | ✓ | 形如 `TBIR-XXXX-012`，全局唯一 |
| `session_id` | string | ✓ | 会话 id，用于日志关联 |
| `turn` | int | ✓ | 第几轮教学行为 |
| `stage` | string | ○ | 教学环节 id：intro/explain/emphasize/ask/feedback/summary |
| `strategy` | string | ○ | 本轮策略标签：teach / hint / feedback:correct / prompt |
| `intent` | object | ✓ | 见 2.2 |
| `utterances` | array | ✓ | 见 2.3 |
| `target_entities` | array | ✓ | 见 2.4 |
| `gesture_plan` | array | ✓ | 见 2.5 |
| `facial_expression` | array | ✓ | 见 2.6 |
| `gaze` | array | ✓ | 见 2.7 |
| `posture` | object | ○ | 身体姿态倾向：lean / weight / openness |
| `timing` | object | ✓ | 见 2.8 |
| `priority` | int | ○ | 整段优先级 |
| `transition` | object | ○ | 与下一段的衔接方式 |
| `interaction_policy` | object | ✓ | 见 2.9 |

### 2.2 intent（教学意图）

```json
{
  "type": "emphasize",
  "sub_intent": "point",
  "confidence": 0.94,
  "goal": "强调环节：这里有两个词特别容易混…",
  "knowledge_point": "kp2",
  "stage": "emphasize"
}
```

- `type ∈ {explain, emphasize, question, correct, encourage, summarize}`
- `confidence ∈ [0, 1]`
- `knowledge_point` 必须能在课程知识点表中找到（当前用板书要点 id 代替）

### 2.3 utterances（话语片段）

```json
[{
  "id": "u12",
  "text": "这里有两个词特别容易混，请大家注意——"滑动窗口"，和"步长"。",
  "segments": [
    { "text": "这里有两个词特别容易混", "start": 0.0, "end": 2.4 },
    { "text": "请大家注意", "start": 2.6, "end": 3.6 }
  ],
  "tone": "focus",
  "rate": 1,
  "language": "zh-CN"
}]
```

`segments` 是 TTS 分句结果，字幕、口型、手势全部依赖它定位时间。

### 2.4 target_entities（语义目标）

```json
[{
  "id": "kp2",
  "label": "② 滑动窗口",
  "type": "board_bullet",
  "anchor": { "u": 0.30, "v": 0.325 },
  "world": { "x": -1.582, "y": 2.058, "z": -1.983 }
}]
```

- `anchor` 是板书画布内的归一化坐标（0–1），`world` 是该点的三维世界坐标。
- **手势指向、视线、板书高亮三者共享同一个 target_entities 条目**——这是"多模态指向一致"的技术保证。

### 2.5 gesture_plan（动作单元）

```json
[{
  "id": "g12-1",
  "gesture": "point",
  "label": "指向目标",
  "channel": "armR",
  "target": "kp2",
  "start": 0.35,
  "dur": 2.6,
  "priority": 8,
  "intensity": 0.9
}]
```

| 关键约束 | 规则 |
|---|---|
| `channel ∈ {armL, armR, head, face, torso, both}` | `both` 表示左右臂同时占用 |
| `0.2 ≤ dur ≤ 8` | 超过 8 秒的动作应拆分为多个单元 |
| `priority 1–10` | 数值越大越优先，冲突时抢占 |
| `target` 必须在 `target_entities` 中 | 否则产生 `TARGET_MISSING` 警告 |

### 2.6 facial_expression（表情）

```json
[{ "expr": "focus", "intensity": 0.85, "start": 0, "dur": 4.2 }]
```

`expr ∈ {neutral, focus, warm, question, think, praise, concern}`，
与 `src/gestures.js` 的 `EXPRESSIONS` 一一对应，可扩展。

### 2.7 gaze（视线）

```json
[{ "target": "board:kp2", "start": 0, "dur": 4.2 }]
```

`target` 取值：`board:<bullet_id>` 或 `students`。
**语义规则（重要）**：提问、邀请作答时看学生；讲解、强调且有点时看板书。
这条规则写在 `engine.planBeat()` 里，属于"教学法约定"，不是渲染细节。

### 2.8 timing（时序）

```json
{
  "total": 4.65,
  "speech": [{ "start": 0, "end": 4.2 }],
  "estimated": true
}
```

`estimated: true` 表示时间轴由语速模型估算（当前实现），接入带音素时间戳的 TTS 后可置为 `false`。

### 2.9 interaction_policy（交互策略）

```json
{
  "expect": "answer",
  "question_id": "q1",
  "max_attempts": 2,
  "on_correct": "praise_then_next",
  "on_wrong": "hint_then_retry",
  "on_partial": "clarify_then_next"
}
```

这一段把"教学策略"显式写进数据，而不是埋在 if-else 里——便于做策略对比实验。

---

## 3. 校验规则（`validateTBIR`）

| 级别 | 代码 | 触发条件 |
|---|---|---|
| 错误 | `MISSING_FIELD` | 缺必填字段 |
| 错误 | `INTENT_ENUM` | 意图不在枚举内 |
| 错误 | `CONF_RANGE` | 置信度越界 |
| 错误 | `EMPTY_TEXT` | 话语为空 |
| 错误 | `TIME_NEG` / `DUR_RANGE` | 时间为负 / 时长越界 |
| 错误 | `CHANNEL_ENUM` | 未知骨骼通道 |
| 警告 | `TARGET_MISSING` | 动作目标未在 target_entities 中声明 |
| 警告 | `PRIORITY_RANGE` | 优先级不在 1–10 |
| 警告 | `EXPR_UNKNOWN` | 表情未登记 |
| 警告 | `TIME_OVERFLOW` | 动作末尾超过 timing.total |
| 冲突 | `conflicts[]` | 同通道时间重叠（执行器会抢占/延后并记录） |

界面右侧的"校验日志"实时显示结果，例如：

```
✓ Schema 校验通过 — 2 个动作单元 / 1 条通道
! Schema 通过，通道冲突 1 处已消解 — armR:point→sweep
× 校验未通过：1 项错误 — 动作时长需落在 [0.2, 8] 秒
```

---

## 4. 一个完整示例（可直接喂给执行器）

```json
{
  "tbir_id": "TBIR-QWKJ-012",
  "session_id": "VTS-QWKJ3N2",
  "turn": 12,
  "stage": "ask",
  "strategy": "teach",
  "intent": {
    "type": "question", "sub_intent": "invite", "confidence": 0.96,
    "goal": "ask环节：那么问题来了…", "knowledge_point": "kp3", "stage": "ask"
  },
  "utterances": [{
    "id": "u12",
    "text": "那么问题来了：如果步长设为二，卷积核一次移动几个像素？",
    "segments": [
      { "text": "那么问题来了", "start": 0, "end": 1.8 },
      { "text": "如果步长设为二", "start": 2.0, "end": 3.4 },
      { "text": "卷积核一次移动几个像素", "start": 3.6, "end": 6.0 }
    ],
    "tone": "question", "rate": 1, "language": "zh-CN"
  }],
  "target_entities": [{
    "id": "kp3", "label": "③ 步长 Stride", "type": "board_bullet",
    "anchor": { "u": 0.30, "v": 0.435 },
    "world": { "x": -1.58, "y": 2.06, "z": -1.98 }
  }],
  "gesture_plan": [{
    "id": "g12-1", "gesture": "invite", "label": "邀请作答", "channel": "armL",
    "target": "kp3", "start": 0.5, "dur": 2.4, "priority": 6, "intensity": 0.9
  }],
  "facial_expression": [{ "expr": "question", "intensity": 0.85, "start": 0, "dur": 6.2 }],
  "gaze": [{ "target": "students", "start": 0, "dur": 6.2 }],
  "posture": { "lean": 0.02, "weight": 0.5, "openness": 0.8 },
  "timing": { "total": 6.65, "speech": [{ "start": 0, "end": 6.2 }], "estimated": true },
  "priority": 5,
  "transition": { "next": "next_beat", "hold_ms": 220 },
  "interaction_policy": {
    "expect": "answer", "question_id": "q1", "max_attempts": 2,
    "on_correct": "praise_then_next", "on_wrong": "hint_then_retry", "on_partial": "clarify_then_next"
  }
}
```

---

## 5. 扩展建议（论文里的"未来工作"可以直接用）

1. **动作单元增加 `end_state`**：目前靠"回位"隐式结束，可显式声明结束姿态，便于动作衔接。
2. **增加 `co_articulation` 字段**：描述"说话时头部微动"这类与语音耦合的次级动作。
3. **增加 `prosody`**：把重音、停顿、语速变化作为字段，替代当前仅靠 `tone` 的粗粒度控制。
4. **版本化**：`tbor_version` 字段 + 迁移脚本，保证跨版本实验可复现。
