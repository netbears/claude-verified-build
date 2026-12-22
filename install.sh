#!/usr/bin/env sh
# Install (or update) the two verified-build skills, the one engine they both drive and the
# worker agent its lanes run as, into one or more Claude Code config directories. The five
# files travel together: each skill is only an entry point (both send the
# orchestrator to skills/verified-build/parallel-runs.md when several runs are live) and drives
# $CLAUDE_CONFIG_DIR/workflows/build-verify-patch.js, which starts its agents as the type
# defined in $CLAUDE_CONFIG_DIR/agents/verified-build-worker.md.
#
#   ./install.sh                      # into $CLAUDE_CONFIG_DIR, or ~/.claude if unset
#   ./install.sh ~/.claude-work ~/.claude-personal
#   ./install.sh user@host:~/.claude  # remote targets go through ssh + scp
#
# Before copying anything it checks the tools an install and a run depend on, and
# runs ./check.sh when node is available, so a broken engine is never installed.
# Pass --no-check to skip the engine check (for a box without node).
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
SKILL="$HERE/skills/verified-build/SKILL.md"
SKILL_SMALL="$HERE/skills/verified-build-small/SKILL.md"
PARALLEL="$HERE/skills/verified-build/parallel-runs.md"
ENGINE="$HERE/workflows/build-verify-patch.js"
WORKER="$HERE/agents/verified-build-worker.md"

CHECK=1
if [ "${1:-}" = "--no-check" ]; then CHECK=0; shift; fi
if [ "$#" -eq 0 ]; then set -- "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"; fi

fail() { echo "install.sh: $*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

# --- dependencies -------------------------------------------------------------
# git: every lane of a run commits and diffs. node: only for check.sh. ssh/scp: remote
# targets. A checksum tool: md5sum (GNU) or md5 (BSD/macOS) — same digest, different name.
have git || fail "git is required: every lane of a run commits and diffs"
if have md5sum; then SUM='md5sum'; elif have md5; then SUM='md5 -r'; else fail "need md5sum or md5 to print checksums"; fi
for T in "$@"; do
  case "$T" in *:*) have ssh || fail "ssh is required for remote target $T"; have scp || fail "scp is required for remote target $T" ;; esac
done
if [ "$CHECK" -eq 1 ]; then
  if have node; then
    "$HERE/check.sh" || fail "check.sh failed; nothing installed"
  else
    echo "install.sh: WARNING node not found, engine not checked (node is needed only for check.sh; a run does not need it)" >&2
  fi
fi

# --- install ------------------------------------------------------------------
# A remote path may start with `~`. The remote shell expands it only when unquoted, so
# it is rewritten to $HOME inside a double-quoted command (which also survives spaces);
# scp keeps the original spelling, which both its legacy and SFTP modes expand.
for T in "$@"; do
  case "$T" in
    *:*)
      HOST=${T%%:*}; DIR=${T#*:}
      case "$DIR" in
        '~') RDIR='$HOME' ;;
        '~/'*) RDIR='$HOME'${DIR#\~} ;;
        *) RDIR=$DIR ;;
      esac
      ssh "$HOST" "mkdir -p \"$RDIR/skills/verified-build\" \"$RDIR/skills/verified-build-small\" \"$RDIR/workflows\" \"$RDIR/agents\""
      scp -q "$SKILL" "$HOST:$DIR/skills/verified-build/SKILL.md"
      scp -q "$PARALLEL" "$HOST:$DIR/skills/verified-build/parallel-runs.md"
      scp -q "$SKILL_SMALL" "$HOST:$DIR/skills/verified-build-small/SKILL.md"
      scp -q "$ENGINE" "$HOST:$DIR/workflows/build-verify-patch.js"
      scp -q "$WORKER" "$HOST:$DIR/agents/verified-build-worker.md"
      echo "installed to $T"
      ssh "$HOST" "if command -v md5sum >/dev/null 2>&1; then S=md5sum; else S='md5 -r'; fi; \$S \"$RDIR/skills/verified-build/SKILL.md\" \"$RDIR/skills/verified-build/parallel-runs.md\" \"$RDIR/skills/verified-build-small/SKILL.md\" \"$RDIR/workflows/build-verify-patch.js\" \"$RDIR/agents/verified-build-worker.md\""
      ;;
    *)
      mkdir -p "$T/skills/verified-build" "$T/skills/verified-build-small" "$T/workflows" "$T/agents"
      cp "$SKILL" "$T/skills/verified-build/SKILL.md"
      cp "$PARALLEL" "$T/skills/verified-build/parallel-runs.md"
      cp "$SKILL_SMALL" "$T/skills/verified-build-small/SKILL.md"
      cp "$ENGINE" "$T/workflows/build-verify-patch.js"
      cp "$WORKER" "$T/agents/verified-build-worker.md"
      echo "installed to $T"; $SUM "$T/skills/verified-build/SKILL.md" "$T/skills/verified-build/parallel-runs.md" "$T/skills/verified-build-small/SKILL.md" "$T/workflows/build-verify-patch.js" "$T/agents/verified-build-worker.md"
      ;;
  esac
done
echo "source:"; $SUM "$SKILL" "$PARALLEL" "$SKILL_SMALL" "$ENGINE" "$WORKER"
echo "Every target above should carry the same five digests. Restart every Claude Code session that will use it:"
echo "a session started before the install does not know the worker agent, and a run in it stops at the probe."
