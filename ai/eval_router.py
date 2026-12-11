#!/usr/bin/env python3
"""Evaluate the fine-tuned router against the held-out Sahaj set.

    python ai/eval_router.py --model sahaj-router
    python ai/eval_router.py --endpoint http://127.0.0.1:8000/v1/chat/completions --model sahaj-router --json-mode

Uses only the Python standard library, so it runs anywhere the API does.
Exit code is 1 when intent accuracy is below --min-accuracy (default 0.90).
"""
from __future__ import annotations

import argparse
import json
import statistics
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Evaluate Sahaj's router endpoint")
    parser.add_argument("--endpoint", default="http://127.0.0.1:11434/v1/chat/completions")
    parser.add_argument("--model", default="sahaj-router")
    parser.add_argument("--api-key", default="local")
    parser.add_argument("--data", default="ai/data/router.eval.jsonl")
    parser.add_argument("--report", default="ai/out/router-eval.json")
    parser.add_argument("--timeout", type=float, default=30.0)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--json-mode", action="store_true", help="Send response_format=json_object (default: on)")
    parser.add_argument("--no-json-mode", dest="json_mode", action="store_false")
    parser.set_defaults(json_mode=True)
    parser.add_argument("--min-accuracy", type=float, default=0.9)
    parser.add_argument("--max-tokens", type=int, default=48)
    return parser.parse_args()


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            rows.append(json.loads(line))
    if not rows:
        raise SystemExit(f"{path}: no eval rows")
    return rows


def percentile(values: list[float], fraction: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, round(fraction * (len(ordered) - 1))))
    return ordered[index]


def call_model(args: argparse.Namespace, messages: list[dict[str, str]]) -> tuple[str, float]:
    payload: dict[str, Any] = {
        "model": args.model,
        "temperature": 0,
        "max_tokens": args.max_tokens,
        "messages": messages,
    }
    if args.json_mode:
        payload["response_format"] = {"type": "json_object"}
    request = urllib.request.Request(
        args.endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "content-type": "application/json",
            "authorization": f"Bearer {args.api_key}",
        },
        method="POST",
    )
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(request, timeout=args.timeout) as response:
            body = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")[:300]
        raise RuntimeError(f"HTTP {error.code}: {detail}") from error
    latency_ms = (time.perf_counter() - started) * 1000
    content = (body.get("choices") or [{}])[0].get("message", {}).get("content") or ""
    return content, latency_ms


def parse_output(text: str) -> dict[str, Any] | None:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.split("\n", 1)[-1]
        cleaned = cleaned.rsplit("```", 1)[0].strip()
    try:
        value = json.loads(cleaned)
    except json.JSONDecodeError:
        return None
    return value if isinstance(value, dict) else None


def evaluate_one(args: argparse.Namespace, row: dict[str, Any]) -> dict[str, Any]:
    expected = row["expected"]
    messages = [message for message in row["messages"] if message["role"] != "assistant"]
    result: dict[str, Any] = {
        "id": row.get("id"),
        "expectedIntent": expected["intent"],
        "expectedLang": expected["lang"],
    }
    try:
        content, latency_ms = call_model(args, messages)
    except Exception as error:  # noqa: BLE001 - report, do not abort the run
        result.update({"error": str(error), "latencyMs": 0, "jsonValid": False})
        return result

    parsed = parse_output(content)
    result["latencyMs"] = latency_ms
    result["jsonValid"] = parsed is not None
    result["raw"] = content[:300]
    if parsed is None:
        return result
    predicted_intent = parsed.get("intent")
    predicted_lang = parsed.get("lang")
    result["predictedIntent"] = predicted_intent
    result["predictedLang"] = predicted_lang
    result["intentCorrect"] = predicted_intent == expected["intent"]
    result["langCorrect"] = predicted_lang == expected["lang"]
    if isinstance(parsed.get("confidence"), (int, float)):
        result["confidence"] = float(parsed["confidence"])
    return result


def main() -> None:
    args = parse_args()
    rows = read_jsonl(Path(args.data))
    print(f"evaluating {len(rows)} cases against {args.endpoint} (model={args.model})")

    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        results = list(pool.map(lambda row: evaluate_one(args, row), rows))

    total = len(results)
    valid = [result for result in results if result.get("jsonValid")]
    intent_correct = sum(1 for result in valid if result.get("intentCorrect"))
    lang_correct = sum(1 for result in valid if result.get("langCorrect"))
    latencies = [result["latencyMs"] for result in results if result.get("latencyMs")]

    by_intent: dict[str, list[dict[str, Any]]] = {}
    for result in valid:
        by_intent.setdefault(result["expectedIntent"], []).append(result)
    recall = {
        intent: sum(1 for result in items if result.get("intentCorrect")) / len(items)
        for intent, items in sorted(by_intent.items())
    }
    confusion: dict[str, dict[str, int]] = {}
    for result in valid:
        bucket = confusion.setdefault(result["expectedIntent"], {})
        predicted = str(result.get("predictedIntent"))
        bucket[predicted] = bucket.get(predicted, 0) + 1

    accuracy = intent_correct / total if total else 0.0
    report = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "endpoint": args.endpoint,
        "model": args.model,
        "dataset": args.data,
        "total": total,
        "jsonValid": len(valid),
        "intentAccuracy": round(accuracy, 4),
        "langAccuracy": round(lang_correct / total, 4) if total else 0,
        "perIntentRecall": {intent: round(value, 3) for intent, value in recall.items()},
        "confusion": confusion,
        "latencyMs": {
            "p50": round(percentile(latencies, 0.5), 1),
            "p95": round(percentile(latencies, 0.95), 1),
            "mean": round(statistics.fmean(latencies), 1) if latencies else 0,
        },
        "failures": [
            {
                "id": result["id"],
                "expected": result["expectedIntent"],
                "predicted": result.get("predictedIntent"),
                "raw": result.get("raw", result.get("error")),
            }
            for result in results
            if not result.get("intentCorrect")
        ][:40],
    }

    report_path = Path(args.report)
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print()
    print(f"  JSON valid:      {len(valid)}/{total}")
    print(f"  intent accuracy: {accuracy:.1%}  ({intent_correct}/{total})")
    print(f"  lang accuracy:   {report['langAccuracy']:.1%}")
    print(f"  latency:         p50 {report['latencyMs']['p50']} ms / p95 {report['latencyMs']['p95']} ms")
    print("  per-intent recall:")
    for intent, value in recall.items():
        print(f"    {intent:<14} {value:.0%}")
    if report["failures"]:
        print("\n  failures:")
        for failure in report["failures"][:12]:
            print(f"    {failure['id']}: expected {failure['expected']}, got {failure['predicted']}")
    print(f"\nreport written to {report_path}")

    if accuracy < args.min_accuracy:
        raise SystemExit(f"intent accuracy {accuracy:.1%} is below the {args.min_accuracy:.0%} gate")


if __name__ == "__main__":
    main()
