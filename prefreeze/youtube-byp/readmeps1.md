Sì: **se Chrome va e tutti e tre AnyDesk / TeamViewer / RustDesk no**, il problema è quasi certamente **Windows Tiny11**, non le tre applicazioni.

Apri **PowerShell come amministratore** e lancia questo blocco diagnostico:

```powershell
Write-Host "`n=== WINDOWS ===" -ForegroundColor Cyan
Get-ComputerInfo | Select-Object WindowsProductName, WindowsVersion, OsBuildNumber

Write-Host "`n=== DATA / ORA ===" -ForegroundColor Cyan
Get-Date
Get-TimeZone

Write-Host "`n=== SERVIZI CRITICI ===" -ForegroundColor Cyan
Get-Service -Name `
    CryptSvc,
    BFE,
    MpsSvc,
    NlaSvc,
    Dnscache,
    WinHttpAutoProxySvc,
    W32Time,
    Dhcp,
    nsi `
    -ErrorAction SilentlyContinue |
    Select-Object Name, Status, StartType

Write-Host "`n=== WINHTTP PROXY ===" -ForegroundColor Cyan
netsh winhttp show proxy

Write-Host "`n=== DNS ===" -ForegroundColor Cyan
Resolve-DnsName anydesk.com -ErrorAction Continue
Resolve-DnsName teamviewer.com -ErrorAction Continue
Resolve-DnsName rustdesk.com -ErrorAction Continue

Write-Host "`n=== TCP 443 ===" -ForegroundColor Cyan
Test-NetConnection anydesk.com -Port 443
Test-NetConnection teamviewer.com -Port 443
Test-NetConnection rustdesk.com -Port 443

Write-Host "`n=== HTTPS / SCHANNEL ===" -ForegroundColor Cyan

foreach ($url in @(
    'https://anydesk.com',
    'https://www.teamviewer.com',
    'https://rustdesk.com'
)) {
    Write-Host "`n$url"
    try {
        $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 15
        Write-Host "OK HTTP $($r.StatusCode)" -ForegroundColor Green
    }
    catch {
        Write-Host $_.Exception.Message -ForegroundColor Red
    }
}

Write-Host "`n=== HOSTS SOSPETTI ===" -ForegroundColor Cyan
Select-String `
    -Path "$env:SystemRoot\System32\drivers\etc\hosts" `
    -Pattern 'anydesk|teamviewer|rustdesk' `
    -ErrorAction SilentlyContinue

Write-Host "`n=== SERVIZI REMOTE APP ===" -ForegroundColor Cyan
Get-Service |
    Where-Object {
        $_.Name -match 'AnyDesk|TeamViewer|RustDesk' -or
        $_.DisplayName -match 'AnyDesk|TeamViewer|RustDesk'
    } |
    Select-Object Name, DisplayName, Status, StartType
```

### Intanto farei già questo fix innocuo

Sempre PowerShell Admin:

```powershell
netsh winhttp reset proxy

ipconfig /flushdns

Set-Service CryptSvc -StartupType Automatic
Start-Service CryptSvc

Set-Service BFE -StartupType Automatic
Start-Service BFE

Set-Service NlaSvc -StartupType Automatic
Start-Service NlaSvc

Set-Service W32Time -StartupType Automatic
Start-Service W32Time

w32tm /resync /force
```

Poi:

```powershell
netsh winsock reset
netsh int ip reset
```

e **riavvia Windows**.

### La cosa che sospetto di più su Tiny11

In ordine:

1. **`CryptSvc` / certificati Windows rotti o rimossi**
2. **WinHTTP proxy/configurazione sminchiata**
3. **Winsock modificato dal debloat**
4. **`NlaSvc` / Network Location Awareness disabilitato**
5. **servizi firewall/BFE disabilitati**
6. **ora/data del PC errata**
7. qualche script Tiny11 che ha piazzato blocchi in `hosts`

Il test più interessante è questo:

```powershell
Invoke-WebRequest https://anydesk.com -UseBasicParsing
```

Se **Chrome apre AnyDesk.com ma PowerShell HTTPS fallisce**, abbiamo praticamente inchiodato il problema sullo **stack TLS/Schannel/certificati di Windows**.

Girami **l'output del primo blocco**, soprattutto `SERVIZI CRITICI`, `TCP 443` e `HTTPS / SCHANNEL`, e ti dico precisamente quale pezzo di Tiny11 è stato amputato.
