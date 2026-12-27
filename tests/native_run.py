#!/usr/bin/env python3
"""Run the native Dew fixture on a private Xvfb and check it stays alive."""
import os
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path


def main():
    exe = Path(__file__).resolve().parents[1] / "build" / "native-fixture" / "dew-fixture"
    if not exe.is_file():
        sys.exit(f"missing {exe}: build with make -f ../../waozi/dew/Makefile native")
    xvfb = shutil.which("xvfb-run")
    if xvfb is None:
        sys.exit("xvfb-run not found")
    env = {key: value for key, value in os.environ.items() if key not in
           {'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS', 'SESSION_MANAGER',
            'GTK_IM_MODULE', 'QT_IM_MODULE', 'XMODIFIERS'}}
    env.update(HARMONY_DESKTOP_RECOVERY='0')
    process = subprocess.Popen(
        [xvfb, '-a', '--server-args=-screen 0 1280x900x24 -nolisten tcp', str(exe)],
        env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        start_new_session=True)
    try:
        time.sleep(4)
        if process.poll() is not None:
            sys.exit(f"native fixture exited early with status {process.returncode}")
    finally:
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGTERM)
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
    print("native fixture ran on a private display and stayed alive")


if __name__ == "__main__":
    main()
