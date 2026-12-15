"""Serve multilingual E5 on loopback with the OpenAI embeddings response shape."""
import argparse
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL = "intfloat/multilingual-e5-small"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", required=True, type=Path)
    parser.add_argument("--port", default=8096, type=int)
    args = parser.parse_args()

    tokenizer = Tokenizer.from_file(str(args.model_dir / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=512)
    tokenizer.enable_padding(pad_id=1, pad_token="<pad>")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(args.model_dir / "model.onnx"), options, providers=["CPUExecutionProvider"])

    def embed(texts, kind, dimensions):
        result = []
        for offset in range(0, len(texts), 16):
            tokens = tokenizer.encode_batch([f"{kind}: {text}" for text in texts[offset:offset+16]])
            mask = np.asarray([item.attention_mask for item in tokens], dtype=np.int64)
            arrays = {
                "input_ids": np.asarray([item.ids for item in tokens], dtype=np.int64),
                "attention_mask": mask,
                "token_type_ids": np.asarray([item.type_ids for item in tokens], dtype=np.int64),
            }
            hidden = session.run(None, {item.name: arrays[item.name] for item in session.get_inputs()})[0]
            pooled = (hidden * mask[..., None]).sum(axis=1) / mask.sum(axis=1, keepdims=True)
            pooled /= np.maximum(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-12)
            if dimensions < pooled.shape[1]:
                raise ValueError("Cannot truncate this model's output")
            # Keep the 1024-column pgvector schema. Zero-padding preserves cosine similarity.
            result.extend(np.pad(pooled, ((0, 0), (0, dimensions - pooled.shape[1]))).tolist())
        return result

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            if self.path != "/v1/embeddings":
                return self.send_error(404)
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 512_000:
                    raise ValueError("Request body outside limits")
                request = json.loads(self.rfile.read(size))
                texts, kind = request["input"], request.get("input_type", "passage")
                dims = request.get("dimensions", 1024)
                if (request.get("model") != MODEL or kind not in {"query", "passage"}
                    or not isinstance(texts, list) or not 0 < len(texts) <= 100
                    or any(not isinstance(text, str) for text in texts) or dims not in (384, 1024)):
                    raise ValueError("Invalid E5 embedding request")
                vectors = embed(texts, kind, dims)
                body = json.dumps({"data": [{"embedding": vec, "index": i} for i, vec in enumerate(vectors)]}, allow_nan=False).encode()
            except (ValueError, KeyError, TypeError):
                return self.send_error(400, "Invalid embedding request")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_):
            pass

    with HTTPServer(("127.0.0.1", args.port), Handler) as server:
        print(f"{MODEL} ready on port {args.port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
