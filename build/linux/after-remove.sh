#!/bin/bash
# electron-builder 26.18.1's templates/linux/after-remove.tpl as it is, which a custom script replaces, then ours.

# Delete the link to the binary
# update-alternatives --remove <name> <path>: 'path' must be the registered alternative binary,
# not the generic symlink — see https://man7.org/linux/man-pages/man1/update-alternatives.1.html
if type update-alternatives >/dev/null 2>&1; then
    update-alternatives --remove '${executable}' '/opt/${sanitizedProductName}/${executable}'
else
    rm -f '/usr/bin/${executable}'
fi

APPARMOR_PROFILE_DEST='/etc/apparmor.d/${executable}'

# Remove and unload apparmor profile.
if [ -f "$APPARMOR_PROFILE_DEST" ]; then
  # Unload the profile from the running kernel before deleting the file so the
  # policy is not left enforced until the next reboot.  Mirror the chroot guard
  # used in the after-install script — live AppArmor operations are not
  # meaningful inside a chroot.
  # https://wiki.debian.org/AppArmor/HowToUse
  if apparmor_status --enabled > /dev/null 2>&1; then
    if ! { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
      apparmor_parser --remove "$APPARMOR_PROFILE_DEST" || true
    fi
  fi
  rm -f "$APPARMOR_PROFILE_DEST"
fi

# Stops each user's background service, which runs from their data folder's bin/<build>/, outside the package:
# only on a removal (deb's remove or purge, rpm's 0), never an update's, so the daemon outlives an update [D60].
# SIGTERM, as a newer daemon stops an older one; hosts and their agents stay, as with brew's uninstall [D233].
case "$1" in
  remove|purge|0)
    for p in /proc/[0-9]*; do
      case "$(readlink "$p/exe" 2>/dev/null)" in */bin/[0-9]*/brigadierd) kill -TERM "${p#/proc/}" 2>/dev/null ;; esac
    done
    ;;
esac
