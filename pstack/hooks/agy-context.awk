# Emits Antigravity SessionStart JSON:
#   {"injectSteps":[{"systemMessage":{"systemMessage":"..."}}]}
# Substitutes literal {{PLUGIN_ROOT}} from ENVIRON["PSTACK_PLUGIN_ROOT"]
# without awk -v backslash expansion or gsub & substitution hazards.

function esc(s,    out, i, c) {
  if (!esc_ready) {
    for (i = 1; i < 32; i++) esc_ctl[sprintf("%c", i)] = 1
    esc_ctl[sprintf("%c", 127)] = 1
    delete esc_ctl["\t"]
    delete esc_ctl["\r"]
    esc_ready = 1
  }
  out = ""
  for (i = 1; i <= length(s); i++) {
    c = substr(s, i, 1)
    if (c == "\\") out = out "\\\\"
    else if (c == "\"") out = out "\\\""
    else if (c == "\t") out = out "\\t"
    else if (c == "\r") out = out "\\r"
    else if (!(c in esc_ctl)) out = out c
  }
  return out
}

function replace_literal(str, needle, repl,    out, pos, nlen) {
  nlen = length(needle)
  out = ""
  while ((pos = index(str, needle)) > 0) {
    out = out substr(str, 1, pos - 1) repl
    str = substr(str, pos + nlen)
  }
  return out str
}

BEGIN {
  root = ENVIRON["PSTACK_PLUGIN_ROOT"]
}

{
  lines[++n] = replace_literal($0, "{{PLUGIN_ROOT}}", root)
}

END {
  out = ""
  for (i = 1; i <= n; i++) out = out (i > 1 ? "\\n" : "") esc(lines[i])
  print "{\"injectSteps\":[{\"systemMessage\":{\"systemMessage\":\"" out "\"}}]}"
}
