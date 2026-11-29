#!/bin/sh
set -eu

# Antigravity SessionStart routing hook for pstack (Hybrid).
# Runs with cwd set to the plugin root and PLUGIN_ROOT in the environment.
# Honors PSTACK_SESSION_HOOK=off and `session hook: off` in ~/.gemini/config/pstack-models.md.

export LC_ALL=C

if [ "${PSTACK_SESSION_HOOK:-}" = off ]; then
  printf '{}\n'
  exit 0
fi

sheet="${PSTACK_MODELS_SHEET:-$HOME/.gemini/config/pstack-models.md}"

if [ -f "$sheet" ] && [ -r "$sheet" ]; then
  utf16=false
  if [ "$(od -An -tx1 -N2 "$sheet" 2>/dev/null | tr -d ' \n')" = fffe ]; then
    if iconv -f UTF-16LE -t UTF-8 "$sheet" >/dev/null 2>&1; then
      utf16=true
    else
      sheet=""
    fi
  fi

  if [ -n "$sheet" ]; then
    bom=$(printf '\357\273\277')
    cr=$(printf '\r')
    normalized=$(
      if $utf16; then iconv -f UTF-16LE -t UTF-8 "$sheet"; else cat "$sheet"; fi |
        tr '\000' '\001' | sed -e "1s/^$bom//" -e "s/$cr\$//"
    ) || normalized=""

    if printf '%s\n' "$normalized" | grep -qE '^[[:space:]]*session hook:[[:space:]]*[Oo][Ff][Ff][[:space:]]*$'; then
      printf '{}\n'
      exit 0
    fi
  fi
fi

plugin_root="${PLUGIN_ROOT:-$(pwd)}"
PSTACK_PLUGIN_ROOT="$plugin_root" awk -f ./hooks/agy-context.awk ./hooks/session-start-agy.md
