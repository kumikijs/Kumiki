#!/bin/bash
# Run one shell command in a workspace, where it sees nothing else:
#
#   sandbox.sh <workspace> <tmp> <node> <tools> <seconds> <command>
#
# <node> is a Node installation and <tools> a directory with the `node_modules` the workspace
# uses. In namespaces of its own, the root holds those and the system's own programs, all
# read-only, the workspace as /work and <tmp> as /tmp, so that what one command leaves in either
# is there for the next. There is no network. Linux only, as root.
#
# The command could undo all of that as root, so it runs as a user without privileges, and the
# host's root is detached rather than hidden behind a chroot, which a process can leave.
set -u
export WS="$1" SCRATCH="$2" NODE="$3" TOOLS="$4" COMMAND="$6" NOBODY=65534
# Every command mounts its own root here, in a mount namespace only it sees.
export ROOT=/run/kumiki-benchmarks
mkdir -p "$ROOT" || exit 97
chown -R "$NOBODY:$NOBODY" "$WS" "$SCRATCH" || exit 97
exec timeout -k 2 "$5" unshare --net --ipc --uts --mount --pid --fork --kill-child --propagation private /bin/bash -c '
  mount -t tmpfs -o mode=755 tmpfs "$ROOT" || exit 97
  mkdir -p "$ROOT"/{usr,lib,lib64,bin,etc/alternatives,node,tools,work,tmp,proc,dev,host}
  bind() { mount --bind "$1" "$ROOT$2" && mount -o "remount,bind,ro" "$ROOT$2"; }
  for dir in usr lib lib64 bin etc/alternatives; do bind "/$dir" "/$dir" || exit 97; done
  bind "$NODE" /node && bind "$TOOLS" /tools || exit 97
  mount --bind "$WS" "$ROOT/work" && mount --bind "$SCRATCH" "$ROOT/tmp" || exit 97
  for device in null zero urandom; do
    touch "$ROOT/dev/$device" && mount --bind "/dev/$device" "$ROOT/dev/$device" || exit 97
  done
  mount -t proc proc "$ROOT/proc" || exit 97
  pivot_root "$ROOT" "$ROOT/host" && cd / && umount -l /host && rmdir /host || exit 97
  exec setpriv --reuid="$NOBODY" --regid="$NOBODY" --clear-groups --inh-caps=-all \
    --bounding-set=-all --no-new-privs \
    /usr/bin/env -i -C /work HOME=/tmp PATH=/tools/node_modules/.bin:/node/bin:/usr/bin:/bin \
    NODE_PATH=/tools/node_modules NO_COLOR=1 LANG=C.UTF-8 /bin/bash -c "$COMMAND"
'
