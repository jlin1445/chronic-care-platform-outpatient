# rule-engine（P1 一致性校验器）

当前目录是 **P1 规则目录的 conformance harness**，不是生产规则引擎。

它做四件事：

1. 校验 `docs/03-rule-catalog.yaml` 的结构、ID 唯一性、必填字段；
2. 校验 `when` AST 只使用白名单操作符（`all/any/notAny`、`eq/neq/gt/gte/lt/lte/contains/contains_any/in`）；
3. 用三值逻辑（true / false / unknown）复现每条规则的 `tests`；
4. 对 `appliesTo` 的年龄/排除项做基础检查。

## 运行

```powershell
python packages/rule-engine/tests/validate_catalog.py
```

当前结果：

```text
rules: 23
tests passed: 46
test failures: 0
structural errors: 0
```

## 为什么用 Python

- P1 只需要证明规则目录可执行、可回归；Python + PyYAML 是当前环境最快路径。
- P2 的生产引擎用 TypeScript 重写，复用同一批测试向量；不得改变 `unknownPolicy=do_not_fire`。
- 生产引擎必须：纯函数、可重放、规则版本化、单患者 p95 <50ms、批量异步。

## 三值逻辑约定

- 缺字段 → `unknown`，不是 `false`。
- `all`：任一 `false` → `false`；否则有 `unknown` → `unknown`；否则 `true`。
- `any`：任一 `true` → `true`；否则有 `unknown` → `unknown`；否则 `false`。
- `notAny`：`any` 的三值取反。
- `unknown` 不触发规则，输出“资料不足，未执行”。

## 红线规则最低测试要求

- 典型命中 1 个；
- 不命中/误报 1 个；
- 边界 1 个；
- 缺字段 1 个；
- 单位/数据质量异常 1 个；
- S0 分支覆盖率 100%（生产引擎接入后由 CI 强制）。

## 生产引擎待办（P2）

- TypeScript 实现 + 同一批测试向量；
- 与 `RuleDefinition` / `RuleRun` 持久化对接；
- 规则发布/灰度/回滚；
- 预警去重、SLA、升级；
- 性能与并发测试；
- 临床委员会签批后才可 `status=active`。
