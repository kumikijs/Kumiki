#!/bin/bash
# Run one shell command in a workspace, where it sees nothing else:
#
#   sandbox.sh <workspace> <tmp> <node> <tools> <seconds> <command>
#
# <node> is a Node installation and <tools> a directory with the `node_modules` the workspace
# uses. In a mount and network namespace of its own, the root holds those and the system's own
# programs, all read-only, the workspace as /work and <tmp> as /tmp, so that what one command
# leaves in either is there for the next. There is no network. Linux only, as root.
set -u
export WS="$1" SCRATCH="$2" NODE="$3" TOOLS="$4" COMMAND="$6"
exec timeout -k 2 "$5" unshare --net --mount --pid --fork --kill-child --propagation private /bin/bash -c '
  root=$(mktemp -d) && mount -t tmpfs tmpfs "$root" || exit 97
  mkdir -p "$root"/{usr,lib,lib64,bin,etc/alternatives,node,tools,work,tmp,proc,dev}
  bind() { mount --bind "$1" "$root$2" && mount -o "remount,bind,ro" "$root$2"; }
  for dir in usr lib lib64 bin etc/alternatives; do bind "/$dir" "/$dir" || exit 97; done
  bind "$NODE" /node && bind "$TOOLS" /tools || exit 97
  mount --bind "$WS" "$root/work" && mount --bind "$SCRATCH" "$root/tmp" || exit 97
  for device in null zero urandom; do
    touch "$root/dev/$device" && mount --bind "/dev/$device" "$root/dev/$device" || exit 97
  done
  mount -t proc proc "$root/proc" || exit 97
  exec chroot "$root" /usr/bin/env -i -C /work HOME=/tmp PATH=/tools/node_modules/.bin:/node/bin:/usr/bin:/bin \
    NODE_PATH=/tools/node_modules NO_COLOR=1 LANG=C.UTF-8 /bin/bash -c "$COMMAND"
'
