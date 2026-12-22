"""Read-only production smoke tests, run after the Pages deployment. Standard library only."""
import argparse
import hashlib
import json
import os
import re
import subprocess
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

ORIGIN = "https://tpmaster3112.github.io"
PAGES = ORIGIN + "/SIGNAL/"
RENDER = "https://signal-ls4s.onrender.com/api/"
ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "src" / "data"
BASE = json.loads((DATA / "uzslBaseline.json").read_text(encoding="utf-8"))
RESEARCH = json.loads((DATA / "uzslResearch.json").read_text(encoding="utf-8"))


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def read(url, limit, *, origin=False):
    headers = {"Cache-Control": "no-cache", "User-Agent": "SIGNAL-deployment-check/1"}
    if origin:
        headers["Origin"] = ORIGIN
    with build_opener(NoRedirects).open(Request(url, headers=headers), timeout=55) as response:
        if response.status != 200:
            raise ValueError("Unexpected HTTP status")
        if origin and response.headers.get("Access-Control-Allow-Origin") not in (ORIGIN, "*"):
            raise ValueError("Missing browser access for Pages")
        data = response.read(limit + 1)
        if len(data) > limit:
            raise ValueError("Oversized response")
        return data


def verify_pages(index_sha):
    if not re.fullmatch(r"[0-9a-f]{64}", index_sha):
        raise ValueError("Invalid build digest")
    for name, expected in (("", index_sha), ("models/baseline.graph", BASE["graphSha256"]),
                           ("research/uzsl.graph", RESEARCH["graphSha256"])):
        data = read(PAGES + name + "?release=" + index_sha, 160_000)
        if hashlib.sha256(data).hexdigest() != expected:
            raise ValueError("Published bytes do not match the build")
    return "verified"


def revision_status(reported, expected):
    """Render builds from uzsl-service. A UI-only release can leave its SHA behind."""
    unknown = "different-revision"
    if not all(isinstance(sha, str) and re.fullmatch(r"[0-9a-f]{40}", sha)
               for sha in (reported, expected)):
        return unknown
    if reported == expected:
        return "current"

    def git(*args):
        return subprocess.run(
            ["git", *args], cwd=ROOT, check=True, capture_output=True, timeout=5,
            env={**os.environ, "GIT_NO_LAZY_FETCH": "1"}, text=True
        ).stdout.strip()

    try:
        # Only trust an ancestor from the fetched history, never fetch a ref from HTTP input.
        git("merge-base", "--is-ancestor", reported, expected)
        service = git("ls-tree", expected, "--", "uzsl-service")
        if (re.fullmatch(r"040000 tree [0-9a-f]{40}\tuzsl-service", service) and
                service == git("ls-tree", reported, "--", "uzsl-service")):
            print(f"Identical uzsl-service tree at Render {reported} and Pages {expected}")
            return "same-service"
    except (OSError, subprocess.SubprocessError):
        pass  # Missing history or Git cannot attest equivalence.
    return unknown


def verify_health():
    health = json.loads(read(RENDER + "health", 512_000, origin=True))
    if not isinstance(health, dict) or health.get("ready") is not True or health.get("language") != "uzsl":
        raise ValueError("UzSL model is not ready")
    if health.get("sequenceFrames") != 32 or health.get("cameraFramesLeaveBrowser") is not False:
        raise ValueError("Unexpected input contract")
    ids = health.get("classIds", BASE["labels"])
    if (not isinstance(ids, list) or ids[:50] != BASE["labels"] or
            not all(isinstance(i, str) and re.fullmatch("[a-z0-9_']{1,128}", i) for i in ids)
            or len(ids) != len(set(ids)) or health.get("classes") != len(ids)):
        raise ValueError("Unexpected output contract")
    version = "baseline-50" if len(ids) == 50 else "expanded"
    if health.get("modelVersion", "baseline-50") != version:
        raise ValueError("Unexpected model version")
    if "classIds" not in health:
        return "legacy"
    revision = health.get("sourceRevision")
    if not revision:
        return "compatible"
    return revision_status(revision, os.environ.get("GITHUB_SHA"))


def verify_ready():
    ready = json.loads(read(RENDER + "ready", 4096, origin=True))
    if (not isinstance(ready, dict) or ready.get("ready") is not True or
            type(ready.get("classes")) is not int or ready["classes"] < 50 or
            ready.get("modelVersion") != ("baseline-50" if ready["classes"] == 50 else "expanded")):
        raise ValueError("Readiness contract failed")
    return "ready"


def check(name, probe):
    for attempt in range(3):
        try:
            result = probe()
            break
        except (OSError, URLError, ValueError, RecursionError) as exc:
            result = "http-" + str(exc.code) if isinstance(exc, HTTPError) else "failed"
            # Avoid logging external bodies, headers, redirects or stack traces.
            print(f"{name} attempt {attempt + 1} failed ({type(exc).__name__})", flush=True)
            if attempt < 2 and result not in {"http-403", "http-404"}:
                time.sleep(10)
            else:
                break
    print(f"{name} {result}", flush=True)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", choices=["pages", "render"])
    args = parser.parse_args()
    if args.target == "pages":
        return int(check("Pages", lambda: verify_pages(os.environ.get("INDEX_SHA256", ""))) != "verified")
    health = check("Render health", verify_health)
    ready = check("Render readiness", verify_ready)
    # Report independent observations without conflating hosting providers.
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
            out.write(f"health={health}\nready={ready}\n")
    return int(health not in {"current", "same-service"} or ready != "ready")


if __name__ == "__main__":
    raise SystemExit(main())
