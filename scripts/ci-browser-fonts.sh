#!/usr/bin/env bash
set -euo pipefail
sudo apt-get install -y --no-install-recommends fonts-roboto-unhinted fonts-noto-cjk
sudo tee /etc/fonts/local.conf > /dev/null <<'EOF'
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <alias><family>sans-serif</family><prefer><family>Roboto</family><family>Noto Sans CJK SC</family></prefer></alias>
  <alias><family>system-ui</family><prefer><family>Roboto</family><family>Noto Sans CJK SC</family></prefer></alias>
</fontconfig>
EOF
fc-cache -f
fc-match system-ui | grep -q Roboto
