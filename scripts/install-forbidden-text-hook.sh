#!/bin/sh
# Install the pre-commit hook that refuses forbidden text. Run once per clone:
#   sh scripts/install-forbidden-text-hook.sh
# The hook runs scripts/check-forbidden-text.py over what is staged. It reads your own rules from
# .git/info/forbidden-text when that file exists, and otherwise the tracked forbidden-text.txt.
# It also refuses a commit whose author or committer address matches a rule, so the name a project
# keeps out of its files cannot leave through the history instead.
# When a paired document is staged it also runs the bilingual pairing check, so a change to one
# side that was not re-recorded is refused rather than discovered later.
# To add rules that must stay private, create .git/info/forbidden-text — git never commits that path.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
hooks=$(git -C "$root" rev-parse --git-path hooks)
mkdir -p "$hooks"
hook="$hooks/pre-commit"
if [ -e "$hook" ] && ! grep -q "check-forbidden-text" "$hook"; then
  printf 'refusing to overwrite %s: it is not a hook this script installed\n' "$hook" >&2
  exit 1
fi
cat > "$hook" <<'HOOK'
#!/bin/sh
# Installed by scripts/install-forbidden-text-hook.sh.
#   1. check-forbidden-text over the staged files, and over the identity this commit is made under
#   2. the bilingual pairing check, when a paired document is among the staged files
root=$(git rev-parse --show-toplevel)
python3 "$root/scripts/check-forbidden-text.py" "$root" --staged --identity || exit 1
# A pairing is X.md, X.zh.md and X.i18n.yaml: the record carries no language suffix, so both
# sides are recognised by stripping theirs. Editing either side without re-recording the pairing
# leaves the two out of step, and nothing else in the suite notices.
paired=0
for f in $(git diff --cached --name-only --diff-filter=ACMR -- '*.md' '*.i18n.yaml'); do
  case "$f" in
    *.i18n.yaml) paired=1 ;;
    *.zh.md) [ -f "${f%.zh.md}.i18n.yaml" ] && paired=1 ;;
    *) [ -f "${f%.md}.i18n.yaml" ] && paired=1 ;;
  esac
done
if [ "$paired" = 1 ]; then
  (cd "$root" && npm run --silent check:i18n) || {
    echo "commit refused: a paired document changed and its pairing record is out of step." >&2
    echo "  re-record it with the repository's pairing script (see CONTRIBUTING), then stage the record too." >&2
    exit 1
  }
fi
exit 0
HOOK
chmod +x "$hook"
if [ ! -e "$(git -C "$root" rev-parse --git-path info/forbidden-text)" ]; then
  printf 'no private rules yet: copy forbidden-text.txt to %s and add your own\n' "$(git -C "$root" rev-parse --git-path info/forbidden-text)"
fi
printf 'installed %s\n' "$hook"
