#!/usr/bin/env python3
"""Grounded-answer SFT for Sahaj's local model.

This is optional: the demo runs with a deterministic extractive provider. The
fine-tune teaches a small model the exact JSON answer contract (segment text +
chunk citations), the fail-closed refusal, and citation discipline.

    python ai/train_answer.py \
      --model unsloth/Qwen2.5-1.5B-Instruct \
      --data ai/data/grounded.train.jsonl \
      --eval-data ai/data/grounded.eval.jsonl \
      --out ai/out/answer-adapter
"""
from __future__ import annotations

import argparse
from pathlib import Path

from train_common import build_sft_config, build_trainer, preview_predictions, read_jsonl


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Fine-tune Sahaj's grounded answer model with Unsloth QLoRA")
    parser.add_argument("--model", default="unsloth/Qwen2.5-1.5B-Instruct")
    parser.add_argument("--data", default="ai/data/grounded.train.jsonl")
    parser.add_argument("--eval-data", default="ai/data/grounded.eval.jsonl")
    parser.add_argument("--out", default="ai/out/answer-adapter")
    parser.add_argument("--epochs", type=float, default=3.0)
    parser.add_argument("--lr", type=float, default=1e-4)
    parser.add_argument("--batch-size", type=int, default=1)
    parser.add_argument("--grad-accum", type=int, default=8)
    parser.add_argument("--max-seq-length", type=int, default=2048)
    parser.add_argument("--lora-r", type=int, default=16)
    parser.add_argument("--seed", type=int, default=3407)
    parser.add_argument("--no-preview", action="store_true")
    return parser.parse_args()


def main() -> None:
    args = parse_args()

    from unsloth import FastLanguageModel

    train_rows = read_jsonl(args.data)
    eval_rows = read_jsonl(args.eval_data)
    print(f"answer rows: {len(train_rows)} train / {len(eval_rows)} eval")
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
        preview_predictions(model, tokenizer, eval_rows, limit=3)

    print("\nNext:")
    print("  python ai/export_gguf.py --adapter", out, "--llama-cpp ~/llama.cpp --modelfile answer")
    print("  then point UNSLOTH_CHAT_MODEL / CHAT_PROVIDER=unsloth at the served model")


if __name__ == "__main__":
    main()
