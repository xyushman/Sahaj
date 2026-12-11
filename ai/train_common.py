#!/usr/bin/env python3
"""Shared helpers for the Sahaj Unsloth fine-tuning scripts.

Kept dependency-light at import time so `--help` works before Unsloth is
installed. Torch/TRL are imported inside the functions that need them.
"""
from __future__ import annotations

import inspect
import json
import math
import random
from collections import defaultdict
from pathlib import Path
from typing import Any, Iterable


def read_jsonl(path: str | Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for line_number, line in enumerate(Path(path).read_text(encoding="utf-8").splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError as error:
            raise SystemExit(f"{path}:{line_number}: invalid JSON ({error})") from error
    if not rows:
        raise SystemExit(f"{path}: no training rows found")
    return rows


def balanced_by_intent(
    rows: list[dict[str, Any]],
    target: int = 80,
    max_repeat: int = 6,
    seed: int = 3407,
) -> list[dict[str, Any]]:
    """Repeats rare intents so ABUSE/OUT_OF_SCOPE are not drowned out by INFO.

    This is deterministic oversampling, not synthesis: every repeated row is a
    real, reviewed example.
    """
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        groups[str(row.get("intent", "unknown"))].append(row)

    out: list[dict[str, Any]] = []
    for items in groups.values():
        repeat = max(1, min(max_repeat, math.ceil(target / max(1, len(items)))))
        for _ in range(repeat):
            out.extend(items)
    random.Random(seed).shuffle(out)
    return out


def render_text_rows(tokenizer: Any, rows: Iterable[dict[str, Any]]) -> list[dict[str, str]]:
    rendered: list[dict[str, str]] = []
    for row in rows:
        text = tokenizer.apply_chat_template(
            row["messages"],
            tokenize=False,
            add_generation_prompt=False,
        )
        rendered.append({"text": text})
    return rendered


def build_sft_config(args: Any, has_eval: bool) -> Any:
    """Builds an SFTConfig across TRL versions.

    TRL renamed `max_seq_length` to `max_length` and `evaluation_strategy` to
    `eval_strategy`. Unsloth pins a compatible TRL, but the kit should not break
    on a version bump.
    """
    from trl import SFTConfig

    kwargs: dict[str, Any] = {
        "dataset_text_field": "text",
        "per_device_train_batch_size": args.batch_size,
        "gradient_accumulation_steps": args.grad_accum,
        "num_train_epochs": args.epochs,
        "learning_rate": args.lr,
        "warmup_ratio": 0.03,
        "lr_scheduler_type": "linear",
        "weight_decay": 0.01,
        "optim": "adamw_8bit",
        "logging_steps": 10,
        "save_strategy": "no",
        "seed": args.seed,
        "report_to": "none",
    }
    fields = set(getattr(SFTConfig, "__dataclass_fields__", {}))
    if "max_length" in fields:
        kwargs["max_length"] = args.max_seq_length
    elif "max_seq_length" in fields:
        kwargs["max_seq_length"] = args.max_seq_length
    if has_eval:
        eval_key = "eval_strategy" if "eval_strategy" in fields else "evaluation_strategy"
        kwargs[eval_key] = "epoch"
    return SFTConfig(**kwargs)


def build_trainer(model: Any, tokenizer: Any, train_rows: list[dict[str, Any]], eval_rows: list[dict[str, Any]], config: Any) -> Any:
    from datasets import Dataset
    from trl import SFTTrainer

    trainer_kwargs: dict[str, Any] = {
        "model": model,
        "train_dataset": Dataset.from_list(render_text_rows(tokenizer, train_rows)),
        "args": config,
    }
    if eval_rows:
        trainer_kwargs["eval_dataset"] = Dataset.from_list(render_text_rows(tokenizer, eval_rows))
    parameters = inspect.signature(SFTTrainer.__init__).parameters
    if "processing_class" in parameters:
        trainer_kwargs["processing_class"] = tokenizer
    else:
        trainer_kwargs["tokenizer"] = tokenizer
    return SFTTrainer(**trainer_kwargs)


def preview_predictions(model: Any, tokenizer: Any, rows: list[dict[str, Any]], limit: int = 5) -> None:
    from unsloth import FastLanguageModel

    FastLanguageModel.for_inference(model)
    print("\nSanity check (greedy decoding):")
    for row in rows[:limit]:
        messages = [message for message in row["messages"] if message["role"] != "assistant"]
        prompt = tokenizer.apply_chat_template(
            messages,
            tokenize=False,
            add_generation_prompt=True,
        )
        inputs = tokenizer(prompt, return_tensors="pt").to(model.device)
        output = model.generate(
            **inputs,
            max_new_tokens=48,
            do_sample=False,
        )
        generated = tokenizer.decode(output[0][inputs["input_ids"].shape[1] :], skip_special_tokens=True)
        print(f"  expected: {row['messages'][-1]['content']}")
        print(f"  actual:   {generated.strip()[:180]}")
    FastLanguageModel.for_training(model)
