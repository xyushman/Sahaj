#!/usr/bin/env python3
"""QLoRA fine-tune of a small instruct model as Sahaj's intent router.

Example (from the repository root, inside WSL/Linux with Unsloth installed):

    python ai/train_router.py \
      --model unsloth/Qwen2.5-1.5B-Instruct \
      --data ai/data/router.train.jsonl \
      --eval-data ai/data/router.eval.jsonl \
      --out ai/out/router-adapter

The router never becomes the safety floor: the API keeps deterministic rules
for SECURE_ACTION, HUMAN_HELP and ABUSE and only lets the model refine the
remaining classes. See ai/README.md.
"""
from __future__ import annotations

import argparse
from pathlib import Path

from train_common import (
    balanced_by_intent,
    build_sft_config,
    build_trainer,
    preview_predictions,
    read_jsonl,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Fine-tune Sahaj's intent router with Unsloth QLoRA")
    parser.add_argument("--model", default="unsloth/Qwen2.5-1.5B-Instruct")
    parser.add_argument("--data", default="ai/data/router.train.jsonl")
    parser.add_argument("--eval-data", default="ai/data/router.eval.jsonl")
    parser.add_argument("--out", default="ai/out/router-adapter")
    parser.add_argument("--epochs", type=float, default=2.0)
    parser.add_argument("--lr", type=float, default=2e-4)
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--grad-accum", type=int, default=4)
    parser.add_argument("--max-seq-length", type=int, default=1024)
    parser.add_argument("--lora-r", type=int, default=16)
    parser.add_argument("--seed", type=int, default=3407)
    parser.add_argument("--no-balance", action="store_true", help="Disable deterministic intent oversampling")
    parser.add_argument("--no-preview", action="store_true", help="Skip the post-training sanity check")
    return parser.parse_args()


def main() -> None:
    args = parse_args()

    from unsloth import FastLanguageModel

    train_rows = read_jsonl(args.data)
    eval_rows = read_jsonl(args.eval_data)
    if not args.no_balance:
        train_rows = balanced_by_intent(train_rows, seed=args.seed)

    print(f"router rows: {len(train_rows)} train / {len(eval_rows)} eval")
    print(f"base model:  {args.model}")

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=args.model,
        max_seq_length=args.max_seq_length,
        dtype=None,
        load_in_4bit=True,
    )
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    model = FastLanguageModel.get_peft_model(
        model,
        r=args.lora_r,
        lora_alpha=args.lora_r * 2,
        lora_dropout=0.0,
        target_modules=[
            "q_proj",
            "k_proj",
            "v_proj",
            "o_proj",
            "gate_proj",
            "up_proj",
            "down_proj",
        ],
        use_gradient_checkpointing="unsloth",
        random_state=args.seed,
    )
    model.print_trainable_parameters()

    config = build_sft_config(args, has_eval=bool(eval_rows))
    trainer = build_trainer(model, tokenizer, train_rows, eval_rows, config)

    trainer.train()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(out)
    tokenizer.save_pretrained(out)
    print(f"\nAdapter saved to {out}")

    if not args.no_preview:
        preview_predictions(model, tokenizer, eval_rows)

    print("\nNext:")
    print("  1. python ai/export_gguf.py --adapter", out, "--llama-cpp ~/llama.cpp")
    print("  2. cd ai/out && ollama create sahaj-router -f Modelfile.router")
    print("  3. python ai/eval_router.py --model sahaj-router")


if __name__ == "__main__":
    main()
