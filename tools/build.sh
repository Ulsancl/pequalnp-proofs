#!/bin/sh
# The machine-wide build queue. Every Lean build goes through it, so the machine runs
# at most SLOTS lakes at once, each held to JOBS lean workers, however many callers
# want one, first come first served. Run it from a tree's lean/ directory in place of lake:
#
#   ../tools/build.sh +PEqualNP.Library.L007        (same arguments as: lake build)
#   ../tools/build.sh --lake env lean Foo.lean      (any lake command, through the same queue)
#
# tools/bin/lake (first in PATH) sends every bare `lake build|env|exe` here, so this
# is the only door. SLOTS: $PEQUALNP_HOME/build-slots.conf (default 3). JOBS:
# $PEQUALNP_HOME/build-jobs.conf (default 3), set as LEAN_NUM_THREADS, which sizes lake's task
# pool (so at most JOBS lean processes per slot) and each lean's threads. Runs under nice -n 5.
# A slot is an OS lock under $PEQUALNP_HOME/build-slots. The lock is released
# when the last process using it exits, even after an abrupt interruption. Waiting prints one line a minute.
#
# SHARED COMPILED RESULTS. Lake's local artifact cache is on, one dir for every tree: a module
# whose input hash (its source, its transitive imports' outputs, toolchain, options) matches one
# compiled in any tree before is not compiled again; its outputs are hardlinked into this tree's
# .lake/build (LAKE_RESTORE_ARTIFACTS, so `lake env lean` finds the oleans).
set -u
HOME_DIR=${PEQUALNP_HOME:-$HOME/.pequalnp}
SLOTS=$( [ -f "$HOME_DIR/build-slots.conf" ] && cat "$HOME_DIR/build-slots.conf" || echo "${PEQUALNP_BUILD_SLOTS:-3}" )
JOBS=$( [ -f "$HOME_DIR/build-jobs.conf" ] && cat "$HOME_DIR/build-jobs.conf" || echo 3 )
if [ "${LAKE_ARTIFACT_CACHE:-}" != false ]; then   # the checker passes false: no shared cache for it
  export LAKE_ARTIFACT_CACHE=true LAKE_RESTORE_ARTIFACTS=true LAKE_CACHE_DIR="$HOME_DIR/lake-cache"
fi
export LEAN_NUM_THREADS="$JOBS" PEQUALNP_IN_QUEUE=1
if [ "${1:-}" = "--lake" ]; then shift; else set -- build "$@"; fi
D=$HOME_DIR/build-slots
mkdir -p "$D" || exit 1
case "$SLOTS" in ''|*[!0-9]*) echo 'invalid build slot count' >&2; exit 2 ;; esac
[ "$SLOTS" -gt 0 ] || { echo 'invalid build slot count' >&2; exit 2; }

# Lock the inherited file description, not the short-lived helper process.
# Keep the files in place: unlinking a lock file could create two lock owners.
try_slot() {
  if command -v flock >/dev/null 2>&1; then
    flock -n -E 75 9
  elif command -v python3 >/dev/null 2>&1; then
    python3 -c 'import fcntl, sys
try: fcntl.flock(9, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError: sys.exit(75)'
  else
    echo 'build queue requires flock or python3 with fcntl' >&2
    return 2
  fi
}
waited=0
while :; do
  i=1
  while [ "$i" -le "$SLOTS" ]; do
    # Allow an existing pre-upgrade build to finish. Empty legacy directories
    # have no owner and never block the new queue.
    holder=$(cat "$D/$i/pid" 2>/dev/null || :)
    case "$holder" in
      ''|*[!0-9]*|0) ;;
      *) if kill -0 "$holder" 2>/dev/null; then i=$((i + 1)); continue; fi ;;
    esac
    exec 9>>"$D/$i.lock"
    if try_slot; then
      exec nice -n 5 "$(dirname "$0")/bin/lake" "$@"
    else
      rc=$?
      [ "$rc" -eq 75 ] || exit "$rc"
    fi
    exec 9>&-
    i=$((i + 1))
  done
  sleep 2; waited=$((waited + 2))
  [ $((waited % 60)) -eq 0 ] && echo "build queue: waiting ${waited}s for one of $SLOTS slots" >&2
done
