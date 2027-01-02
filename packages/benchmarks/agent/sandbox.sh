#!/bin/bash
# Run the shell script on stdin in a workspace, where it sees nothing else:
#
#   sandbox.sh <workspace> <tmp> <node> <tools> <seconds> < script
#
# <node> is a Node installation and <tools> a directory with the `node_modules` the workspace
# uses. In namespaces of its own, the root holds those and the system's own programs, all
# read-only, the workspace as /work and <tmp> as /tmp, so that what one script leaves in either
# is there for the next. There is no network. Linux only, as root. It exits 97, with the reason
# on stderr, when it cannot set that up.
#
# The script could undo all of that as root, so it runs as a user without privileges, and the
# host's root is detached rather than hidden behind a chroot, which a process can leave.
set -u
export WS="$1" SCRATCH="$2" NODE="$3" TOOLS="$4" NOBODY=65534
# Every script gets a root of its own here, in a mount namespace only it sees.
export ROOT=/run/kumiki-benchmarks
mkdir -p "$ROOT" && chown -R "$NOBODY:$NOBODY" "$WS" "$SCRATCH" || exit 97
# Node reads the output from a socket, and only a pipe can be opened again as /dev/stdout.
exec > >(cat) 2> >(cat >&2)
exec timeout -k 2 "$5" unshare --net --ipc --uts --mount --pid --fork --kill-child --propagation private /bin/bash -c '
  mount -t tmpfs -o mode=755 tmpfs "$ROOT" || exit 97
  mkdir "$ROOT"/{work,tmp,proc,dev,host} || exit 97
  bind() { mkdir -p "$ROOT$2" && mount --bind "$1" "$ROOT$2" && mount -o "remount,bind,ro" "$ROOT$2"; }
  for dir in usr lib lib64 bin etc/alternatives; do
    [ ! -d "/$dir" ] || bind "/$dir" "/$dir" || exit 97
  done
  bind "$NODE" /node && bind "$TOOLS" /tools || exit 97
  mount --bind "$WS" "$ROOT/work" && mount --bind "$SCRATCH" "$ROOT/tmp" || exit 97
  for device in null zero urandom; do
    touch "$ROOT/dev/$device" && mount --bind "/dev/$device" "$ROOT/dev/$device" || exit 97
  done
  ln -s /proc/self/fd "$ROOT/dev/fd" && ln -s fd/0 "$ROOT/dev/stdin" &&
    ln -s fd/1 "$ROOT/dev/stdout" && ln -s fd/2 "$ROOT/dev/stderr" || exit 97
  mount -t proc proc "$ROOT/proc" && cat > "$ROOT/script" || exit 97
  pivot_root "$ROOT" "$ROOT/host" && cd / && umount -l /host && rmdir /host || exit 97
  chown "$NOBODY" /proc/self/fd/{1,2} || exit 97
  exec setpriv --reuid="$NOBODY" --regid="$NOBODY" --clear-groups --inh-caps=-all \
    --bounding-set=-all --no-new-privs \
    /usr/bin/env -i -C /work HOME=/tmp PATH=/tools/node_modules/.bin:/node/bin:/usr/bin:/bin \
    NODE_PATH=/tools/node_modules NO_COLOR=1 LANG=C.UTF-8 /bin/bash /script < /dev/null
'
