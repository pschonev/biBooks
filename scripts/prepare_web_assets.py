"""Build the browser runtime assets: bibooks wheel, vecalign Pyodide wheel and manifest."""

import argparse
import ast
import hashlib
import json
import logging
import shutil
import subprocess
import sys
import tempfile
import tomllib
from pathlib import Path

logger = logging.getLogger("prepare_web_assets")

VECALIGN_REPO = "https://github.com/thompsonb/vecalign.git"
VECALIGN_COMMIT = "f37262758955133d0c9ef1fdff45eba25842a62c"
PYODIDE_VERSION = "314.0.8"
PYODIDE_BUILD_VERSION = "0.39.4"
PYODIDE_PYTHON = "3.14"
MODEL_NAME = "Xenova/paraphrase-multilingual-MiniLM-L12-v2"
MODEL_DTYPE = "q8"
HASH_LENGTH = 12


def read_max_tokens(config: Path) -> int:
    """MAX_TOKENS from bibooks/config.py, read without importing the package."""
    for node in ast.parse(config.read_text(encoding="utf-8")).body:
        match node:
            case ast.Assign(
                targets=[ast.Name(id="MAX_TOKENS")],
                value=ast.Constant(value=int() as value),
            ):
                return value
    msg = f"{config} does not define MAX_TOKENS as an integer"
    raise RuntimeError(msg)


def check_vecalign_pin(pyproject: Path) -> None:
    """Fail unless the commit built for the browser is the one the CLI installs."""
    dependencies = tomllib.loads(pyproject.read_text(encoding="utf-8"))["project"][
        "dependencies"
    ]
    pins = [d for d in dependencies if d.startswith("vecalign")]
    if len(pins) != 1 or not pins[0].endswith(f"@{VECALIGN_COMMIT}"):
        msg = f"{pyproject} does not pin vecalign to {VECALIGN_COMMIT}: {pins}"
        raise RuntimeError(msg)


def build_bibooks_wheel(repo_root: Path, out_dir: Path) -> Path:
    subprocess.run(
        ["uv", "build", "--wheel", "--out-dir", str(out_dir)],
        cwd=repo_root,
        check=True,
    )
    wheels = sorted(out_dir.glob("bibooks-*.whl"))
    if not wheels:
        msg = f"No bibooks wheel produced in {out_dir}"
        raise RuntimeError(msg)
    return wheels[-1]


def build_vecalign_wheel(cache_dir: Path) -> Path:
    """Cross-compile the pinned vecalign for Pyodide, or reuse the cached wheel."""
    cached = sorted(cache_dir.glob("vecalign-*.whl"))
    if cached:
        logger.info("Using cached %s", cached[-1])
        return cached[-1]
    cache_dir.mkdir(parents=True, exist_ok=True)
    pyodide = [
        "uv",
        "tool",
        "run",
        "--python",
        PYODIDE_PYTHON,
        "--from",
        "pyodide-cli",
        "--with",
        f"pyodide-build=={PYODIDE_BUILD_VERSION}",
        "pyodide",
    ]
    with tempfile.TemporaryDirectory() as tmp:
        checkout = Path(tmp) / "vecalign"
        subprocess.run(["git", "clone", VECALIGN_REPO, str(checkout)], check=True)
        subprocess.run(
            ["git", "checkout", "--detach", VECALIGN_COMMIT], cwd=checkout, check=True
        )
        for args in (
            ["xbuildenv", "install", PYODIDE_VERSION],
            ["xbuildenv", "install-emscripten"],
            ["build", "-o", str(cache_dir.resolve())],
        ):
            subprocess.run([*pyodide, *args], cwd=checkout, check=True)
    built = sorted(cache_dir.glob("vecalign-*.whl"))
    if not built:
        msg = f"No vecalign wheel produced in {cache_dir}"
        raise RuntimeError(msg)
    return built[-1]


def wheels_digest(wheels: list[Path]) -> str:
    digest = hashlib.sha256()
    for wheel in wheels:
        digest.update(wheel.read_bytes())
    return digest.hexdigest()[:HASH_LENGTH]


def prepare_web_assets(repo_root: Path, vecalign_wheel: Path) -> dict[str, object]:
    """Place both wheels in web/public/wheels/<hash>/ and write the runtime manifest."""
    public_dir = repo_root / "web" / "public"
    wheels_dir = public_dir / "wheels"
    shutil.rmtree(wheels_dir, ignore_errors=True)
    wheels_dir.mkdir(parents=True)
    with tempfile.TemporaryDirectory() as tmp:
        bibooks_wheel = build_bibooks_wheel(repo_root, Path(tmp))
        target = wheels_dir / wheels_digest([bibooks_wheel, vecalign_wheel])
        target.mkdir()
        shutil.copy2(bibooks_wheel, target / bibooks_wheel.name)
    shutil.copy2(vecalign_wheel, target / vecalign_wheel.name)
    manifest: dict[str, object] = {
        "pyodideVersion": PYODIDE_VERSION,
        "bibooksWheel": (target / bibooks_wheel.name)
        .relative_to(public_dir)
        .as_posix(),
        "vecalignWheel": (target / vecalign_wheel.name)
        .relative_to(public_dir)
        .as_posix(),
        "model": {
            "name": MODEL_NAME,
            "dtype": MODEL_DTYPE,
            "maxTokens": read_max_tokens(repo_root / "src" / "bibooks" / "config.py"),
        },
    }
    manifest_path = public_dir / "runtime-manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--vecalign-wheel",
        type=Path,
        help="Prebuilt vecalign Pyodide wheel; skips the emscripten build.",
    )
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    repo_root = Path(__file__).resolve().parent.parent
    check_vecalign_pin(repo_root / "pyproject.toml")
    if args.vecalign_wheel is not None:
        if not args.vecalign_wheel.is_file():
            msg = f"No such wheel: {args.vecalign_wheel}"
            raise FileNotFoundError(msg)
        vecalign_wheel = args.vecalign_wheel
    else:
        cache_dir = (
            repo_root
            / ".cache"
            / "pyodide-wheels"
            / f"vecalign-{VECALIGN_COMMIT[:HASH_LENGTH]}-pyodide-{PYODIDE_VERSION}"
        )
        vecalign_wheel = build_vecalign_wheel(cache_dir)
    manifest = prepare_web_assets(repo_root, vecalign_wheel)
    logger.info("Wrote runtime manifest: %s", json.dumps(manifest))
    return 0


if __name__ == "__main__":
    sys.exit(main())
