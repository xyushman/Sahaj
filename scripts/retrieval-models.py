"""Loopback-only model service for the retrieval benchmark."""
import argparse
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

from flashrank import Ranker, RerankRequest


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8095)
    parser.add_argument("--cache-dir", required=True)
    parser.add_argument("--flashrank-model", default="ms-marco-MultiBERT-L-12")
    args = parser.parse_args()
    ranker = Ranker(model_name=args.flashrank_model, cache_dir=args.cache_dir, max_length=384)

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 512_000:
                    raise ValueError("Request body outside limits")
                request = json.loads(self.rfile.read(size))
                if self.path != "/rerank":
                    return self.send_error(404)
                query, passages = request["query"], request["passages"]
                if not isinstance(query, str) or not 0 < len(passages) <= 40:
                    raise ValueError("Expected a query and at most 40 passages")
                ranked = ranker.rerank(RerankRequest(query=query, passages=passages))
                result = {"ids": [passage["id"] for passage in ranked]}
            except (ValueError, KeyError, TypeError):
                return self.send_error(400, "Invalid model request")
            body = json.dumps(result, allow_nan=False).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_):
            pass

    with HTTPServer(("127.0.0.1", args.port), Handler) as server:
        print(f"FlashRank {args.flashrank_model} ready on port {args.port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
