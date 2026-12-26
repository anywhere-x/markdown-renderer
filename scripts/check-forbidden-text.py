#!/usr/bin/env python3
"""Refuse to commit text the project has declared off limits.

usage:
  check-forbidden-text.py <repo-dir> [--patterns <file>] [--staged] [--identity] [--list]
                        [--ignored-extensions a,b,c] [--minified-line N]

Scans every file git would commit (tracked plus untracked-not-ignored) for each line of the
patterns file. A pattern line is a Python regular expression; blank lines and lines starting
with `#` are ignored. A file is reported for the first line that matches.

  --identity      with --staged, also refuse when the author or committer this commit would be
                  recorded under matches a pattern. The hook passes it, so a commit made under an
                  address the project keeps out of its files is refused as well.

Exit status
  0  no match
  1  at least one match — printed as `path:line: text`
  2  usage error (no patterns file, unreadable pattern, …)

Where the patterns live
  The repository ships a template with only public rules. Each checkout keeps its own list in
  a file git ignores, so the project's own names never enter the repository. `--patterns`
  names the file; the pre-commit hook looks for `.git/info/forbidden-text` first and falls
  back to the tracked template.

What is not scanned
  - binaries and images (see --ignored-extensions): two-letter names occur at random inside them
  - lines longer than --minified-line: minified third-party code names its variables with
    one or two letters, and a short name cannot be told apart from those
  - SVG paths and documentation anchors that merely look like an address
"""
import argparse, pathlib, re, subprocess, sys

DEFAULT_IGNORED = ("icns png jpg jpeg gif ico webp mp4 wasm woff woff2 ttf eot pdf zip gz tgz xz "
                  "lockb ds_store").split()
MINIFIED_LINE = 400
# Text around a match that makes it not a secret: documentation anchors that merely look like an
# address, and vector paths whose coordinates do.
NOT_TEXT = re.compile(
    r"postgresql\.org/docs[^\s]*#id-1\.\d+\.\d+\.\d+"  # a documentation URL with a version-like anchor
    r"|^\S+\.(svg|icns|png):"                              # vector paths and images
)

def git_files(repo: pathlib.Path) -> list[str]:
    out = subprocess.run(["git", "ls-files", "-co", "--exclude-standard", "-z"], cwd=repo,
                         capture_output=True, check=True).stdout.decode("utf-8", "replace")
    return [f for f in out.split("\0") if f]

def git_staged(repo: pathlib.Path) -> list[str]:
    out = subprocess.run(["git", "diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"],
                         cwd=repo, capture_output=True, check=True).stdout.decode("utf-8", "replace")
    return [f for f in out.split("\0") if f]

def load_patterns(path: pathlib.Path) -> list[tuple[str, re.Pattern]]:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as error:
        print(f"check-forbidden-text: cannot read patterns: {error}", file=sys.stderr)
        sys.exit(2)
    patterns = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        try:
            patterns.append((line, re.compile(line)))
        except re.error as error:
            print(f"check-forbidden-text: bad pattern {line!r}: {error}", file=sys.stderr)
            sys.exit(2)
    if not patterns:
        print("check-forbidden-text: the patterns file has no patterns", file=sys.stderr)
        sys.exit(2)
    return patterns

def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("repo", nargs="?", default=".", help="repository to scan (default: the current directory)")
    ap.add_argument("--patterns", help="file of regular expressions, one per line")
    ap.add_argument("--staged", action="store_true", help="scan only what is staged for this commit")
    ap.add_argument("--list", action="store_true", help="name the files that would be scanned, then stop")
    ap.add_argument("--ignored-extensions", dest="ignored_extensions", default=",".join(DEFAULT_IGNORED),
                    help=f"file extensions never opened (default: {','.join(DEFAULT_IGNORED)})")
    ap.add_argument("--minified-line", type=int, default=MINIFIED_LINE,
                    help=f"lines longer than this are minified code and are not scanned (default: {MINIFIED_LINE})")
    ap.add_argument("--list-names", action="store_true", help="also print the matched pattern per hit")
    ap.add_argument("--identity", action="store_true",
                    help="with --staged: also refuse when the commit's author or committer matches a pattern")
    args = ap.parse_args()
    repo = pathlib.Path(args.repo).resolve()
    ignored = {e.strip().lstrip(".").lower() for e in args.ignored_extensions.split(",") if e.strip()}
    pattern_path = pathlib.Path(args.patterns) if args.patterns else None
    if pattern_path is None:
        for candidate in (repo / ".git" / "info" / "forbidden-text", repo / "forbidden-text.txt"):
            if candidate.is_file():
                pattern_path = candidate
                break
    if pattern_path is None:
        print("check-forbidden-text: no patterns file. Copy forbidden-text.txt to "
              ".git/info/forbidden-text and add your own rules.", file=sys.stderr)
        return 2
    patterns = load_patterns(pattern_path)
    if args.list:
        for f in (git_staged(repo) if args.staged else git_files(repo)):
            if pathlib.Path(f).suffix.lower().lstrip(".") not in ignored:
                print(f)
        return 0
    files = git_staged(repo) if args.staged else git_files(repo)
    hits = 0
    for rel in files:
        if pathlib.Path(rel).suffix.lower().lstrip(".") in ignored:
            continue
        try:
            text = (repo / rel).read_text(errors="replace")
        except OSError:
            continue
        # Patterns are matched against the whole file so that one may span lines (a key's header and
        # body). Very long lines are left out first: they are minified code, and a pattern that looks
        # for a short name would match a variable in it.
        if max((len(l) for l in text.splitlines()), default=0) <= args.minified_line:
            chunks = [(0, text)]
        else:
            chunks = [(sum(len(l) + 1 for l in text.splitlines()[:i]), l + "\n")
                      for i, l in enumerate(text.splitlines()) if len(l) <= args.minified_line]
        for offset, chunk in chunks:
            where = f"{rel}:"
            for source, rx in patterns:
                m = rx.search(chunk)
                if not m:
                    continue
                start = offset + m.start()
                no = text.count("\n", 0, start) + 1
                if NOT_TEXT.search(f"{rel}:{chunk[max(0, m.start() - 80):m.end() + 40]}"):
                    continue
                line = text.splitlines()[no - 1] if no - 1 < len(text.splitlines()) else ""
                shown = m.group(0) if "\n" in m.group(0) else line
                print(f"{rel}:{no}: {shown.strip()[:160]!r}")
                if args.list_names:
                    print(f"    matched: {source}")
                hits += 1
                break
    if args.identity:
        # The name and address a commit is made under travel with the history and are harder to
        # remove than a line in a file, so they are held to the same list as the content.
        for role in ("AUTHOR", "COMMITTER"):
            name = subprocess.run(["git", "var", f"GIT_{role}_IDENT"], cwd=repo, capture_output=True, text=True)
            if name.returncode != 0:
                continue
            ident = name.stdout.strip()
            for source, rx in patterns:
                if rx.search(ident):
                    print(f"commit {role.lower()} identity matches {source!r}: {ident}")
                    hits += 1
    if hits:
        print(f"check-forbidden-text: {hits} match(es). The text above must not be committed.", file=sys.stderr)
    return 1 if hits else 0

if __name__ == "__main__":
    sys.exit(main())
