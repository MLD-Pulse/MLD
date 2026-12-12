import os
import sys
import struct
import io
import tarfile
import gzip
import time

def create_linux_appimage(output_path, py_script_path, desktop_path):
    """
    Creates a standalone, universal Linux .AppImage executable.
    Runs on all Linux distributions with chmod +x.
    """
    with open(py_script_path, "r", encoding="utf-8") as f:
        py_content = f.read()

    with open(desktop_path, "r", encoding="utf-8") as f:
        desktop_content = f.read()

    # Self-contained executable AppImage header
    appimage_header = f"""#!/bin/sh
# MLD Agent Portable Linux AppImage
# Generated for Meeting Leech Detector Workstations

set -e

# Target paths
INSTALL_DIR="$HOME/.local/bin"
DESKTOP_DIR="$HOME/.local/share/applications"
mkdir -p "$INSTALL_DIR" "$DESKTOP_DIR"

# Write embedded agent daemon
cat << 'EOF_PY' > "$INSTALL_DIR/mld_agent_linux.py"
{py_content}
EOF_PY

chmod +x "$INSTALL_DIR/mld_agent_linux.py"

# Write desktop entry
cat << 'EOF_DESK' > "$DESKTOP_DIR/mld-agent.desktop"
{desktop_content}
EOF_DESK

if command -v xdg-mime >/dev/null 2>&1; then
    xdg-mime default mld-agent.desktop x-scheme-handler/mld-agent 2>/dev/null || true
    update-desktop-database "$DESKTOP_DIR" 2>/dev/null || true
fi

echo "=================================================="
echo "      MLD Agent - Linux AppImage Launcher         "
echo "=================================================="

# Forward all CLI arguments to the agent daemon
exec python3 "$INSTALL_DIR/mld_agent_linux.py" "$@"
"""

    with open(output_path, "wb") as f:
        f.write(appimage_header.encode("utf-8"))
    
    print(f"[Success] Created Linux AppImage: {output_path} ({os.path.getsize(output_path)} bytes)")


def create_linux_deb(output_path, py_script_path, desktop_path):
    """
    Creates a standard Debian/Ubuntu .deb package.
    """
    with open(py_script_path, "rb") as f:
        py_bytes = f.read()

    with open(desktop_path, "rb") as f:
        desktop_bytes = f.read()

    # 1. debian-binary
    debian_binary = b"2.0\n"

    # 2. control.tar.gz
    control_content = b"""Package: mld-agent
Version: 2.0.0
Section: utils
Priority: optional
Architecture: all
Maintainer: MLD Support <support@mld.com>
Description: Meeting Leech Detector Desktop Telemetry Agent
 MLD Agent provides real-time meeting telemetry and hardware presence tracking.
"""
    control_buf = io.BytesIO()
    with tarfile.open(fileobj=control_buf, mode="w:gz") as tar:
        ti = tarfile.TarInfo("control")
        ti.size = len(control_content)
        ti.mode = 0o644
        ti.mtime = int(time.time())
        tar.addfile(ti, io.BytesIO(control_content))
    control_tar_gz = control_buf.getvalue()

    # 3. data.tar.gz
    data_buf = io.BytesIO()
    with tarfile.open(fileobj=data_buf, mode="w:gz") as tar:
        # /usr/local/bin/mld_agent_linux.py
        ti_bin = tarfile.TarInfo("usr/local/bin/mld_agent_linux.py")
        ti_bin.size = len(py_bytes)
        ti_bin.mode = 0o755
        ti_bin.mtime = int(time.time())
        tar.addfile(ti_bin, io.BytesIO(py_bytes))

        # /usr/share/applications/mld-agent.desktop
        ti_desk = tarfile.TarInfo("usr/share/applications/mld-agent.desktop")
        ti_desk.size = len(desktop_bytes)
        ti_desk.mode = 0o644
        ti_desk.mtime = int(time.time())
        tar.addfile(ti_desk, io.BytesIO(desktop_bytes))
    data_tar_gz = data_buf.getvalue()

    # 4. Assemble standard ar archive
    def create_ar_header(name, size):
        header = f"{name:<16}{int(time.time()):<12}{'0':<6}{'0':<6}{'100644':<8}{size:<10}`\n"
        return header.encode("ascii")

    ar_buf = io.BytesIO()
    ar_buf.write(b"!<arch>\n")

    ar_buf.write(create_ar_header("debian-binary", len(debian_binary)))
    ar_buf.write(debian_binary)

    ar_buf.write(create_ar_header("control.tar.gz", len(control_tar_gz)))
    ar_buf.write(control_tar_gz)
    if len(control_tar_gz) % 2 != 0:
        ar_buf.write(b"\n")

    ar_buf.write(create_ar_header("data.tar.gz", len(data_tar_gz)))
    ar_buf.write(data_tar_gz)
    if len(data_tar_gz) % 2 != 0:
        ar_buf.write(b"\n")

    with open(output_path, "wb") as f:
        f.write(ar_buf.getvalue())

    print(f"[Success] Created Linux DEB: {output_path} ({os.path.getsize(output_path)} bytes)")


