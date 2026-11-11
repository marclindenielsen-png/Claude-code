# ⚡ PC Power – tænd og sluk din computer fra telefonen

En lille app til din telefon, der kan **tænde, slukke, genstarte og sætte din computer i dvale**, så du kan bruge den remote (fx til at bygge kode) uden at den står tændt hele tiden.

```
 📱 Telefon (app)                     🏠 Hjemmenetværk
 ──────────────                       ─────────────────────────────────────────
                    Tailscale         ┌─────────────────────┐  Wake-on-LAN   ┌──────────────┐
  PC Power-app  ───────────────────▶  │ Relay (Raspberry Pi,│ ─────────────▶ │  Din computer │
  (PWA)                               │ NAS, gammel PC …)   │  sluk/genstart │  + agent      │
                                      │ altid tændt         │ ─────────────▶ │              │
                                      └─────────────────────┘                └──────────────┘
```

## Hvorfor skal der være en ekstra enhed?

En **slukket** computer kan ikke modtage beskeder fra internettet. Den kan kun vækkes af et
"Wake-on-LAN"-signal sendt fra **samme lokale netværk**. Derfor skal der stå en lille enhed, der altid
er tændt: en **gammel Android-telefon** (se [trin 4b](#4b-eller-brug-en-gammel-android-telefon-som-relay)), en Raspberry Pi, en NAS eller en gammel bærbar.
Den kører **relay**, som både viser appen og sender tænd-signalet.

Selve computeren kører en lille **agent**, som tager imod sluk-, genstart- og dvalekommandoer.

> Har du ikke en ekstra enhed? Se [Alternativ uden ekstra enhed](#alternativ-uden-ekstra-enhed) nederst.

---

## Opsætning (ca. 30 min)

### 1. Slå Wake-on-LAN til på computeren

**BIOS/UEFI** (tryk Del/F2 under opstart): Find og slå til: *Wake on LAN*, *Power On By PCI-E* eller
*Resume by LAN*. Slå *ErP / Deep Sleep* **fra**.

**Windows:**
1. Enhedshåndtering → Netværkskort → dit Ethernet-kort → Egenskaber
2. Fanen **Strømstyring**: sæt flueben i *Tillad, at denne enhed vækker computeren* og *Tillad kun en magic packet at vække computeren*
3. Fanen **Avanceret**: sæt *Wake on Magic Packet* = Aktiveret
4. Kontrolpanel → Strømstyring → *Vælg, hvad tænd/sluk-knapperne gør* → slå **Hurtig start fra**
   (ellers virker Wake-on-LAN ofte ikke efter en nedlukning)

> 💡 Wake-on-LAN virker mest pålideligt med **netværkskabel**. Over Wi-Fi virker det sjældent.

Find computerens **MAC-adresse** og **IP-adresse**: kør `ipconfig /all` i en kommandoprompt
(se "Fysisk adresse" og "IPv4-adresse" under Ethernet-kortet). Giv computeren en **fast IP** i din router
(DHCP-reservation), så adressen ikke skifter.

### 2. Lav to adgangskoder

Kør dette to gange (kræver [Node.js](https://nodejs.org) 18+), eller find selv på to lange tilfældige koder:

```bash
npm run token
```

- **appToken**: den kode du skriver i appen på telefonen
- **agentToken**: hemmelig kode mellem relay og computer

### 3. Installer agenten på computeren

1. Installer [Node.js LTS](https://nodejs.org)
2. Download dette repo (fx som ZIP) til fx `C:\pcpower`
3. Kopier `agent\config.example.json` til `agent\config.json` og udfyld:
   ```json
   { "port": 8765, "token": "<agentToken>", "allowedIps": ["<relay-enhedens IP>"] }
   ```
4. Åbn **PowerShell som administrator** og kør:
   ```powershell
   cd C:\pcpower\agent
   powershell -ExecutionPolicy Bypass -File install-windows.ps1
   ```
   Agenten starter nu automatisk hver gang Windows starter, også før du logger ind.

*Linux-computer:* brug `agent/pcpower-agent.service` (se kommentarerne i filen).

### 4. Installer relay på den enhed, der altid er tændt (fx Raspberry Pi)

```bash
sudo apt install -y nodejs git
git clone https://github.com/marclindenielsen-png/Claude-code.git ~/pcpower
cd ~/pcpower/relay
cp config.example.json config.json
nano config.json        # udfyld appToken, pcMac, pcIp, broadcast, agentToken
node server.js          # test at den starter, stop med Ctrl+C
```

`broadcast` er dit netværks broadcast-adresse. Hvis din router bruger `192.168.1.x`, er den `192.168.1.255`.

Start automatisk ved opstart:
```bash
sudo cp pcpower-relay.service /etc/systemd/system/   # ret stier/bruger i filen hvis nødvendigt
sudo systemctl enable --now pcpower-relay
```

Test hjemmefra: åbn `http://<relay-IP>:8080` på telefonen (mens du er på hjemmets Wi-Fi).

### 4b. …eller brug en gammel Android-telefon som relay

En gammel Android-telefon på hjemmets Wi-Fi og strøm kan gøre det samme som en Raspberry Pi.

**Gør telefonen klar:**
1. Nulstil den gerne og log ind med en Google-konto. Slå skærmlås og opdateringer til.
2. Giv telefonen en **fast IP** i routeren (DHCP-reservation), lige som computeren.
3. Installer fra **F-Droid** (hent den på [f-droid.org](https://f-droid.org)):
   **Termux**, **Termux:Boot** og **Termux:API**.
   ⚠️ Brug *ikke* Termux fra Google Play. Den version er forældet og virker ikke.
4. Installer **Tailscale** fra Google Play og log ind med samme konto som på din daglige telefon.
   Slå *Altid-tændt VPN* til for Tailscale under *Indstillinger → Netværk → VPN*.
5. Åbn **Termux:Boot** én gang, så autostart aktiveres.
6. Slå **batterioptimering fra** for Termux, Termux:Boot og Tailscale
   (*Indstillinger → Apps → [app] → Batteri → Ubegrænset*). Ellers lukker Android dem efter et stykke tid.
7. Lad telefonen sidde i opladeren. Slå evt. "beskyt batteri / oplad til 80 %" til, hvis telefonen har det.

**Installer relay i Termux:**
```bash
pkg update -y && pkg install -y git
git clone -b claude/remote-computer-control-529k8n https://github.com/marclindenielsen-png/Claude-code.git ~/pcpower
cd ~/pcpower
bash relay/android/setup-termux.sh
```
Scriptet spørger om computerens navn, MAC-adresse og IP-adresse. Det laver adgangskoderne, sætter autostart op
og viser til sidst de to koder:
- **appToken**: skriv den i appen på din daglige telefon
- **agent-koden**: skriv den som `token` i `agent/config.json` på computeren, og sæt `allowedIps` til den gamle telefons IP

Start relay første gang (fremover starter den af sig selv, når telefonen tænder):
```bash
~/pcpower/relay/android/start-relay.sh &
```

Find den gamle telefons Tailscale-adresse i Tailscale-appen (fx `100.x.y.z`). På din **daglige** telefon
(med Tailscale tændt) åbner du så `http://100.x.y.z:8080` og lægger den på hjemmeskærmen (se trin 6).
Spring trin 5 over. Tailscale er allerede sat op.

Opdater senere med: `cd ~/pcpower && git pull`, og genstart den gamle telefon.

### 5. Adgang hjemmefra med Tailscale (gratis, ingen port-åbning)

Åbn **ikke** porten i din router. Brug i stedet [Tailscale](https://tailscale.com), et privat VPN, så kun
dine egne enheder kan nå appen:

1. Installer Tailscale på **Raspberry Pi'en**: `curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up`
2. Installer Tailscale-appen på **telefonen** og log ind med samme konto
3. (Anbefalet) Installer også Tailscale på **computeren**, så du kan bruge SSH/Remote Desktop/VS Code Remote når den er tændt
4. Valgfrit, men giver HTTPS og en pæn adresse: `sudo tailscale serve --bg 8080` på Pi'en.
   Så kan appen nås på `https://<pi-navn>.<dit-tailnet>.ts.net`

### 6. Læg appen på telefonens hjemmeskærm

Åbn adressen i browseren på telefonen og:
- **iPhone (Safari):** Del-knappen → *Føj til hjemmeskærm*
- **Android (Chrome):** ⋮-menuen → *Installer app* / *Føj til startskærm*

Log ind med din **appToken**. Den huskes på telefonen.

---

## Brug

| Knap | Hvad sker der |
|------|---------------|
| ⏻ (blå, computer slukket) | Sender Wake-on-LAN. Computeren starter (tager typisk 20–60 sek.) |
| ⏻ (grøn, computer tændt) | Lukker computeren ned (efter bekræftelse) |
| ↻ Genstart | Genstarter computeren |
| ☾ Dvale | Sætter computeren i dvale/hibernate. Wake-on-LAN kan også vække den herfra |

Status opdateres automatisk hvert 5. sekund.

## Tips til remote-byg

Når computeren er tændt, kan du forbinde via Tailscale-adressen med:
- **SSH** (Windows: *Indstillinger → System → Valgfrie funktioner → OpenSSH Server*)
- **VS Code Remote-SSH**, **Remote Desktop** eller **Parsec**
- Slå *automatisk login* eller *Windows starter uden adgangskode* til, hvis dine byggeværktøjer kræver en
  logget ind bruger. Ellers er SSH nok.

## Fejlfinding

- **Computeren tænder ikke:** tjek BIOS-indstillinger, at Hurtig start er slået fra, at kablet sidder i,
  og at MAC-adressen er Ethernet-kortets (ikke Wi-Fi). Prøv `broadcast` = `255.255.255.255`.
- **Android-relay holder op med at svare efter et stykke tid:** batterioptimering er stadig slået til for
  Termux eller Tailscale, eller Termux:Boot er ikke åbnet én gang. Se loggen: `tail ~/pcpower/relay/relay.log`
- **Status siger "Slukket", men computeren er tændt:** agenten kører ikke, eller firewallen blokerer port 8765.
  Test fra Pi'en: `curl -H "Authorization: Bearer <agentToken>" http://<pc-ip>:8765/health`
- **"Dvale" hibernerer i stedet:** sådan opfører Windows sig, når dvaletilstand er slået til. Det er fint,
  Wake-on-LAN virker begge veje.

## Sikkerhed

- Alle kommandoer kræver adgangskode; forkerte forsøg spærres efter 10 forsøg i 15 min.
- Agenten accepterer kun forespørgsler fra relay'ens IP (`allowedIps`) med `agentToken`.
- Eksponér **aldrig** relay direkte på internettet via port forwarding. Brug Tailscale.
- `config.json` er i `.gitignore`, så dine koder kommer ikke med i git.

## Alternativ uden ekstra enhed

- **Router med Wake-on-LAN:** mange routere (fx ASUS, FRITZ!Box, UniFi) har indbygget WoL i deres app.
- **Smart-stik + BIOS:** slå *Restore on AC Power Loss = Power On* til i BIOS og brug et smart-stik
  (sluk først pænt via agenten!). Til at slukke kan agenten køre alene på computeren via Tailscale.

## Udvikling

```bash
npm test     # kører tests (ingen afhængigheder)
```

Struktur:
```
relay/          server på den altid-tændte enhed (Wake-on-LAN + app)
  public/       telefon-appen (PWA)
agent/          kører på computeren (sluk/genstart/dvale + status)
test/           tests
```
