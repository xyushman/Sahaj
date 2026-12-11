#!/usr/bin/env python3
"""Merge a Sahaj LoRA adapter and export a quantised GGUF for Ollama.

    python ai/export_gguf.py --adapter ai/out/router-adapter --llama-cpp ~/llama.cpp
    python ai/export_gguf.py --adapter ai/out/answer-adapter --llama-cpp ~/llama.cpp --modelfile answer

Requires llama.cpp checked out and built (llama-quantize). If the converter is
missing, the merged HF model is still written so you can convert elsewhere.
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Merge and export a Sahaj adapter to GGUF")
    parser.add_argument("--base", default="Qwen/Qwen2.5-1.5B-Instruct")
    parser.add_argument("--adapter", required=True)
    parser.add_argument("--merged", default="")
    parser.add_argument("--llama-cpp", default="")
    parser.add_argument("--quant", default="Q4_K_M")
    parser.add_argument("--name", default="sahaj-router")
    parser.add_argument("--modelfile", choices=["router", "answer"], default="router")
    parser.add_argument("--skip-convert", action="store_true")
    return parser.parse_args()


def merge_adapter(base_name: str, adapter_dir: Path, merged_dir: Path) -> Path:
    import torch
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

    print(f"loading base {base_name} (fp16, CPU)…")
    base = AutoModelForCausalLM.from_pretrained(
        base_name,
        torch_dtype=torch.float16,
        device_map="cpu",
        low_cpu_mem_usage=True,
    )
    print(f"merging adapter {adapter_dir}…")
    model = PeftModel.from_pretrained(base, str(adapter_dir))
    model = model.merge_and_unload()

    merged_dir.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(merged_dir, safe_serialization=True)

    tokenizer_source = adapter_dir if (adapter_dir / "tokenizer_config.json").exists() else base_name
    tokenizer = AutoTokenizer.from_pretrained(tokenizer_source)
    tokenizer.save_pretrained(merged_dir)
    print(f"merged model written to {merged_dir}")
    return merged_dir


def find_quantizer(llama_cpp: Path) -> Path | None:
    candidates = [
        llama_cpp / "build" / "bin" / "llama-quantize",
        llama_cpp / "build" / "bin" / "Release" / "llama-quantize",
        llama_cpp / "llama-quantize",
    ]
    for candidate in candidates:
        for path in (candidate, Path(str(candidate) + ".exe")):
            if path.exists():
                return path
    from_path = shutil.which("llama-quantize")
    return Path(from_path) if from_path else None


def convert(merged_dir: Path, llama_cpp: Path, quant: str, name: str) -> Path | None:
    converter = llama_cpp / "convert_hf_to_gguf.py"
    if not converter.exists():
        print(f"\n[skip] {converter} not found.")
        print("Install llama.cpp, then run:")
        print(f"  python {converter} {merged_dir} --outfile {merged_dir / (name + '.f16.gguf')} --outtype f16")
        return None

    f16_path = merged_dir / f"{name}.f16.gguf"
    print(f"converting to GGUF (f16)…")
    subprocess.run(
        [sys.executable, str(converter), str(merged_dir), "--outfile", str(f16_path), "--outtype", "f16"],
        check=True,
    )

    quantizer = find_quantizer(llama_cpp)
    if quantizer is None:
        print(f"\n[skip] llama-quantize not found. Converted f16 model: {f16_path}")
        return f16_path

    output = merged_dir / f"{name}.{quant}.gguf"
    print(f"quantising to {quant}…")
    subprocess.run([str(quantizer), str(f16_path), str(output), quant], check=True)
    f16_path.unlink(missing_ok=True)
    print(f"quantised model: {output}")
    return output


def write_modelfile(gguf: Path, kind: str, name: str) -> Path:
    prompt_file = Path(__file__).parent / "prompts" / f"{kind}.system.txt"
    system = prompt_file.read_text(encoding="utf-8").strip() if prompt_file.exists() else ""
    num_predict = 48 if kind == "router" else 512
    content = (
        f"FROM ./{gguf.name}\n\n"
        "PARAMETER temperature 0\n"
        "PARAMETER top_p 1\n"
        f"PARAMETER num_predict {num_predict}\n\n"
        f'SYSTEM """{system}"""\n'
    )
    path = gguf.parent / f"Modelfile.{kind}"
    path.write_text(content, encoding="utf-8")
    print(f"Modelfile: {path}")
    print("\nCreate the Ollama model from the GGUF directory:")
    print(f"  cd {gguf.parent}")
    print(f"  ollama create {name} -f {path.name}")
    return path


def main() -> None:
    args = parse_args()
    adapter_dir = Path(args.adapter).expanduser().resolve()
    if not adapter_dir.exists():
        raise SystemExit(f"adapter not found: {adapter_dir}")

    merged_dir = Path(args.merged).expanduser() if args.merged else adapter_dir.parent / f"{adapter_dir.name}-merged"
    merge_adapter(args.base, adapter_dir, merged_dir)

    if args.skip_convert:
        return
    if not args.llama_cpp:
        print("\n[skip] pass --llama-cpp /path/to/llama.cpp to convert to GGUF.")
        return

    gguf = convert(merged_dir, Path(args.llama_cpp).expanduser().resolve(), args.quant, args.name)
    if gguf is not None:
        write_modelfile(gguf, args.modelfile, args.name)


if __name__ == "__main__":
    main()
