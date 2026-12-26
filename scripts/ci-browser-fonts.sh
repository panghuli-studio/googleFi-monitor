#!/usr/bin/env bash
set -euo pipefail
fonts=$(mktemp -d)
trap 'rm -rf "$fonts"' EXIT
cd "$fonts"
curl -fsSL https://deb.debian.org/debian/pool/main/f/fonts-roboto/fonts-roboto-unhinted_0~20170802-4_all.deb -o roboto.deb
curl -fsSL https://deb.debian.org/debian/pool/main/f/fonts-noto-cjk/fonts-noto-cjk_20220127+repack1-1_all.deb -o noto.deb
sha256sum -c <<'SUMS'
048f1e05cfb1ad1e5cd1c283cd61f2276c6a36f75e85032ddfd65db252b4634e  roboto.deb
4a2515eb6db3978b897fef9709ed0d2b1f4c6c4df4d83d6c4ef65f71f1b1f502  noto.deb
SUMS
dpkg-deb -x roboto.deb /
dpkg-deb -x noto.deb /
cat > /etc/fonts/local.conf <<'EOF'
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <alias><family>sans-serif</family><prefer><family>Roboto</family><family>Noto Sans CJK SC</family></prefer></alias>
  <alias><family>system-ui</family><prefer><family>Roboto</family><family>Noto Sans CJK SC</family></prefer></alias>
</fontconfig>
EOF
fc-cache -f
fc-match system-ui | grep -q Roboto
