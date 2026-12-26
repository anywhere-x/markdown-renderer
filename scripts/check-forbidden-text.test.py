#!/usr/bin/env python3
"""What check-forbidden-text.py must do. Run: python3 scripts/check-forbidden-text.test.py"""
import os, pathlib, subprocess, sys, tempfile, textwrap

SCRIPT = pathlib.Path(__file__).with_name("check-forbidden-text.py").resolve()
PATTERNS = textwrap.dedent(r"""
    # an address this list refuses (the test uses the documentation range so it names no real network)
    \b192\.0\.2\.\d{1,3}\b
    # a private key with a body
    -----BEGIN (?:RSA )?PRIVATE KEY-----\n(?:[A-Za-z0-9+/=]{40,}\n){5,}
    # a two-letter name
    (?<![A-Za-z0-9_-])ZZ(?![A-Za-z0-9_-])
    # an address domain the project keeps out
    @internal\.invalid\b
""")

class Repo:
    def __init__(self, root: pathlib.Path):
        self.root = root
        root.mkdir(parents=True, exist_ok=True)
        subprocess.run(["git", "init", "-q"], cwd=root, check=True)
        (root / ".git" / "info").mkdir(exist_ok=True)
        self.patterns = root / ".git" / "info" / "forbidden-text"
        self.patterns.write_text(PATTERNS)
    def add(self, rel: str, text: str):
        f = self.root / rel; f.parent.mkdir(parents=True, exist_ok=True); f.write_text(text)
        subprocess.run(["git", "add", "-f", rel], cwd=self.root, check=True)
    def scan(self, *extra: str):
        r = subprocess.run([sys.executable, str(SCRIPT), str(self.root), *extra], capture_output=True, text=True)
        return r.returncode, r.stdout + r.stderr

def expect(label, got, want_code, want_in=None, want_not_in=None):
    code, out = got
    ok = code == want_code and (want_in is None or want_in in out) and (want_not_in is None or want_not_in not in out)
    print(f"  {'ok  ' if ok else 'FAIL'} {label}" + ("" if ok else f"\n        got exit {code}, expected {want_code}\n        output: {out.strip()[:300]}"))
    return ok

passed = True
with tempfile.TemporaryDirectory() as d:
    # ---- refused ----
    t = pathlib.Path(d) / "a"; r = Repo(t)
    r.add("config.ts", 'export const host = "192.0.2.9";\n')
    passed &= expect("a private address is refused, at its file and line", r.scan(), 1, "config.ts:1:")
    t = pathlib.Path(d) / "b"; r = Repo(t)
    r.add("notes.md", "we use ZZ for the backend\n")
    passed &= expect("a two-letter name is refused", r.scan(), 1, "notes.md:1:")
    t = pathlib.Path(d) / "c"; r = Repo(t)
    key = "-----BEGIN RSA PRIVATE KEY-----\n" + "".join("A" * 64 + "\n" for _ in range(6)) + "-----END RSA PRIVATE KEY-----\n"
    r.add("deploy/id_rsa", key)
    code, out = r.scan()
    passed &= expect("a private key with a body is refused, reported where it starts", (code, out), 1, "deploy/id_rsa:1:")
    t = pathlib.Path(d) / "d"; r = Repo(t)
    r.add("staged.ts", "const a = 1;\n"); r.add("later.ts", 'const ip = "192.0.2.1";\n')
    subprocess.run(["git", "reset", "-q"], cwd=t, check=True); r.add("staged.ts", "const a = 1;\n")
    passed &= expect("--staged scans only what is staged (the clean file) and passes", r.scan("--staged"), 0)

    # ---- allowed ----
    t = pathlib.Path(d) / "e"; r = Repo(t)
    r.add("fixture.rs", 'const KEY: &[u8] = b"-----BEGIN PRIVATE KEY-----\\nMAA=\\n-----END PRIVATE KEY-----\\n";\n')
    passed &= expect("a private-key header alone (a test fixture) is allowed", r.scan(), 0)
    t = pathlib.Path(d) / "f"; r = Repo(t)
    r.add("docs.md", "see https://www.postgresql.org/docs/current/protocol-flow.html#id-1.192.0.2.1\n")
    passed &= expect("a documentation anchor that looks like an address is allowed", r.scan(), 0)
    t = pathlib.Path(d) / "g"; r = Repo(t)
    (t / "logo.icns").write_bytes(b"\x00\x01\x10.1.2.3\x00LS\x00" * 20); subprocess.run(["git", "add", "-f", "logo.icns"], cwd=t, check=True)
    passed &= expect("a binary is never opened", r.scan(), 0)
    t = pathlib.Path(d) / "h"; r = Repo(t)
    r.add("min.js", "var " + ";var ".join(f"a{i}=1" for i in range(120)) + ";const ZZ=.001,To=2;\n")
    passed &= expect("a minified line is not scanned for names", r.scan(), 0)
    t = pathlib.Path(d) / "i"; r = Repo(t)
    r.add("keep.ts", "const xZZy = 1; const ZZ_top = 2; const A = 3;\n")
    passed &= expect("a name inside a longer identifier is allowed", r.scan(), 0)
    t = pathlib.Path(d) / "j"; r = Repo(t)
    r.patterns.unlink(); (t / "forbidden-text.txt").write_text(PATTERNS)
    r.add("x.ts", 'const ip = "192.0.2.1";\n')
    passed &= expect("without the private list the tracked template is used", r.scan(), 1, "x.ts:1:")

    # ---- the identity a commit is made under ----
    t = pathlib.Path(d) / "l"; r = Repo(t)
    r.add("fine.ts", "const ok = 1;\n")
    env = dict(os.environ, GIT_AUTHOR_NAME="Dev", GIT_AUTHOR_EMAIL="dev@internal.invalid",
               GIT_COMMITTER_NAME="Dev", GIT_COMMITTER_EMAIL="dev@internal.invalid")
    code = subprocess.run([sys.executable, str(SCRIPT), str(t), "--staged", "--identity"],
                          capture_output=True, text=True, env=env).returncode
    passed &= expect("--identity refuses a commit under a matching address", (code, ""), 1)
    passed &= expect("without --identity the address is not looked at", r.scan("--staged"), 0)
    t = pathlib.Path(d) / "m"; r = Repo(t)
    r.add("fine.ts", "const ok = 1;\n")
    env = dict(os.environ, GIT_AUTHOR_NAME="Dev", GIT_AUTHOR_EMAIL="dev@example.org",
               GIT_COMMITTER_NAME="Dev", GIT_COMMITTER_EMAIL="dev@example.org")
    code = subprocess.run([sys.executable, str(SCRIPT), str(t), "--staged", "--identity"],
                          capture_output=True, text=True, env=env).returncode
    passed &= expect("--identity allows a commit under any other address", (code, ""), 0)

    # ---- usage errors ----
    t = pathlib.Path(d) / "k"; r = Repo(t)
    passed &= expect("a pattern that does not compile is a usage error", r.scan("--patterns", str(t / "nope")), 2)
    bad = t / "bad.txt"; bad.write_text("[unclosed\n")
    passed &= expect("an unreadable patterns file is a usage error", r.scan("--patterns", str(bad)), 2)
    empty = t / "empty.txt"; empty.write_text("# only comments\n\n")
    passed &= expect("a patterns file with no patterns is a usage error", r.scan("--patterns", str(empty)), 2)

print("\n  ALL PASS" if passed else "\n  FAILURES")
sys.exit(0 if passed else 1)
