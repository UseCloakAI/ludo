#!/usr/bin/env bash
# Every shipped script must parse as an ES module, or the game won't load at all ("Unexpected token" on
# the loading screen). Run before any upload: a broken build never reaches players. Usage: syntax_check.sh lowtide
set -u
root="${1:-lowtide}"; bad=0; n=0
while IFS= read -r -d '' f; do
  n=$((n + 1))
  if ! node --input-type=module --check < "$f" 2>/tmp/syntax_err; then
    bad=1
    line=$(head -1 /tmp/syntax_err | sed 's/^\[stdin\]://')
    msg=$(grep -m1 -E '^[A-Za-z]*Error' /tmp/syntax_err)
    echo "::error file=$f,line=$line::$msg"
    sed -n 1,5p /tmp/syntax_err
  fi
done < <(find "$root" -name '*.js' -not -path "$root/vendor/*" -not -path "$root/tools/*" -print0)
echo "checked $n scripts"
exit $bad
