"""Fast-forward a clean main checkout while the EcoRoute workspace is open."""
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.check_output(
        ["git", *args], cwd=ROOT, text=True, timeout=60
    ).strip()


def ready():
    return (git("branch", "--show-current") == "main"
            and not git("status", "--porcelain")
            and not any((ROOT / git("rev-parse", "--git-path", marker)).exists()
                        for marker in ("MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD",
                                       "rebase-merge", "rebase-apply", "BISECT_START")))


def sync():
    if ready():
        git("fetch", "--quiet", "origin", "main")
        target = git("rev-parse", "FETCH_HEAD")
        if target == git("rev-parse", "HEAD"):
            return "Up to date"
        if ready():
            return git("merge", "--ff-only", "--no-autostash", "--no-overwrite-ignore", target)
    return "Paused. Check git status and switch to a clean main branch."


if __name__ == "__main__":
    previous = None
    while True:
        try:
            message = sync()
        except (OSError, subprocess.SubprocessError) as error:
            message = f"Sync failed. Check Git before retrying. {error}"
        if message != previous:
            print(message, flush=True)
            previous = message
        time.sleep(60)
