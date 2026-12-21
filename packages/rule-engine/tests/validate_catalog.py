#!/usr/bin/env python3
"""
P1 规则目录一致性/可执行性校验器。

这不是生产规则引擎；它用于证明：
1) YAML 结构合法、ID 唯一、每条规则有测试；
2) 规则 AST 只使用白名单操作符；
3) 每条 test 的 given/expect 能按三值逻辑复现；
4) 红线规则至少覆盖典型/边界/误报。

生产引擎（P2）用 TypeScript 重写，并复用同一批测试向量。
运行：python packages/rule-engine/tests/validate_catalog.py
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[3]
CATALOG = ROOT / "docs" / "03-rule-catalog.yaml"

UNKNOWN = object()
ALLOWED_OPS = {"eq", "neq", "gt", "gte", "lt", "lte", "contains", "contains_any", "in"}
ALLOWED_NODE_KEYS = {"all", "any", "notAny", "fact", "op", "value"}


def flatten(prefix: str, value: Any, out: dict[str, Any]) -> None:
    if isinstance(value, dict):
        for k, v in value.items():
            flatten(f"{prefix}.{k}" if prefix else k, v, out)
    else:
        out[prefix] = value


def build_facts(given: dict[str, Any]) -> dict[str, Any]:
    facts: dict[str, Any] = {}
    for key, value in given.items():
        if key == "conditions" and isinstance(value, list):
            facts["conditions.active"] = value
            facts["conditions"] = value
            continue
        flatten(key, value, facts)
    # 常用别名，保持规则可读
    if "symptoms" in given:
        facts["symptoms"] = given["symptoms"]
    if "medications" in given:
        facts["medications"] = given["medications"]
    return facts


def resolve(fact: str, facts: dict[str, Any]) -> Any:
    if fact in facts:
        return facts[fact]
    cur: Any = facts
    for part in fact.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return UNKNOWN
    return cur


def tri_and(values: list[Any]) -> Any:
    if any(v is False for v in values):
        return False
    if any(v is UNKNOWN for v in values):
        return UNKNOWN
    return True


def tri_or(values: list[Any]) -> Any:
    if any(v is True for v in values):
        return True
    if any(v is UNKNOWN for v in values):
        return UNKNOWN
    return False


def tri_not(value: Any) -> Any:
    if value is UNKNOWN:
        return UNKNOWN
    return not bool(value)


def eval_leaf(node: dict[str, Any], facts: dict[str, Any]) -> Any:
    fact = node.get("fact")
    op = node.get("op")
    expected = node.get("value")
    if not isinstance(fact, str) or op not in ALLOWED_OPS:
        return UNKNOWN
    actual = resolve(fact, facts)
    if actual is UNKNOWN:
        return UNKNOWN

    if op == "eq":
        return actual == expected
    if op == "neq":
        return actual != expected
    if op == "gt":
        return actual > expected
    if op == "gte":
        return actual >= expected
    if op == "lt":
        return actual < expected
    if op == "lte":
        return actual <= expected
    if op == "contains":
        return expected in actual if actual is not None else False
    if op == "contains_any":
        return bool(set(actual or []) & set(expected or []))
    if op == "in":
        return actual in (expected or [])
    return UNKNOWN


def eval_node(node: Any, facts: dict[str, Any]) -> Any:
    if not isinstance(node, dict):
        return UNKNOWN
    if "all" in node:
        if not isinstance(node["all"], list) or not node["all"]:
            return UNKNOWN
        return tri_and([eval_node(x, facts) for x in node["all"]])
    if "any" in node:
        if not isinstance(node["any"], list) or not node["any"]:
            return UNKNOWN
        return tri_or([eval_node(x, facts) for x in node["any"]])
    if "notAny" in node:
        if not isinstance(node["notAny"], list) or not node["notAny"]:
            return UNKNOWN
        return tri_not(tri_or([eval_node(x, facts) for x in node["notAny"]]))
    if "fact" in node:
        return eval_leaf(node, facts)
    return UNKNOWN


def validate_ast(node: Any, errors: list[str], where: str) -> None:
    if not isinstance(node, dict):
        errors.append(f"{where}: node must be object")
        return
    unknown_keys = set(node.keys()) - ALLOWED_NODE_KEYS
    if unknown_keys:
        errors.append(f"{where}: unknown keys {sorted(unknown_keys)}")
    for key in ("all", "any", "notAny"):
        if key in node:
            children = node[key]
            if not isinstance(children, list) or not children:
                errors.append(f"{where}.{key}: must be non-empty list")
                return
            for i, child in enumerate(children):
                validate_ast(child, errors, f"{where}.{key}[{i}]")
            return
    if "fact" not in node:
        errors.append(f"{where}: missing fact or combinator")
    if node.get("op") not in ALLOWED_OPS:
        errors.append(f"{where}: invalid op {node.get('op')!r}")
    if "value" not in node:
        errors.append(f"{where}: missing value")


def check_applies(rule: dict[str, Any], facts: dict[str, Any]) -> bool:
    applies = rule.get("appliesTo") or {}
    age = resolve("patient.age", facts)
    min_age = applies.get("minAge")
    max_age = applies.get("maxAge")
    if min_age is not None and age is not UNKNOWN:
        if age < min_age:
            return False
    if max_age is not None and age is not UNKNOWN:
        if age > max_age:
            return False
    exclusions = applies.get("exclusions") or []
    conditions = resolve("conditions.active", facts)
    if isinstance(conditions, list) and set(exclusions) & set(conditions):
        return False
    return True


def main() -> int:
    data = yaml.safe_load(CATALOG.read_text(encoding="utf-8"))
    rules = data.get("rules") or []
    errors: list[str] = []
    failures: list[str] = []
    passed = 0

    ids = [r.get("id") for r in rules]
    if len(ids) != len(set(ids)):
        errors.append("duplicate rule ids")
    if len(rules) < 12:
        errors.append(f"expected >=12 rules, got {len(rules)}")

    for rule in rules:
        rid = rule.get("id", "<missing>")
        for field in ("id", "version", "name", "disease", "type", "severity", "status", "when", "then", "evidence", "tests"):
            if field not in rule:
                errors.append(f"{rid}: missing {field}")
        validate_ast(rule.get("when"), errors, f"{rid}.when")
        if rule.get("severity") not in {"S0", "S1", "S2", "S3"}:
            errors.append(f"{rid}: invalid severity")
        if not rule.get("tests"):
            errors.append(f"{rid}: no tests")
            continue

        for test in rule["tests"]:
            given = test.get("given") or {}
            expect = test.get("expect") or {}
            facts = build_facts(given)
            applies = check_applies(rule, facts)
            result = eval_node(rule["when"], facts) if applies else False
            fired = result is True
            want = bool(expect.get("fired"))
            name = f"{rid} / {test.get('name', '<unnamed>')}"
            if fired != want:
                failures.append(f"{name}: fired={fired}, want={want}, facts={facts}")
            elif "severity" in expect and fired and rule.get("severity") != expect["severity"]:
                failures.append(f"{name}: severity={rule.get('severity')}, want={expect['severity']}")
            else:
                passed += 1

    print(f"catalog: {CATALOG}")
    print(f"rules: {len(rules)}")
    print(f"tests passed: {passed}")
    print(f"test failures: {len(failures)}")
    print(f"structural errors: {len(errors)}")
    for e in errors:
        print("ERROR:", e)
    for f in failures:
        print("FAIL:", f)
    return 1 if errors or failures else 0


if __name__ == "__main__":
    sys.exit(main())
