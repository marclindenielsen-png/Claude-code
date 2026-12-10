#!/data/data/com.termux/files/usr/bin/bash
# Sætter PC Power relay op på en gammel Android-telefon i Termux.
# Kør fra repo-mappen:  bash relay/android/setup-termux.sh
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
RELAY_DIR="$REPO_DIR/relay"
CONFIG="$RELAY_DIR/config.json"

echo "== PC Power – opsætning på Android =="

# 1. Installer Node.js (kun i Termux)
if command -v pkg >/dev/null 2>&1; then
  # Opdater alt først: en nyere node mod en gammel libc++ giver "CANNOT LINK EXECUTABLE"
  yes | pkg upgrade -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold
  pkg install -y nodejs-lts termux-api || pkg install -y nodejs termux-api
fi
node -e 1 2>/dev/null || { echo "Node.js virker ikke. Kør 'pkg upgrade' og prøv igen."; exit 1; }

# 2. Opret config.json hvis den ikke findes
if [ ! -f "$CONFIG" ]; then
  echo
  echo "Oplysninger om din computer (find dem med 'ipconfig /all' på computeren):"
  read -rp "  Navn på computeren [Min computer]: " PC_NAME
  read -rp "  MAC-adresse (Ethernet, fx AA-BB-CC-DD-EE-FF): " PC_MAC
  read -rp "  IP-adresse (fx 192.168.1.50): " PC_IP
  PC_NAME="${PC_NAME:-Min computer}"
  BROADCAST="${PC_IP%.*}.255"
  APP_TOKEN="$(node -e "console.log(require('crypto').randomBytes(18).toString('base64url'))")"
  AGENT_TOKEN="$(node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))")"
  PC_NAME="$PC_NAME" PC_MAC="$PC_MAC" PC_IP="$PC_IP" BROADCAST="$BROADCAST" \
  APP_TOKEN="$APP_TOKEN" AGENT_TOKEN="$AGENT_TOKEN" CONFIG="$CONFIG.tmp" node -e '
    const e = process.env;
    const cfg = { port: 8080, appToken: e.APP_TOKEN, pcName: e.PC_NAME, pcMac: e.PC_MAC,
      pcIp: e.PC_IP, broadcast: e.BROADCAST, agentPort: 8765, agentToken: e.AGENT_TOKEN };
    require("fs").writeFileSync(e.CONFIG, JSON.stringify(cfg, null, 2) + "\n");'
  # Tjek at config er gyldig (fx MAC-adressen) før den gemmes
  if ! CONFIG="$CONFIG.tmp" node -e 'try { require(process.argv[1]).loadConfig() } catch (e) { console.error("FEJL: " + e.message); process.exit(1) }' "$RELAY_DIR/server.js"; then
    rm -f "$CONFIG.tmp"; echo "Kør scriptet igen og ret oplysningerne."; exit 1
  fi
  mv "$CONFIG.tmp" "$CONFIG"
  echo "✓ Gemt i $CONFIG"
else
  echo "✓ Bruger eksisterende $CONFIG"
fi

# 3. Start-script der holder telefonen vågen og genstarter relay hvis den stopper
START="$RELAY_DIR/android/start-relay.sh"
cat > "$START" <<EOF
#!/data/data/com.termux/files/usr/bin/bash
command -v termux-wake-lock >/dev/null && termux-wake-lock
cd "$RELAY_DIR"
while true; do
  node server.js >> "$RELAY_DIR/relay.log" 2>&1
  sleep 5
done
EOF
chmod +x "$START"

# 4. Autostart når telefonen tænder (kræver appen Termux:Boot)
mkdir -p "$HOME/.termux/boot"
ln -sf "$START" "$HOME/.termux/boot/start-pcpower"
echo "✓ Autostart sat op (virker når Termux:Boot er installeret og åbnet én gang)"

# 5. Vis hvad der skal bruges videre
TOKENS="$(CONFIG="$CONFIG" node -e 'const c=require(process.env.CONFIG);console.log(c.appToken+"\n"+c.agentToken)')"
echo
echo "=================================================================="
echo " Adgangskode til appen (appToken):   $(echo "$TOKENS" | sed -n 1p)"
echo " Kode til computerens agent (token): $(echo "$TOKENS" | sed -n 2p)"
echo "=================================================================="
echo " Skriv agent-koden ind i agent/config.json på computeren."
echo
echo "Start relay nu med:  $START &"
echo "Åbn derefter appen på din anden telefon: http://<denne telefons Tailscale-IP>:8080"