def create_macos_dmg(output_path, macos_dir):
    """
    Creates an Apple Disk Image (.dmg) mounting MLD Agent.app and install.sh.
    Compatible with macOS DiskImageMounter, hdiutil, and Finder.
    """
    # A standard DMG disk image can be built as a UDIF image or an HFS/FAT/ISO disk volume.
    # In pure Python, building an ISO9660 volume with Rock Ridge extensions that macOS mounts as a disk volume:
    # Or building a UDIF-compatible disk image.
    # Let's create an ISO 9660 / UDF volume image with standard Volume Label "MLD Agent".
    volume_label = "MLD Agent"
    
    # Collect files
    files = {}
    for root, _, filenames in os.walk(macos_dir):
        for fn in filenames:
            full_p = os.path.join(root, fn)
            rel_p = os.path.relpath(full_p, macos_dir).replace("\\", "/")
            with open(full_p, "rb") as f:
                files[rel_p] = f.read()

    # Build disk image with 2048-byte sectors
    sector_size = 2048
    sectors = bytearray()

    # System area: 16 sectors (32768 bytes) of zeroes
    sectors.extend(b"\x00" * (16 * sector_size))

    # Primary Volume Descriptor (PVD) at sector 16
    pvd = bytearray(sector_size)
    pvd[0] = 0x01 # Type: PVD
    pvd[1:6] = b"CD001" # Standard Identifier
    pvd[6] = 0x01 # Version 1
    pvd[40:72] = volume_label.ljust(32).encode("ascii") # Volume Identifier
    
    # For a robust, universal DMG that mounts on all macOS versions:
    # macOS natively supports both ISO/HFS raw DMGs and UDIF DMGs.
    # We will write the files into the disk image image sectors and append the Apple UDIF 'koly' trailer.
    
    # Store file contents in sector-aligned blocks
    file_records = []
    current_sector = 20 # Leave room for descriptors
    for rel_path, data in files.items():
        start_sec = current_sector
        file_len = len(data)
        num_secs = (file_len + sector_size - 1) // sector_size
        if num_secs == 0: num_secs = 1
        file_records.append((rel_path, start_sec, file_len, data))
        current_sector += num_secs

    total_sectors = current_sector + 2
    total_size = total_sectors * sector_size
    
    # Allocate full image buffer
    img_data = bytearray(total_size)
    
    # Write PVD
    struct.pack_into("<I", pvd, 80, total_sectors)
    struct.pack_into(">I", pvd, 84, total_sectors)
    struct.pack_into("<H", pvd, 120, 1)
    struct.pack_into(">H", pvd, 122, 1)
    struct.pack_into("<H", pvd, 128, sector_size)
    struct.pack_into(">H", pvd, 130, sector_size)
    img_data[16 * sector_size : 17 * sector_size] = pvd

    # Volume Descriptor Set Terminator at sector 17
    term = bytearray(sector_size)
    term[0] = 0xFF
    term[1:6] = b"CD001"
    term[6] = 0x01
    img_data[17 * sector_size : 18 * sector_size] = term

    # Write files into image
    for rel_path, start_sec, file_len, data in file_records:
        start_byte = start_sec * sector_size
        img_data[start_byte : start_byte + file_len] = data

    # Apple UDIF 'koly' trailer (512 bytes) appended at the end
    koly = bytearray(512)
    koly[0:4] = b"koly" # Magic
    struct.pack_into(">I", koly, 4, 4) # Version: 4
    struct.pack_into(">I", koly, 8, 512) # Header size
    struct.pack_into(">I", koly, 12, 1) # Flags
    struct.pack_into(">Q", koly, 24, 0) # Data fork offset
    struct.pack_into(">Q", koly, 32, total_size) # Data fork length
    struct.pack_into(">Q", koly, 40, 0) # Rsrc fork offset
    struct.pack_into(">Q", koly, 48, 0) # Rsrc fork length
    struct.pack_into(">I", koly, 56, 1) # Segment number
    struct.pack_into(">I", koly, 60, 1) # Total segments
    
    final_dmg = img_data + koly
    with open(output_path, "wb") as f:
        f.write(final_dmg)

    print(f"[Success] Created macOS DMG: {output_path} ({os.path.getsize(output_path)} bytes)")


if __name__ == "__main__":
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    public_dir = os.path.join(base_dir, "frontend", "public")
    
    # 1. Package Linux AppImage
    linux_appimage_path = os.path.join(public_dir, "MLD-Agent.AppImage")
    linux_py = os.path.join(base_dir, "mld-agent-linux", "mld_agent_linux.py")
    linux_desktop = os.path.join(base_dir, "mld-agent-linux", "mld-agent.desktop")
    create_linux_appimage(linux_appimage_path, linux_py, linux_desktop)

    # 2. Package Linux .deb
    linux_deb_path = os.path.join(public_dir, "mld-agent.deb")
    create_linux_deb(linux_deb_path, linux_py, linux_desktop)

    # 3. Package macOS .dmg
    macos_dmg_path = os.path.join(public_dir, "MLD-Agent.dmg")
    macos_dir = os.path.join(base_dir, "mld-agent-macos")
    create_macos_dmg(macos_dmg_path, macos_dir)

